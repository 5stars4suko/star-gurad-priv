import {ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelType as C,EmbedBuilder,MessageFlags,ModalBuilder,OverwriteType as O,PermissionFlagsBits as P,SlashCommandBuilder,TextInputBuilder,TextInputStyle} from 'discord.js';
import {interactionAdmin,isAdministrator} from './permissions.mjs';
import {ticketTypes,ticketType,roleIds,staffAllowed,ticketInput,ticketChannelName} from './ticket-policy.mjs';
const quiet={parse:[]},ephemeral=MessageFlags.Ephemeral,setupLocks=new Set();
const dbRow=async(db,q,args)=>(await db.query(q,args)).rows[0];
export async function initTickets(db){
 await db.query(`
 CREATE TABLE IF NOT EXISTS pv_ticket_config(guild text PRIMARY KEY,panel_channel text NOT NULL,panel_message text NOT NULL,category text NOT NULL,staff_roles text[] NOT NULL);
 CREATE TABLE IF NOT EXISTS pv_tickets(id bigserial PRIMARY KEY,guild text NOT NULL,opener text NOT NULL,kind text NOT NULL,staff_roles text[] NOT NULL,channel text UNIQUE,status text NOT NULL DEFAULT 'opening',created timestamptz NOT NULL DEFAULT now(),closed timestamptz,closed_by text,close_reason text,claimed_by text);
 CREATE UNIQUE INDEX IF NOT EXISTS pv_ticket_active ON pv_tickets(guild,opener,kind) WHERE status IN ('opening','open','closing');
 `);
}
export function ticketCommand(){
 return new SlashCommandBuilder().setName('ticket').setDescription('Private SMP support tickets').setDMPermission(false).setDefaultMemberPermissions(P.Administrator)
 .addSubcommand(s=>{
  s.setName('setup').setDescription('Post the ticket panel and configure staff access')
   .addChannelOption(o=>o.setName('channel').setDescription('Channel for the ticket panel').addChannelTypes(C.GuildText).setRequired(true))
   .addRoleOption(o=>o.setName('staff_role').setDescription('First ticket staff role').setRequired(true))
   .addChannelOption(o=>o.setName('category').setDescription('Existing category; omit to create or reuse Tickets').addChannelTypes(C.GuildCategory));
  for(let n=2;n<=5;n++)s.addRoleOption(o=>o.setName('staff_role_'+n).setDescription('Additional ticket staff role '+n));
  return s;
 }).addSubcommand(s=>s.setName('settings').setDescription('View current panel, category and staff roles'));
}
const panelPayload=()=>({embeds:[new EmbedBuilder().setTitle('SMP Support Center').setColor(0x9164ec).setDescription('Select the type of ticket you need. Your ticket will be private to you and the configured staff team. Server administrators can also access it.\n\n💬 **General Support** — Questions, account issues, or help with the server.\n🚩 **Player Reports** — Report rule violations or player misconduct.\n🐛 **Bug Reports** — Report glitches, plugin issues, or server errors.\n\nPlease provide details and avoid sharing passwords or private credentials.')],components:[new ActionRowBuilder().addComponents(...Object.entries(ticketTypes).map(([id,t])=>new ButtonBuilder().setCustomId('sgticket:open:'+id).setLabel(t.label).setEmoji(t.emoji).setStyle(ButtonStyle.Secondary)))],allowedMentions:quiet});
const controls=id=>[new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('sgticket:claim:'+id).setLabel('Claim').setStyle(ButtonStyle.Primary),new ButtonBuilder().setCustomId('sgticket:close:'+id).setLabel('Close Ticket').setStyle(ButtonStyle.Danger))];
const read=[P.ViewChannel,P.ReadMessageHistory],write=[P.SendMessages,P.AttachFiles,P.EmbedLinks,P.AddReactions],noThreads=[P.CreatePublicThreads,P.CreatePrivateThreads,P.SendMessagesInThreads];
function overwrites(g,roles,opener=null,closed=false){
 const result=[
 {id:g.id,type:O.Role,deny:[P.ViewChannel,...noThreads]},
 {id:g.client.user.id,type:O.Member,allow:[...read,...write,P.ManageChannels,P.ManageRoles],deny:noThreads},
 ...roles.map(id=>({id,type:O.Role,allow:closed?read:[...read,...write],deny:closed?[...write,...noThreads]:noThreads}))
 ];
 if(opener&&opener!==g.client.user.id)result.push({id:opener,type:O.Member,allow:closed?read:[...read,...write],deny:closed?[...write,...noThreads]:noThreads});
 return result;
}
const config=(db,g)=>dbRow(db,'SELECT * FROM pv_ticket_config WHERE guild=$1',[g]);
const row=(db,g,id)=>dbRow(db,'SELECT * FROM pv_tickets WHERE guild=$1 AND id=$2',[g,id]);
async function ensureStaff(i,t){
 const m=await i.guild.members.fetch({user:i.user.id,force:true});
 if(!staffAllowed(isAdministrator(i.guild,i.user.id,m.permissions),[...m.roles.cache.keys()],t.staff_roles))throw Error('Only configured ticket staff or server administrators can do that.');
}
async function setup(i,db){
 if(!interactionAdmin(i))throw Error('Administrator permission required.');
 const g=i.guild;
 if(setupLocks.has(g.id))throw Error('Ticket setup is already running.');
 setupLocks.add(g.id);
 try{
  const old=await config(db,g.id);
  const panel=i.options.getChannel('channel',true);
  const roles=roleIds([i.options.getRole('staff_role',true),...Array.from({length:4},(_,n)=>i.options.getRole('staff_role_'+(n+2)))].filter(Boolean).map(r=>r.id),g.id);
  const access=await dbRow(db,"SELECT member_role FROM pv_panels WHERE guild=$1 AND kind='access-help'",[g.id]);
  if(access?.member_role&&roles.includes(access.member_role))throw Error('The self-assignable SMP Member role cannot be a ticket staff role.');
  const me=await g.members.fetchMe();
  if(!me.permissions.has(P.ManageChannels|P.ManageRoles))throw Error('Star Guard needs Manage Channels and Manage Roles.');
  if(!panel.permissionsFor(me)?.has(P.ViewChannel|P.SendMessages|P.EmbedLinks))throw Error('Star Guard cannot post embeds in the selected panel channel.');
  await g.roles.fetch();
  if(roles.some(id=>!g.roles.cache.has(id)))throw Error('A selected staff role no longer exists.');
  let category=i.options.getChannel('category');
  if(!category&&old?.category)category=await g.channels.fetch(old.category).catch(()=>null);
  if(!category)category=await g.channels.create({name:'Tickets',type:C.GuildCategory,permissionOverwrites:overwrites(g,roles),reason:'Star Guard ticket setup'});
  if(category.type!==C.GuildCategory)throw Error('Choose a category, not a text channel.');
  // Do not modify permission overwrites on any existing category or unrelated channels.
  let message=null;
  if(old?.panel_channel===panel.id)message=await panel.messages.fetch(old.panel_message).catch(()=>null);
  if(message&&message.author.id===g.client.user.id)message=await message.edit(panelPayload());else message=await panel.send(panelPayload());
  await db.query('INSERT INTO pv_ticket_config(guild,panel_channel,panel_message,category,staff_roles) VALUES($1,$2,$3,$4,$5) ON CONFLICT(guild) DO UPDATE SET panel_channel=EXCLUDED.panel_channel,panel_message=EXCLUDED.panel_message,category=EXCLUDED.category,staff_roles=EXCLUDED.staff_roles',[g.id,panel.id,message.id,category.id,roles]);
  return i.editReply({content:'Ticket panel posted in <#'+panel.id+'>. New tickets will appear in <#'+category.id+'>. Staff: '+roles.map(id=>'<@&'+id+'>').join(', ')+'. Existing tickets retain the staff access they were created with.',allowedMentions:quiet});
 }finally{setupLocks.delete(g.id);}
}
export async function repostTicketPanel(g,db,panel){
 if(setupLocks.has(g.id))throw Error('Ticket setup is already running.');
 setupLocks.add(g.id);
 try{
  const old=await config(db,g.id);
  if(!old)throw Error('Run /ticket setup first to select staff roles and category.');
  const me=await g.members.fetchMe();
  if(!panel.permissionsFor(me)?.has(P.ViewChannel|P.SendMessages|P.EmbedLinks))throw Error('Star Guard cannot post embeds in the selected panel channel.');
  let message=old.panel_channel===panel.id?await panel.messages.fetch(old.panel_message).catch(()=>null):null;
  if(message&&message.author.id===g.client.user.id)message=await message.edit(panelPayload());else message=await panel.send(panelPayload());
  await db.query('UPDATE pv_ticket_config SET panel_channel=$2,panel_message=$3 WHERE guild=$1',[g.id,panel.id,message.id]);
  if(old.panel_channel!==panel.id){
   try{const previous=await g.channels.fetch(old.panel_channel);const m=await previous?.messages?.fetch(old.panel_message);if(m?.author.id===g.client.user.id)await m.edit({embeds:[new EmbedBuilder().setTitle('Support Tickets').setDescription('This panel has moved. Ask staff for the current location.').setColor(0x64748b)],components:[],allowedMentions:quiet});}catch{}
  }
 }finally{setupLocks.delete(g.id);}
}
function field(id,label,style,max,placeholder){
 return new ActionRowBuilder().addComponents(new TextInputBuilder().setCustomId(id).setLabel(label).setStyle(style).setMaxLength(max).setRequired(true).setPlaceholder(placeholder));
}
async function openTicket(i,db,kind,panelId){
 const type=ticketType(kind);if(!type)throw Error('Invalid ticket type.');
 await i.deferReply({flags:ephemeral});
 const g=i.guild,cfg=await config(db,g.id);
 if(!cfg||cfg.panel_message!==panelId||cfg.panel_channel!==i.channelId)throw Error('This ticket panel has been replaced. Use the latest panel.');
 const input=ticketInput(i.fields.getTextInputValue('subject'),i.fields.getTextInputValue('details'));
 await g.roles.fetch();
 const roles=roleIds(cfg.staff_roles,g.id);
 if(roles.some(id=>!g.roles.cache.has(id)))throw Error('Ticket staff settings need updating. Contact an administrator.');
 const category=await g.channels.fetch(cfg.category).catch(()=>null);
 if(!category||category.type!==C.GuildCategory)throw Error('Ticket category is unavailable. Contact an administrator.');
 const t=await dbRow(db,`INSERT INTO pv_tickets(guild,opener,kind,staff_roles)
 SELECT $1,$2,$3,$4 WHERE NOT EXISTS(SELECT 1 FROM pv_tickets WHERE guild=$1 AND opener=$2 AND kind=$3 AND created>now()-interval '60 seconds')
 ON CONFLICT DO NOTHING RETURNING *`,[g.id,i.user.id,kind,roles]);
 if(!t){
  const active=await dbRow(db,"SELECT channel FROM pv_tickets WHERE guild=$1 AND opener=$2 AND kind=$3 AND status IN ('opening','open','closing')",[g.id,i.user.id,kind]);
  throw Error(active?.channel?'You already have a ticket of this type: <#'+active.channel+'>':'A ticket is opening or you recently created one. Please wait before retrying.');
 }
 let ch;
 try{
  ch=await g.channels.create({name:ticketChannelName(kind,t.id),type:C.GuildText,parent:category.id,permissionOverwrites:overwrites(g,roles,i.user.id),topic:'Star Guard ticket #'+t.id+' • '+type.label,reason:'Private support ticket'});
  await db.query("UPDATE pv_tickets SET channel=$2,status='open' WHERE id=$1",[t.id,ch.id]);
  await ch.send({content:'<@'+i.user.id+'>',embeds:[new EmbedBuilder().setColor(0x9164ec).setTitle(type.emoji+' '+type.label+' #'+t.id).setDescription('Opened by <@'+i.user.id+'>. A staff member will assist you.').addFields({name:'Subject',value:input.subject},{name:'Details',value:input.details})],components:controls(t.id),allowedMentions:{parse:[],users:[i.user.id]}});
  return i.editReply({content:'Your private ticket is ready: <#'+ch.id+'>.',allowedMentions:quiet});
 }catch(e){
  if(ch){await db.query("UPDATE pv_tickets SET channel=$2,status='open' WHERE id=$1",[t.id,ch.id]).catch(()=>{});await i.editReply({content:'Ticket channel was created at <#'+ch.id+'>, but setup could not finish. Please contact staff there.',allowedMentions:quiet}).catch(()=>{});}
  else{await db.query("UPDATE pv_tickets SET status='failed',closed=now() WHERE id=$1",[t.id]).catch(()=>{});throw e;}
 }
}
async function staffControl(i,db,action,id){
 if(!/^\d{1,19}$/.test(id))throw Error('Invalid ticket.');
 const t=await row(db,i.guild.id,id);
 if(!t||t.channel!==i.channelId||t.status!=='open')throw Error('This ticket is not open.');
 await ensureStaff(i,t);
 if(action==='close'&&i.isButton()){
  return i.showModal(new ModalBuilder().setCustomId('sgticket:finish:'+id).setTitle('Close ticket #'+id).addComponents(field('reason','Reason for closing',TextInputStyle.Paragraph,500,'Explain the resolution or reason.')));
 }
 await i.deferReply({flags:ephemeral});
 if(action==='claim'){
  const claimed=await dbRow(db,"UPDATE pv_tickets SET claimed_by=$2 WHERE id=$1 AND status='open' AND claimed_by IS NULL RETURNING id",[id,i.user.id]);
  if(!claimed)throw Error('This ticket has already been claimed.');
  await i.channel.send({content:'Ticket claimed by <@'+i.user.id+'>.',allowedMentions:quiet});
  return i.editReply('Ticket claimed.');
 }
 const reason=i.fields.getTextInputValue('reason').trim();if(!reason||reason.length>500)throw Error('A closure reason is required.');
 const locked=await dbRow(db,"UPDATE pv_tickets SET status='closing',closed_by=$2,close_reason=$3 WHERE id=$1 AND status='open' RETURNING id",[id,i.user.id,reason]);
 if(!locked)throw Error('This ticket is already being closed.');
 try{
  await i.guild.roles.fetch();
  const roles=t.staff_roles.filter(id=>i.guild.roles.cache.has(id));
  await i.channel.permissionOverwrites.set(overwrites(i.guild,roles,t.opener,true),'Ticket closed by authorized staff');
 }catch(e){await db.query("UPDATE pv_tickets SET status='open',closed_by=NULL,close_reason=NULL WHERE id=$1 AND status='closing'",[id]);throw e;}
 await db.query("UPDATE pv_tickets SET status='closed',closed=now() WHERE id=$1 AND status='closing'",[id]);
 await i.channel.send({embeds:[new EmbedBuilder().setColor(0x64748b).setTitle('Ticket closed').setDescription('Closed by <@'+i.user.id+'>. This channel is retained as a read-only archive.').addFields({name:'Reason',value:reason})],allowedMentions:quiet}).catch(()=>{});
 await i.editReply('Ticket closed and archived. No messages were deleted.');
}
export async function handleTicket(i,db){
 if(i.isChatInputCommand()&&i.commandName==='ticket'){
  await i.deferReply({flags:ephemeral});
  if(!interactionAdmin(i))throw Error('Administrator permission required.');
  if(i.options.getSubcommand()==='setup')await setup(i,db);
  else{
   const cfg=await config(db,i.guild.id);
   await i.editReply({content:cfg?'Panel: <#'+cfg.panel_channel+'>\nCategory: <#'+cfg.category+'>\nNew ticket staff: '+cfg.staff_roles.map(id=>'<@&'+id+'>').join(', '):'No ticket panel configured. Run /ticket setup.',allowedMentions:quiet});
  }return true;
 }
 if(!(i.isButton()||i.isModalSubmit())||!i.customId?.startsWith('sgticket:'))return false;
 const [,action,arg,panelId]=i.customId.split(':');
 if(i.isButton()&&action==='open'){
  const type=ticketType(arg),cfg=await config(db,i.guild.id);
  if(!type||!cfg||cfg.panel_message!==i.message.id||cfg.panel_channel!==i.channelId)throw Error('This ticket panel has been replaced. Use the latest panel.');
  await i.showModal(new ModalBuilder().setCustomId('sgticket:submit:'+arg+':'+cfg.panel_message).setTitle(type.label).addComponents(field('subject',type.subject,TextInputStyle.Short,100,'Brief subject'),field('details','Details and evidence',TextInputStyle.Paragraph,1000,type.details)));
 }else if(i.isModalSubmit()&&action==='submit')await openTicket(i,db,arg,panelId);
 else if((i.isButton()&&['claim','close'].includes(action))||(i.isModalSubmit()&&action==='finish'))await staffControl(i,db,action,arg);
 else throw Error('Unknown ticket action.');
 return true;
}
export async function ticketChannelDeleted(db,ch){
 if(ch.guildId)await db.query("UPDATE pv_tickets SET status='closed',closed=now(),close_reason=COALESCE(close_reason,'Channel removed by server staff') WHERE guild=$1 AND channel=$2 AND status IN ('opening','open','closing')",[ch.guildId,ch.id]);
}
