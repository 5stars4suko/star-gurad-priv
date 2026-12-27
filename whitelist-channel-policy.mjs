import {nameOK} from './minecraft-policy.mjs';
export function parseWhitelistName(content){
 if(typeof content!=='string'||content.length>64)return null;
 const value=content.trim();
 const match=/^(?:(?:ign|minecraft username|username)[ \t]*:[ \t]*)?([A-Za-z0-9_]{3,16})$/i.exec(value);
 return match&&nameOK(match[1])?match[1]:null;
}
export function whitelistMessageEligible(msg,guild,config){
 return !!config?.enabled&&msg.guildId===guild&&msg.channelId===config.channel&&!msg.author?.bot&&!msg.webhookId&&!!msg.author?.id&&!msg.system;
}
export function canSubmitWhitelist(admin,roles,role){
 return !!admin||(typeof role==='string'&&Array.isArray(roles)&&roles.includes(role));
}
export function whitelistResultText(name,status){
 if(!nameOK(name))throw Error('Invalid username.');
 if(status==='completed')return '✅ **'+name+'** is confirmed on the Minecraft whitelist. You can now try joining the server and link your account.';
 if(status==='failed')return '⚠️ Minecraft could not confirm whitelist access for **'+name+'**. Please check your exact Java username or contact staff.';
 return null;
}
