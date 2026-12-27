import {randomBytes,randomUUID} from 'node:crypto';
import {SlashCommandBuilder,PermissionFlagsBits as P,MessageFlags} from 'discord.js';
import {interactionAdmin} from './permissions.mjs';
import {hash,matchesKey,codeOK,uuidOK,nameOK,jobOK,heartbeat,playerSnapshot,serverOnline,formatDuration} from './minecraft-policy.mjs';
const quiet={parse:[]};
export async function initMinecraft(db){
 await db.query(`CREATE TABLE IF NOT EXISTS pv_mc_status(guild text PRIMARY KEY, data jsonb NOT NULL, last_seen timestamptz NOT NULL);
 CREATE TABLE IF NOT EXISTS pv_mc_players(guild text,uuid text,name text,stats jsonb,last_seen timestamptz DEFAULT now(),PRIMARY KEY(guild,uuid));
 CREATE TABLE IF NOT EXISTS pv_mc_codes(guild text,discord text,code_hash text,expires timestamptz,PRIMARY KEY(guild,discord),UNIQUE(guild,code_hash));
 CREATE TABLE IF NOT EXISTS pv_mc_links(guild text,discord text,uuid text,name text,created timestamptz DEFAULT now(),PRIMARY KEY(guild,discord),UNIQUE(guild,uuid));
 CREATE TABLE IF NOT EXISTS pv_mc_jobs(id text PRIMARY KEY,guild text,actor text,action text,name text,status text DEFAULT 'pending',lease text,lease_until timestamptz,attempts int DEFAULT 0,result text,created timestamptz DEFAULT now(),updated timestamptz DEFAULT now());`);
}
export async function linkCode(db,guild,user){
 const existing=await db.query('SELECT 1 FROM pv_mc_links WHERE guild=$1 AND discord=$2',[guild,user]);if(existing.rowCount)throw Error('You already have a linked account. Unlink it before changing accounts.');
 const code=randomBytes(6).toString('hex').toUpperCase();
 await db.query("INSERT INTO pv_mc_codes(guild,discord,code_hash,expires) VALUES($1,$2,$3,now()+interval '10 minutes') ON CONFLICT(guild,discord) DO UPDATE SET code_hash=EXCLUDED.code_hash,expires=EXCLUDED.expires",[guild,user,hash(code)]);
 return code;
}
async function claimCode(db,guild,body){
 if(!codeOK(body.code)||!uuidOK(body.uuid)||!nameOK(body.name))throw Error('Invalid link request.');
 const c=await db.connect();
 try{await c.query('BEGIN');
 const row=(await c.query('SELECT discord FROM pv_mc_codes WHERE guild=$1 AND code_hash=$2 AND expires>now() FOR UPDATE',[guild,hash(body.code)])).rows[0];if(!row)throw Error('Link code invalid or expired.');
 await c.query('INSERT INTO pv_mc_links(guild,discord,uuid,name) VALUES($1,$2,$3,$4)',[guild,row.discord,body.uuid.toLowerCase(),body.name]);
 await c.query('DELETE FROM pv_mc_codes WHERE guild=$1 AND discord=$2',[guild,row.discord]);await c.query('COMMIT');return {ok:true};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});if(e.code==='23505')throw Error('This Discord or Minecraft account is already linked.');throw e;}finally{c.release();}
}
async function storePlayer(c,g,p){
 await c.query('INSERT INTO pv_mc_players(guild,uuid,name,stats,last_seen) VALUES($1,$2,$3,$4,now()) ON CONFLICT(guild,uuid) DO UPDATE SET name=EXCLUDED.name,stats=EXCLUDED.stats,last_seen=now()',[g,p.uuid,p.name,{playTicks:p.playTicks,kills:p.kills,deaths:p.deaths,mobKills:p.mobKills}]);
 await c.query('UPDATE pv_mc_links SET name=$3 WHERE guild=$1 AND uuid=$2',[g,p.uuid,p.name]);
}
// Call inside a transaction holding the guild whitelist advisory lock.
export async function enqueueWhitelistLocked(c,guild,actor,action,name){
 if(!jobOK(action,name))throw Error('Choose add/remove and a valid Minecraft username.');
 const count=(await c.query("SELECT count(*)::int AS n FROM pv_mc_jobs WHERE guild=$1 AND status IN ('pending','running')",[guild])).rows[0].n;if(count>=20)throw Error('Whitelist queue is full.');
 const recent=(await c.query("SELECT 1 FROM pv_mc_jobs WHERE guild=$1 AND actor=$2 AND created>now()-interval '5 seconds' LIMIT 1",[guild,actor])).rowCount;if(recent)throw Error('Wait five seconds before another whitelist change.');
 const id=randomUUID();
 await c.query('INSERT INTO pv_mc_jobs(id,guild,actor,action,name) VALUES($1,$2,$3,$4,$5)',[id,guild,actor,action,name]);return id;
}
export async function queueWhitelist(db,guild,actor,action,name){
 const c=await db.connect();
 try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[guild+':whitelist']);const id=await enqueueWhitelistLocked(c,guild,actor,action,name);await c.query('COMMIT');return id;
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
async function recordHeartbeat(db,g,body){
 const data=heartbeat(body),c=await db.connect();
 try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[g+':heartbeat']);
 await c.query('INSERT INTO pv_mc_status(guild,data,last_seen) VALUES($1,$2,now()) ON CONFLICT(guild) DO UPDATE SET data=EXCLUDED.data,last_seen=now()',[g,{...data,players:undefined}]);
 for(const p of data.players)await storePlayer(c,g,p);
 await c.query("UPDATE pv_mc_jobs SET status='failed',result='Delivery expired; verify in Minecraft.',updated=now() WHERE guild=$1 AND ((status='running' AND lease_until<now() AND attempts>=3) OR (status='pending' AND created<now()-interval '10 minutes'))",[g]);
 // Only one leased whitelist operation at a time; preserve add/remove ordering.
 const lease=randomUUID();
 const jobs=(await c.query(`UPDATE pv_mc_jobs SET status='running',lease=$2,lease_until=now()+interval '90 seconds',attempts=attempts+1,updated=now()
 WHERE id=(SELECT id FROM pv_mc_jobs WHERE guild=$1 AND status IN ('pending','running') ORDER BY created,id LIMIT 1 FOR UPDATE)
 AND (status='pending' OR (status='running' AND lease_until<now() AND attempts<3)) RETURNING id,lease,action,name`,[g,lease])).rows;
 await c.query('COMMIT');return {ok:true,jobs};
 }catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
