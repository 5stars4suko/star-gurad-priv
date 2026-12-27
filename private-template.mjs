import {ChannelType as C,PermissionFlagsBits as P,EmbedBuilder} from 'discord.js';
import {privateRoles,privateLayout,privateAccess} from './private-template-policy.mjs';
const quiet={parse:[]};
const pace=()=>new Promise(resolve=>setTimeout(resolve,850));
const locks=new Set();
const colors={'Management':0xe74c3c,'Administrator':0xf59e0b,'Moderator':0x9333ea,'Trial Moderator':0xc084fc,'Event Staff':0xf59e0b,'SMP Member':0x22c55e,'Content Creator':0xec4899,'Builder':0x60a5fa};
const styles={modern:'✦・',luxury:'✧・',cosmic:'🌌・',minimal:'',professional:'',classic:'『✦』'};
export async function initPrivateTemplate(db){await db.query("CREATE TABLE IF NOT EXISTS sg_private_template(guild text PRIMARY KEY,config jsonb NOT NULL DEFAULT '{}');");}
const read=[P.ViewChannel,P.ReadMessageHistory];
const allWrite=[P.SendMessages,P.SendMessagesInThreads,P.CreatePublicThreads,P.CreatePrivateThreads,P.AddReactions];
const voice=[P.Connect,P.Speak];
function overwrites(g,ids,scope,readOnly=false,isVoice=false){
 const everyone={id:g.id,deny:scope==='entry'?allWrite:[P.ViewChannel],...(scope==='entry'?{allow:read}:{})};
 const bot={id:g.client.user.id,allow:[...read,P.SendMessages,P.EmbedLinks,P.AttachFiles,P.ManageChannels,P.ManageMessages,...(isVoice?voice:[])]};
 const roles=privateAccess(scope).map(name=>({id:ids[name],allow:[...read,...(isVoice?voice:readOnly?[]:[P.SendMessages,P.EmbedLinks,P.AttachFiles])],...(readOnly&&!isVoice?{deny:allWrite}:{})}));
 // Trusted administrators and event staff may post in their designated announcement areas.
 if(readOnly&&!isVoice&&scope!=='entry')for(const r of roles){if([ids.Management,ids.Administrator].includes(r.id)||(scope==='members'&&r.id===ids['Event Staff'])){r.allow.push(P.SendMessages,P.EmbedLinks,P.AttachFiles);r.deny=r.deny.filter(p=>p!==P.SendMessages);}}
 if(scope==='entry')for(const name of ['Management','Administrator'])roles.push({id:ids[name],allow:[...read,P.SendMessages,P.EmbedLinks,P.AttachFiles]});
 return [everyone,bot,...roles];
}
export async function applyPrivateTemplate(g,db,style='modern'){
 if(locks.has(g.id))throw Error('Private template setup is already in progress.');
 locks.add(g.id);
 try{
  await g.channels.fetch();await g.roles.fetch();const me=await g.members.fetchMe();if(!me.permissions.has(P.ManageChannels|P.ManageRoles))throw Error('Star Guard requires Manage Channels and Manage Roles.');
  const cfg=(await db.query('SELECT config FROM sg_private_template WHERE guild=$1',[g.id])).rows[0]?.config||{};
  cfg.roles??={};cfg.categories??={};cfg.channels??={};cfg.messages??={};
  const save=()=>db.query('INSERT INTO sg_private_template(guild,config) VALUES($1,$2) ON CONFLICT(guild) DO UPDATE SET config=EXCLUDED.config',[g.id,cfg]);
  const prefix=styles[style]??styles.modern;let rolesCreated=0,channelsCreated=0;
  for(const name of privateRoles){
   let role=g.roles.cache.get(cfg.roles[name]);
   if(!role||role.managed||role.id===g.id){
    const candidates=g.roles.cache.filter(r=>r.name===name&&!r.managed&&r.id!==g.id);
    if(candidates.size>1)throw Error('Multiple roles named '+name+' exist. Rename duplicates before applying the template.');
    role=candidates.first();if(!role){await pace();role=await g.roles.create({name,color:colors[name],permissions:[],reason:'Star Guard private SMP template'});rolesCreated++;}
   }
   cfg.roles[name]=role.id;await save();
  }
  if(new Set(Object.values(cfg.roles)).size!==privateRoles.length)throw Error('Private template roles must be distinct.');
  for(const area of privateLayout){
   let category=g.channels.cache.get(cfg.categories[area.name]);
   const categoryName=prefix?prefix+area.name:area.name;
   const perms=overwrites(g,cfg.roles,area.scope,area.scope==='entry');
   if(!category||category.type!==C.GuildCategory){await pace();category=await g.channels.create({name:categoryName,type:C.GuildCategory,permissionOverwrites:perms,reason:'Star Guard private SMP template'});channelsCreated++;}
   else {await pace();await category.permissionOverwrites.set(perms);}
   cfg.categories[area.name]=category.id;await save();
   for(const [name,readOnly,isVoice] of [...(area.text||[]).map(([n,r])=>[n,r,false]),...(area.voice||[]).map(n=>[n,false,true])]){
    const k=area.name+':'+name,type=isVoice?C.GuildVoice:C.GuildText;
    const permissions=overwrites(g,cfg.roles,area.scope,readOnly,isVoice);let ch=g.channels.cache.get(cfg.channels[k]);
    if(!ch||ch.type!==type){await pace();ch=await g.channels.create({name:prefix+name,type,parent:category.id,permissionOverwrites:permissions,reason:'Star Guard private SMP template'});channelsCreated++;}
    else {await pace();await ch.permissionOverwrites.set(permissions);}
    cfg.channels[k]=ch.id;await save();
   }
  }
  const welcome=g.channels.cache.get(cfg.channels['ENTRY:welcome']);
  if(welcome&&(!cfg.messages.welcome||cfg.messages.welcome_channel!==welcome.id)){
   const memberRole=cfg.roles['SMP Member'],msg=await welcome.send({embeds:[new EmbedBuilder().setColor(0x9466ed).setTitle('Welcome to '+g.name.slice(0,100)).setDescription('This is the private SMP community. Read <#'+cfg.channels['ENTRY:server-rules']+'> before playing. Staff must assign <@&'+memberRole+'> for access to member channels. If you cannot access the server information, contact an administrator.')],allowedMentions:quiet});
   cfg.messages.welcome=msg.id;cfg.messages.welcome_channel=welcome.id;await save();
  }
  return 'Private Minecraft SMP template applied: '+channelsCreated+' channels/categories and '+rolesCreated+' roles created. Existing unrelated channels were not changed. Assign SMP Member to accepted players; add actual rules, server details, and whitelist instructions manually. Review any old public channels before using this as a private server.';
 }finally{locks.delete(g.id);}
}
