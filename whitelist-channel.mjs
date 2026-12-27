import {ChannelType as C,MessageFlags,PermissionFlagsBits as P,SlashCommandBuilder} from 'discord.js';
import {interactionAdmin,isAdministrator} from './permissions.mjs';
import {enqueueWhitelistLocked} from './minecraft.mjs';
import {parseWhitelistName,whitelistMessageEligible,canSubmitWhitelist,whitelistResultText} from './whitelist-channel-policy.mjs';
const quiet={parse:[],repliedUser:false},recentMessages=new Map();
function allowAttempt(id,now=Date.now()){
 if(now-(recentMessages.get(id)??0)<5000)return false;
 if(recentMessages.size>=1000){for(const [key,ts] of recentMessages)if(now-ts>=5000)recentMessages.delete(key);if(recentMessages.size>=1000)return false;}
 recentMessages.set(id,now);return true;
}
export const whitelistChannelEnabled=process.env.WHITELIST_CHANNEL_ENABLED==='true';
const row=async(c,q,args)=>(await c.query(q,args)).rows[0];
const settings=(c,g)=>row(c,'SELECT * FROM pv_whitelist_channel WHERE guild=$1',[g]);
async function locked(db,g,fn){
 const c=await db.connect();
 try{await c.query('BEGIN');await c.query('SELECT pg_advisory_xact_lock(hashtext($1))',[g+':whitelist']);const out=await fn(c);await c.query('COMMIT');return out;}
 catch(e){await c.query('ROLLBACK').catch(()=>{});throw e;}finally{c.release();}
}
export async function initWhitelistChannel(db){
 await db.query(`
 CREATE TABLE IF NOT EXISTS pv_whitelist_channel(guild text PRIMARY KEY,channel text NOT NULL,allowed_role text,enabled boolean NOT NULL DEFAULT true,updated timestamptz NOT NULL DEFAULT now());
 CREATE TABLE IF NOT EXISTS pv_whitelist_posts(guild text NOT NULL,message text NOT NULL,channel text NOT NULL,actor text NOT NULL,name text NOT NULL,job_id text NOT NULL UNIQUE,created timestamptz NOT NULL DEFAULT now(),notified_at timestamptz,PRIMARY KEY(guild,message));
 CREATE INDEX IF NOT EXISTS pv_whitelist_posts_member ON pv_whitelist_posts(guild,actor);
 CREATE INDEX IF NOT EXISTS pv_whitelist_posts_name ON pv_whitelist_posts(guild,lower(name));
 `);
}
export function whitelistChannelCommand(){
 return new SlashCommandBuilder().setName('whitelist').setDescription('Configure automatic whitelist requests from a Discord channel').setDMPermission(false).setDefaultMemberPermissions(P.Administrator)
 .addSubcommand(s=>s.setName('setup').setDescription('Choose a dedicated channel and optional trusted submission role')
 .addChannelOption(o=>o.setName('channel').setDescription('Dedicated Minecraft username channel').addChannelTypes(C.GuildText).setRequired(true))
 .addRoleOption(o=>o.setName('role').setDescription('Trusted members allowed to submit (omit for administrators only)')))
 .addSubcommand(s=>s.setName('settings').setDescription('View automatic whitelist channel settings'))
 .addSubcommand(s=>s.setName('disable').setDescription('Stop new automatic whitelist requests'));
}
export async function handleWhitelistChannelCommand(i,db){
 if(!i.isChatInputCommand()||i.commandName!=='whitelist')return false;
 await i.deferReply({flags:MessageFlags.Ephemeral});
 if(!interactionAdmin(i))throw Error('Administrator permission required.');
 const g=i.guildId,sub=i.options.getSubcommand();
 if(sub==='setup'){
  if(!whitelistChannelEnabled)throw Error('Enable Message Content Intent in the Discord Developer Portal, set WHITELIST_CHANNEL_ENABLED=true in Railway, and redeploy first.');
  const channel=i.options.getChannel('channel',true),role=i.options.getRole('role');
  if(channel.type!==C.GuildText)throw Error('Choose a regular text channel.');
  if(role&&(role.id===g||role.managed))throw Error('Choose a trusted ordinary role, not @everyone or an integration-managed role.');
  const me=await i.guild.members.fetchMe();
  if(!channel.permissionsFor(me)?.has(P.ViewChannel|P.SendMessages|P.ReadMessageHistory))throw Error('Star Guard needs View Channel, Send Messages, and Read Message History in the selected channel.');
  await locked(db,g,c=>c.query('INSERT INTO pv_whitelist_channel(guild,channel,allowed_role,enabled) VALUES($1,$2,$3,true) ON CONFLICT(guild) DO UPDATE SET channel=EXCLUDED.channel,allowed_role=EXCLUDED.allowed_role,enabled=true,updated=now()',[g,channel.id,role?.id??null]));
  const result='Automatic whitelist enabled in <#'+channel.id+'>. '+(role?'Administrators and members with <@&'+role.id+'>':'Administrators only')+' can post one exact Minecraft Java username per message. New messages only; older messages and edits are ignored. Ordinary members can make one successful automatic submission. Ensure only approved members have the selected role and channel access; typing a username does not prove ownership.';
  await i.editReply({content:result,allowedMentions:quiet});
 }else if(sub==='disable'){
  await locked(db,g,c=>c.query('UPDATE pv_whitelist_channel SET enabled=false,updated=now() WHERE guild=$1',[g]));
  await i.editReply('Automatic whitelist disabled. Already queued jobs are not cancelled or removed.');
 }else{
  const cfg=await settings(db,g);
  await i.editReply({content:cfg?'Channel: <#'+cfg.channel+'>\nAllowed: '+(cfg.allowed_role?'Administrators and <@&'+cfg.allowed_role+'>':'Administrators only')+'\nConfigured: '+(cfg.enabled?'Enabled':'Disabled')+'\nMessage reading: '+(whitelistChannelEnabled?'Enabled':'Disabled in Railway'):'No automatic whitelist channel configured.',allowedMentions:quiet});
 }
 return true;
}
async function reply(msg,content){
 await msg.reply({content,allowedMentions:quiet,failIfNotExists:true}).catch(()=>{});
}
export async function handleWhitelistMessage(msg,db,guild){
 // The only content inspected is a new human message in the configured guild/channel.
 if(!whitelistChannelEnabled||msg.guildId!==guild||msg.author?.bot||msg.webhookId||msg.system)return;
 const cfg=await settings(db,guild);
 if(!whitelistMessageEligible(msg,guild,cfg))return;
 const name=parseWhitelistName(msg.content);
 if(!name||!allowAttempt(msg.author.id))return; // Ignore invalid names and rapid repeat posts.
 const member=await msg.guild.members.fetch({user:msg.author.id,force:true}).catch(()=>null);
 if(!member)return;
 const admin=isAdministrator(msg.guild,member.id,member.permissions);
 const roles=[...member.roles.cache.keys()];
 if(!canSubmitWhitelist(admin,roles,cfg.allowed_role))return;
 let result;
 try{
  result=await locked(db,guild,async c=>{
   const current=await settings(c,guild);
   if(!whitelistMessageEligible(msg,guild,current)||!canSubmitWhitelist(admin,roles,current.allowed_role))return null;
   // Message-create replay or a reconnect cannot queue the same post twice.
   if(await row(c,'SELECT 1 FROM pv_whitelist_posts WHERE guild=$1 AND message=$2',[guild,msg.id]))return null;
   const prior=await row(c,`SELECT p.name,j.status FROM pv_whitelist_posts p JOIN pv_mc_jobs j ON j.id=p.job_id
    WHERE p.guild=$1 AND p.actor=$2 AND j.status IN ('pending','running','completed') ORDER BY p.created DESC LIMIT 1`,[guild,member.id]);
   if(!admin&&prior)return {text:prior.status==='completed'?'You already have a successful automatic whitelist submission. Contact staff to change your Minecraft account.':'Your whitelist request is already queued. Please wait for Minecraft to confirm it.'};
   const duplicate=await row(c,`SELECT 1 FROM pv_whitelist_posts p JOIN pv_mc_jobs j ON j.id=p.job_id
    WHERE p.guild=$1 AND lower(p.name)=lower($2) AND j.status IN ('pending','running','completed') LIMIT 1`,[guild,name]);
   if(duplicate)return {text:'This username has already been submitted successfully or is awaiting confirmation. Contact staff if whitelist access needs changing.'};
   const pending=await row(c,"SELECT 1 FROM pv_mc_jobs WHERE guild=$1 AND lower(name)=lower($2) AND status IN ('pending','running') LIMIT 1",[guild,name]);
   if(pending)return {text:'A whitelist change for this username is already queued. Please wait.'};
   const id=await enqueueWhitelistLocked(c,guild,member.id,'add',name);
   await c.query('INSERT INTO pv_whitelist_posts(guild,message,channel,actor,name,job_id) VALUES($1,$2,$3,$4,$5,$6)',[guild,msg.id,msg.channelId,member.id,name,id]);
   return {text:'⏳ Whitelist request queued for **'+name+'**. I will confirm it after the Minecraft server verifies the change.'};
  });
 }catch(e){result={text:e.code?'Could not queue the whitelist request. Please contact staff.':String(e.message).slice(0,200)};}
 if(result?.text)await reply(msg,result.text);
}
// Claim final notifications transactionally to avoid duplicate messages across restarts.
export function startWhitelistNotifications(client,db,guild){
 if(!whitelistChannelEnabled)return;
 let busy=false;
 const tick=async()=>{
  if(busy||!client.isReady())return;busy=true;
  try{
   const results=(await db.query(`WITH selected AS (
    SELECT p.guild,p.message FROM pv_whitelist_posts p JOIN pv_mc_jobs j ON j.id=p.job_id
    WHERE p.guild=$1 AND p.notified_at IS NULL AND j.status IN ('completed','failed')
    ORDER BY p.created LIMIT 10 FOR UPDATE OF p SKIP LOCKED
   ) UPDATE pv_whitelist_posts p SET notified_at=now() FROM selected s,pv_mc_jobs j
    WHERE p.guild=s.guild AND p.message=s.message AND j.id=p.job_id RETURNING p.channel,p.message,p.name,j.status`,[guild])).rows;
   for(const r of results){
    try{
     const channel=await client.channels.fetch(r.channel);
     if(channel?.guildId!==guild||channel.type!==C.GuildText)continue;
     const msg=await channel.messages.fetch(r.message);
     const content=whitelistResultText(r.name,r.status);
     if(content)await reply(msg,content);
    }catch{ /* Notification is best-effort; verified job remains in the dashboard. */ }
   }
  }catch(e){console.error('Whitelist notification check failed',e.code||'error');}
  finally{busy=false;}
 };
 setInterval(tick,15000).unref();
}