const quota={window:0,count:0};
export async function bridgeRoute(req,res,db,guild,secret){
 const send=(status,obj)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(obj));};
 if(req.method!=='POST')return send(405,{ok:false});
 if(!matchesKey(req.headers.authorization?.replace(/^Bearer /,''),secret))return send(401,{ok:false});
 const now=Date.now();if(now-quota.window>60000){quota.window=now;quota.count=0;}if(++quota.count>120)return send(429,{ok:false,error:'Wait before retrying.'});
 try{
 let bytes=0;const parts=[];for await(const chunk of req){bytes+=chunk.length;if(bytes>150000)return send(413,{ok:false,error:'Body too large.'});parts.push(chunk);}
 const body=JSON.parse(Buffer.concat(parts).toString('utf8'));if(!body||typeof body!=='object')throw Error('Invalid body.');
 if(body.type==='heartbeat')return send(200,await recordHeartbeat(db,guild,body));
 if(body.type==='link')return send(200,await claimCode(db,guild,body));
 if(body.type==='player'){await storePlayer(db,guild,playerSnapshot(body));return send(200,{ok:true});}
 if(body.type==='job_result'){
 if(!uuidOK(body.id)||!uuidOK(body.lease)||typeof body.ok!=='boolean')throw Error('Invalid job result.');
 const r=await db.query("UPDATE pv_mc_jobs SET status=$4,result=$5,updated=now() WHERE guild=$1 AND id=$2 AND lease=$3 AND status='running'",[guild,body.id,body.lease,body.ok?'completed':'failed',body.ok?'Verified whitelist state in Minecraft.':'Minecraft could not confirm requested whitelist state.']);
 return send(r.rowCount?200:409,{ok:!!r.rowCount});
 }
 throw Error('Unknown request type.');
 }catch(err){console.error('Minecraft bridge operation failed',err.code||'validation');return send(400,{ok:false,error:err.code?'Operation failed; check server logs.':String(err.message).slice(0,160)});}
}
export async function mcInfo(db,guild){
 const status=(await db.query('SELECT data,last_seen FROM pv_mc_status WHERE guild=$1',[guild])).rows[0];
 const current=serverOnline(status?.last_seen);
 return {status,current,players:(await db.query('SELECT name,stats,last_seen FROM pv_mc_players WHERE guild=$1 ORDER BY last_seen DESC LIMIT 100',[guild])).rows,jobs:(await db.query('SELECT id,actor,action,name,status,result,created FROM pv_mc_jobs WHERE guild=$1 ORDER BY created DESC LIMIT 30',[guild])).rows};
}
export function statusText(status){
 if(!serverOnline(status?.last_seen))return 'Minecraft status unavailable or offline (no recent heartbeat).';
 const d=status.data;return 'Minecraft '+d.version+' — '+d.online+'/'+d.max+' players online · Uptime: '+formatDuration(d.uptime)+' · Whitelist: '+(d.whitelist?'Enabled':'Disabled');
}
export function minecraftCommand(){
 return new SlashCommandBuilder().setName('minecraft').setDescription('Private Minecraft server tools').setDMPermission(false)
 .addSubcommand(s=>s.setName('link').setDescription('Get a one-time Minecraft account linking code'))
 .addSubcommand(s=>s.setName('unlink').setDescription('Unlink your own Minecraft account'))
 .addSubcommand(s=>s.setName('status').setDescription('View server heartbeat, uptime and online count'))
 .addSubcommand(s=>s.setName('stats').setDescription('View your linked Minecraft statistics'))
 .addSubcommand(s=>s.setName('whitelist').setDescription('Queue a whitelist change (Administrator)').addStringOption(o=>o.setName('action').setDescription('Add or remove').setRequired(true).addChoices({name:'add',value:'add'},{name:'remove',value:'remove'})).addStringOption(o=>o.setName('username').setDescription('Exact Minecraft Java username').setRequired(true).setMinLength(3).setMaxLength(16)))
 .addSubcommand(s=>s.setName('job').setDescription('View a whitelist operation (Administrator)').addStringOption(o=>o.setName('id').setDescription('Job ID').setRequired(true)));
}
export async function playerStatsText(db,g,u){const row=(await db.query('SELECT l.name,p.stats,p.last_seen FROM pv_mc_links l LEFT JOIN pv_mc_players p ON p.guild=l.guild AND p.uuid=l.uuid WHERE l.guild=$1 AND l.discord=$2',[g,u])).rows[0];return !row?'Link your Minecraft account first.':!row.stats?'Linked to '+row.name+'. No statistics received yet.':row.name+'\nPlaytime: '+formatDuration(row.stats.playTicks*50)+'\nPlayer kills: '+row.stats.kills+'\nDeaths: '+row.stats.deaths+'\nMob kills: '+row.stats.mobKills+'\nLast seen: '+new Date(row.last_seen).toISOString();}
export async function handleMinecraft(i,db){
 if(i.commandName!=='minecraft')return false;await i.deferReply({flags:MessageFlags.Ephemeral});const g=i.guildId,u=i.user.id,a=i.options.getSubcommand();let result;
 if(a==='link'){const code=await linkCode(db,g,u);result='Your one-time code: **'+code+'**. Run `/starlink '+code+'` in Minecraft within 10 minutes.';}
 else if(a==='unlink'){const c=await db.connect();try{await c.query('BEGIN');await c.query('DELETE FROM pv_mc_codes WHERE guild=$1 AND discord=$2',[g,u]);await c.query('DELETE FROM pv_mc_links WHERE guild=$1 AND discord=$2',[g,u]);await c.query('COMMIT');}catch(err){await c.query('ROLLBACK').catch(()=>{});throw err;}finally{c.release();}result='Account unlinked. Whitelist is unchanged.';}
 else if(a==='status'){const s=(await db.query('SELECT data,last_seen FROM pv_mc_status WHERE guild=$1',[g])).rows[0];result=statusText(s);}
 else if(a==='stats'){result=await playerStatsText(db,g,u);}
 else {if(!interactionAdmin(i))throw Error('Administrator permission required.');if(a==='whitelist'){const id=await queueWhitelist(db,g,u,i.options.getString('action',true),i.options.getString('username',true));result='Queued whitelist operation: '+id+' (not applied until Minecraft confirms).';}else{const j=(await db.query('SELECT status,result,name,action FROM pv_mc_jobs WHERE guild=$1 AND id=$2',[g,i.options.getString('id',true)])).rows[0];result=j?j.action+' '+j.name+' — '+j.status+(j.result?'\n'+j.result:''):'Job not found.';}}
 await i.editReply({content:result,allowedMentions:quiet});return true;
}
