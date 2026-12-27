import {ActionRowBuilder,ButtonBuilder,ButtonStyle,ChannelType as C,EmbedBuilder,MessageFlags,PermissionFlagsBits as P,SlashCommandBuilder} from 'discord.js';
import {interactionAdmin} from './permissions.mjs';
import {linkCode,statusText,playerStatsText} from './minecraft.mjs';
import {repostTicketPanel} from './tickets.mjs';
import {panels,panelType,panelBody,activePanel,safeMemberRole} from './panel-policy.mjs';
const quiet={parse:[]},locks=new Set(),ephemeral=MessageFlags.Ephemeral;
const row=async(db,sql,args)=>(await db.query(sql,args)).rows[0];
const config=(db,g,kind)=>row(db,'SELECT * FROM pv_panels WHERE guild=$1 AND kind=$2',[g,kind]);
const privileged=Object.entries(P).filter(([name,value])=>typeof value==='bigint'&&(/^(Manage|Administrator|KickMembers|BanMembers|ModerateMembers|ViewAuditLog|ViewGuildInsights|MentionEveryone|MuteMembers|DeafenMembers|MoveMembers|CreateGuildExpressions|CreateEvents)/.test(name))).reduce((mask,[,value])=>mask|value,0n);
const buttons={link:{label:'Link Account',emoji:'🔗',style:ButtonStyle.Primary},status:{label:'Check Status',emoji:'🔄',style:ButtonStyle.Secondary},stats:{label:'My Stats',emoji:'📊',style:ButtonStyle.Secondary},access:{label:'Receive SMP Member Role',emoji:'🔑',style:ButtonStyle.Success}};
export async function initPanels(db){
 await db.query('CREATE TABLE IF NOT EXISTS pv_panels(guild text NOT NULL,kind text NOT NULL,channel text NOT NULL,message text NOT NULL,body text NOT NULL,member_role text,updated timestamptz NOT NULL DEFAULT now(),PRIMARY KEY(guild,kind))');
}
export function panelCommand(){
 return new SlashCommandBuilder().setName('panel').setDescription('Post or update a configurable SMP panel').setDMPermission(false).setDefaultMemberPermissions(P.Administrator)
 .addStringOption(o=>o.setName('panel').setDescription('Panel to post').setRequired(true).addChoices(...Object.entries(panels).map(([value,p])=>({name:p.label,value}))))
 .addChannelOption(o=>o.setName('channel').setDescription('Destination text channel').addChannelTypes(C.GuildText).setRequired(true))
 .addStringOption(o=>o.setName('content').setDescription('Custom panel text; omitted keeps saved text or default').setMaxLength(3000))
 .addRoleOption(o=>o.setName('member_role').setDescription('SMP Member role to grant (Access Help only)'));
}
async function validateMemberRole(g,db,roleId){
 if(!roleId)throw Error('Select the SMP Member role using member_role.');
 const me=await g.members.fetchMe();
 if(!me.permissions.has(P.ManageRoles))throw Error('Star Guard needs Manage Roles.');
 const role=await g.roles.fetch(roleId,{force:true}).catch(()=>null);
 const t=await row(db,'SELECT config FROM sg_private_template WHERE guild=$1',[g.id]);
 const staff=await row(db,'SELECT staff_roles FROM pv_ticket_config WHERE guild=$1',[g.id]);
 const past=await row(db,'SELECT 1 FROM pv_tickets WHERE guild=$1 AND $2=ANY(staff_roles) LIMIT 1',[g.id,roleId]);
 const blocked=[...(staff?.staff_roles??[]),...Object.entries(t?.config?.roles??{}).filter(([name])=>name!=='SMP Member').map(([,id])=>id),...(past?[roleId]:[])];
 if(!safeMemberRole(role,g.id,blocked,privileged))throw Error('Choose a non-staff member role below the bot role with no elevated permissions.');
 // Do not grant a role with staff powers conferred through channel overrides.
 await g.channels.fetch();
 if(g.channels.cache.some(ch=>{const overwrite=ch.permissionOverwrites?.cache.get(roleId);return overwrite&&(overwrite.allow.bitfield&privileged)!==0n;}))throw Error('The selected role has elevated channel permissions. Choose a regular member role.');
 return role;
}
function payload(kind,body,role){
 const spec=panelType(kind);
 const description=body+(kind==='access-help'?'\n\n**Role:** <@&'+role+'>\nThis grants Discord access only; staff still manage the Minecraft whitelist.':'');
 const list=(spec.buttons??[]).map(action=>{const b=buttons[action];return new ButtonBuilder().setCustomId('sgpanel:'+kind+':'+action).setLabel(b.label).setEmoji(b.emoji).setStyle(b.style);});
 return {embeds:[new EmbedBuilder().setTitle(spec.emoji+' '+spec.label).setDescription(description).setColor(0x9164ec).setFooter({text:'Star Guard Private • SMP Information'})],components:list.length?[new ActionRowBuilder().addComponents(...list)]:[],allowedMentions:quiet};
}
async function post(i,db){
 if(!interactionAdmin(i))throw Error('Administrator permission required.');
 const kind=i.options.getString('panel',true),spec=panelType(kind);
 if(!spec)throw Error('Unknown panel.');
 const channel=i.options.getChannel('channel',true),custom=i.options.getString('content'),selected=i.options.getRole('member_role');
 if(channel.type!==C.GuildText)throw Error('Select a server text channel.');
 if(selected&&kind!=='access-help')throw Error('member_role only applies to Access Help.');
 if(kind==='tickets'){
  if(custom)throw Error('Custom text applies to information panels; ticket panel has its own fixed prompts.');
  await repostTicketPanel(i.guild,db,channel);
  return i.editReply({content:'Support Tickets panel posted in <#'+channel.id+'>.',allowedMentions:quiet});
 }
 const lock=i.guildId+':'+kind;
 if(locks.has(lock))throw Error('That panel is currently being updated.');
 locks.add(lock);
 try{
  const old=await config(db,i.guildId,kind);
  const body=panelBody(kind,custom,old?.body);
  const me=await i.guild.members.fetchMe();
  if(!channel.permissionsFor(me)?.has(P.ViewChannel|P.SendMessages|P.EmbedLinks))throw Error('Star Guard needs permission to post embeds in that channel.');
  let role=null;
  if(kind==='access-help'){
   const template=await row(db,'SELECT config FROM sg_private_template WHERE guild=$1',[i.guildId]);
   role=await validateMemberRole(i.guild,db,selected?.id??old?.member_role??template?.config?.roles?.['SMP Member']);
  }
  const data=payload(kind,body,role?.id);
  let msg=old?.channel===channel.id?await channel.messages.fetch(old.message).catch(()=>null):null;
  if(msg&&msg.author.id===i.client.user.id)msg=await msg.edit(data);else msg=await channel.send(data);
  await db.query('INSERT INTO pv_panels(guild,kind,channel,message,body,member_role) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(guild,kind) DO UPDATE SET channel=EXCLUDED.channel,message=EXCLUDED.message,body=EXCLUDED.body,member_role=EXCLUDED.member_role,updated=now()',[i.guildId,kind,channel.id,msg.id,body,role?.id??null]);
  if(old&&old.channel!==channel.id){
   try{
    const previous=await i.guild.channels.fetch(old.channel);
    const m=await previous?.messages?.fetch(old.message);
    if(m?.author.id===i.client.user.id)await m.edit({embeds:[new EmbedBuilder().setTitle(spec.label).setDescription('This panel has moved. Ask staff for the current location.').setColor(0x64748b)],components:[],allowedMentions:quiet});
   }catch{ /* Old actions still fail the persisted active-panel check. */ }
  }
  return i.editReply({content:spec.label+' posted in <#'+channel.id+'>.'+(role?' Any non-bot member who can see this panel may claim <@&'+role.id+'>. Minecraft whitelist access is unchanged.':''),allowedMentions:quiet});
 }finally{locks.delete(lock);}
}
export async function handlePanel(i,db){
 if(i.isChatInputCommand()&&i.commandName==='panel'){
  await i.deferReply({flags:ephemeral});await post(i,db);return true;
 }
 if(!i.isButton()||!i.customId?.startsWith('sgpanel:'))return false;
 await i.deferReply({flags:ephemeral});
 const [,kind,action]=i.customId.split(':'),spec=panelType(kind);
 if(!spec?.buttons?.includes(action))throw Error('Invalid panel action.');
 const cfg=await config(db,i.guildId,kind);
 if(!activePanel(cfg,i.channelId,i.message.id))throw Error('This panel is no longer active. Use the latest panel.');
 let result;
 if(action==='link'){
  const code=await linkCode(db,i.guildId,i.user.id);
  result='Your one-time code: **'+code+'**. Run `/starlink '+code+'` in Minecraft within 10 minutes. Do not share this code.';
 }else if(action==='status'){
  result=statusText(await row(db,'SELECT data,last_seen FROM pv_mc_status WHERE guild=$1',[i.guildId]));
 }else if(action==='stats'){
  result=await playerStatsText(db,i.guildId,i.user.id);
 }else if(action==='access'){
  if(i.user.bot)throw Error('Bots cannot claim member access.');
  const role=await validateMemberRole(i.guild,db,cfg.member_role);
  const member=await i.guild.members.fetch({user:i.user.id,force:true});
  // Re-check the saved panel in case an administrator changed it during validation.
  const latest=await config(db,i.guildId,kind);
  if(!activePanel(latest,i.channelId,i.message.id)||latest.member_role!==role.id)throw Error('Panel configuration changed. Try the latest panel.');
  if(member.roles.cache.has(role.id))result='You already have the SMP Member role.';
  else{await member.roles.add(role,'Star Guard Access Help self-service member role');result='You received <@&'+role.id+'>. If you still cannot join Minecraft, ask staff to check your whitelist entry.';}
 }
 await i.editReply({content:result,allowedMentions:quiet});return true;
}
