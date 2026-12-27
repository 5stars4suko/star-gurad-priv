import 'dotenv/config';
import pg from 'pg';
import {Client,GatewayIntentBits as I,Events,SlashCommandBuilder,PermissionFlagsBits as P,MessageFlags} from 'discord.js';
import {guildOK,keyOK} from './minecraft-policy.mjs';
import {initMinecraft,minecraftCommand,handleMinecraft} from './minecraft.mjs';
import {initPrivateTemplate,applyPrivateTemplate} from './private-template.mjs';
import {privatePreview} from './private-template-policy.mjs';
import {interactionAdmin} from './permissions.mjs';
import {startServer} from './server.mjs';
import {initTickets,ticketCommand,handleTicket,ticketChannelDeleted} from './tickets.mjs';
import {initPanels,panelCommand,handlePanel} from './panels.mjs';
import {whitelistChannelEnabled,initWhitelistChannel,whitelistChannelCommand,handleWhitelistChannelCommand,handleWhitelistMessage,startWhitelistNotifications} from './whitelist-channel.mjs';
const enabled=process.env.DISCORD_ENABLED==='true',guild=process.env.PRIVATE_GUILD_ID,secret=process.env.MINECRAFT_BRIDGE_TOKEN;
if(!guildOK(guild)||!keyOK(secret)||!process.env.DATABASE_URL)throw Error('Configure PRIVATE_GUILD_ID, a separate 64-character lowercase hex bridge key, and DATABASE_URL.');
const db=new pg.Pool({connectionString:process.env.DATABASE_URL});
await initMinecraft(db);await initPrivateTemplate(db);await initTickets(db);await initPanels(db);await initWhitelistChannel(db);
await db.query("CREATE TABLE IF NOT EXISTS pv_cases(id bigserial PRIMARY KEY,guild text,actor text,target text,action text,reason text,created timestamptz DEFAULT now()); CREATE TABLE IF NOT EXISTS pv_template_limits(guild text PRIMARY KEY,updated timestamptz);");
let client=null;
if(enabled){
 if(!process.env.DISCORD_TOKEN)throw Error('Missing authorized Discord application token.');
 client=new Client({intents:[I.Guilds,I.GuildMembers,...(whitelistChannelEnabled?[I.GuildMessages,I.MessageContent]:[])]});
 const cmd=(name,desc)=>new SlashCommandBuilder().setName(name).setDescription(desc).setDMPermission(false);
 const template=cmd('template','Private SMP layout').setDefaultMemberPermissions(P.Administrator).addSubcommand(s=>s.setName('preview').setDescription('Preview the private SMP layout')).addSubcommand(s=>s.setName('setup').setDescription('Create private channels and roles (server owner only)').addStringOption(o=>o.setName('confirm').setDescription('Type APPLY').setRequired(true)).addStringOption(o=>o.setName('style').setDescription('Channel style').addChoices(...['modern','luxury','cosmic','minimal','professional','classic'].map(v=>({name:v,value:v})))));
 const moderate=cmd('moderation','Single-member moderation');
 for(const name of ['warn','timeout','kick','ban'])moderate.addSubcommand(s=>{
  s.setName(name).setDescription(name+' a member').addUserOption(o=>o.setName('member').setDescription('Member').setRequired(true)).addStringOption(o=>o.setName('reason').setDescription('Reason').setRequired(true).setMaxLength(300));
  if(name==='timeout')s.addIntegerOption(o=>o.setName('minutes').setDescription('Minutes').setRequired(true).setMinValue(1).setMaxValue(1440));
  if(name==='kick'||name==='ban')s.addStringOption(o=>o.setName('confirm').setDescription('Type CONFIRM').setRequired(true));return s;
 });
 const commands=[minecraftCommand(),template,moderate,ticketCommand(),panelCommand(),whitelistChannelCommand()];
 if(whitelistChannelEnabled){client.on(Events.MessageCreate,msg=>handleWhitelistMessage(msg,db,guild).catch(e=>console.error("Whitelist message handling failed",e.code||"error")));startWhitelistNotifications(client,db,guild);}
 client.on(Events.ChannelDelete,ch=>ticketChannelDeleted(db,ch).catch(e=>console.error("Ticket channel cleanup failed",e.code||"error")));
 client.once(Events.ClientReady,async()=>{
  const g=client.guilds.cache.get(guild);if(!g){console.error('Authorized configured guild not available.');return;}
  // Single configured guild; never registers global commands or joins any servers.
  try{await g.commands.set(commands.map(c=>c.toJSON()));console.log('Private server tools ready.');}catch(e){console.error('Command registration failed',e.code||'error');}
 });
 client.on(Events.InteractionCreate,async i=>{
  if(i.guildId!==guild)return;
  try{
   if(await handleWhitelistChannelCommand(i,db))return;
   if(await handlePanel(i,db))return;
   if(await handleTicket(i,db))return;
   if(!i.isChatInputCommand())return;
   if(await handleMinecraft(i,db))return;
   await i.deferReply({flags:MessageFlags.Ephemeral});
   if(i.commandName==='template'){
    if(!interactionAdmin(i))throw Error('Administrator permission required.');
    if(i.options.getSubcommand()==='preview')return i.editReply({content:privatePreview(),allowedMentions:{parse:[]}});
    if(i.user.id!==i.guild.ownerId||i.options.getString('confirm',true)!=='APPLY')throw Error('Server owner must explicitly confirm APPLY.');
    const r=await db.query("INSERT INTO pv_template_limits(guild,updated) VALUES($1,now()) ON CONFLICT(guild) DO UPDATE SET updated=now() WHERE pv_template_limits.updated<now()-interval '10 minutes' RETURNING guild",[guild]);if(!r.rowCount)throw Error('Template setup is rate-limited to once per ten minutes.');
    return i.editReply({content:await applyPrivateTemplate(i.guild,db,i.options.getString('style')||'modern'),allowedMentions:{parse:[]}});
   }
   if(i.commandName==='moderation'){
    const a=i.options.getSubcommand(),perms={warn:P.ModerateMembers,timeout:P.ModerateMembers,kick:P.KickMembers,ban:P.BanMembers};
    if(!i.memberPermissions?.has(perms[a]))throw Error('Insufficient moderation permission.');
    const target=i.options.getUser('member',true),m=await i.guild.members.fetch({user:target.id,force:true}),actor=await i.guild.members.fetch({user:i.user.id,force:true});
    if(target.id===i.user.id||target.id===i.guild.ownerId||target.id===client.user.id||!m.manageable||(i.user.id!==i.guild.ownerId&&actor.roles.highest.comparePositionTo(m.roles.highest)<=0))throw Error('Target cannot be moderated.');
    const reason=i.options.getString('reason',true),recent=await db.query("SELECT 1 FROM pv_cases WHERE guild=$1 AND actor=$2 AND created>now()-interval '5 seconds' LIMIT 1",[guild,i.user.id]);if(recent.rowCount)throw Error('Wait five seconds before another action.');
    if(['kick','ban'].includes(a)&&i.options.getString('confirm',true)!=='CONFIRM')throw Error('Type CONFIRM to proceed.');
    if(a==='timeout'){if(!m.moderatable)throw Error('Target cannot be timed out.');await m.timeout(i.options.getInteger('minutes',true)*60000,reason);}
    if(a==='kick'){if(!m.kickable)throw Error('Target cannot be kicked.');await m.kick(reason);}
    if(a==='ban'){if(!m.bannable)throw Error('Target cannot be banned.');await m.ban({reason});}
    const c=(await db.query('INSERT INTO pv_cases(guild,actor,target,action,reason) VALUES($1,$2,$3,$4,$5) RETURNING id',[guild,i.user.id,target.id,a,reason])).rows[0];return i.editReply('Recorded moderation case #'+c.id+'.');
   }
   return i.editReply('Command unavailable in the private development edition.');
  }catch(e){console.error('Command error',e.code||'error');const msg={content:e.code?'Operation failed. Check permissions and logs.':String(e.message).slice(0,500),allowedMentions:{parse:[]}};if(i.deferred||i.replied)await i.editReply(msg).catch(()=>{});else await i.reply({...msg,flags:MessageFlags.Ephemeral}).catch(()=>{});}
 });
}
startServer({client,db,guild,secret,enabled});
if(enabled)await client.login(process.env.DISCORD_TOKEN);
