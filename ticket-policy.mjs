// Shared, dependency-free ticket policy.
export const ticketTypes=Object.freeze({
 support:{label:'General Support',emoji:'💬',subject:'What do you need help with?',details:'Explain the issue and what you need help with.'},
 player:{label:'Player Reports',emoji:'🚩',subject:'Reported Minecraft or Discord player',details:'What happened? Include when, where, and evidence links.'},
 bug:{label:'Bug Reports',emoji:'🐛',subject:'Short description of the bug',details:'Describe steps to reproduce, expected/actual results and version.'}
});
export const ticketType=k=>Object.hasOwn(ticketTypes,k)?ticketTypes[k]:null;
export function roleIds(ids,guild){
 if(!Array.isArray(ids)||ids.length<1||ids.length>5||ids.some(id=>typeof id!=='string'||!/^\d{17,20}$/.test(id)||id===guild)||new Set(ids).size!==ids.length)throw Error('Select one to five distinct staff roles, excluding @everyone.');
 return ids;
}
export function staffAllowed(admin,memberRoles,configured){
 return !!admin || (Array.isArray(memberRoles)&&Array.isArray(configured)&&configured.some(id=>memberRoles.includes(id)));
}
export function ticketInput(subject,details){
 subject=String(subject??'').trim();details=String(details??'').trim();
 if(!subject||subject.length>100||!details||details.length>1000)throw Error('Enter a subject (1–100 characters) and details (1–1,000 characters).');
 return {subject,details};
}
export const ticketChannelName=(kind,id)=>'ticket-'+kind+'-'+id;
