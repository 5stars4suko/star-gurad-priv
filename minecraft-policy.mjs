import {createHash,timingSafeEqual} from 'node:crypto';
export const nameOK=v=>typeof v==='string'&&/^[A-Za-z0-9_]{3,16}$/.test(v);
export const uuidOK=v=>typeof v==='string'&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const guildOK=v=>typeof v==='string'&&/^\d{17,20}$/.test(v);
export const keyOK=v=>typeof v==='string'&&/^[0-9a-f]{64}$/.test(v);
export const codeOK=v=>typeof v==='string'&&/^[0-9A-F]{12}$/.test(v);
export const hash=v=>createHash('sha256').update(v).digest('hex');
export const matchesKey=(provided,secret)=>keyOK(provided)&&keyOK(secret)&&timingSafeEqual(Buffer.from(provided),Buffer.from(secret));
export const jobOK=(action,name)=>['add','remove'].includes(action)&&nameOK(name);
const n=(v,max)=>Number.isSafeInteger(v)&&v>=0&&v<=max;
export function playerSnapshot(p){
 if(!p||!uuidOK(p.uuid)||!nameOK(p.name)||!['playTicks','kills','deaths','mobKills'].every(k=>n(p[k],2147483647)))throw Error('Invalid player snapshot.');
 return {uuid:p.uuid.toLowerCase(),name:p.name,playTicks:p.playTicks,kills:p.kills,deaths:p.deaths,mobKills:p.mobKills};
}
export function heartbeat(p){
 if(!p||!n(p.online,10000)||!n(p.max,10000)||p.online>p.max||!n(p.uptime,Number.MAX_SAFE_INTEGER)||typeof p.version!=='string'||p.version.length>100||typeof p.whitelist!=='boolean'||!Array.isArray(p.players)||p.players.length>200)throw Error('Invalid heartbeat.');
 const players=p.players.map(playerSnapshot);if(new Set(players.map(x=>x.uuid)).size!==players.length)throw Error('Duplicate player.');
 return {online:p.online,max:p.max,uptime:p.uptime,version:p.version,whitelist:p.whitelist,players};
}
export function serverOnline(last,now=Date.now()){return !!last&&Number.isFinite(new Date(last).getTime())&&now-new Date(last).getTime()>=0&&now-new Date(last).getTime()<=90000;}
export const formatDuration=ms=>{const s=Math.floor(ms/1000);return Math.floor(s/86400)+'d '+Math.floor(s%86400/3600)+'h '+Math.floor(s%3600/60)+'m';};
