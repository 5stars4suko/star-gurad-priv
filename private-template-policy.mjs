// The invite-only SMP uses a minimal entry area and role-gated spaces.
export const privateRoles=['Management','Administrator','Moderator','Trial Moderator','Event Staff','SMP Member','Content Creator','Builder'];
export const privateStaff=['Management','Administrator','Moderator','Trial Moderator'];
export const privateManagement=['Management','Administrator'];
export const privateMemberRoles=['SMP Member',...privateStaff,'Event Staff'];
// Each text item is [name, read-only]; voice entries are explicitly separated.
export const privateLayout=[
 {name:'ENTRY',scope:'entry',text:[['welcome',true],['server-rules',true],['access-help',true]]},
 {name:'SERVER INFORMATION',scope:'members',text:[['announcements',true],['server-information',true],['server-status',true],['required-mods',true],['changelog',true],['whitelist-info',true]]},
 {name:'COMMUNITY',scope:'members',text:[['general',false],['introductions',false],['screenshots',false],['memes',false],['suggestions',false]]},
 {name:'SMP GAMEPLAY',scope:'members',text:[['smp-chat',false],['bases-and-builds',false],['trading',false],['teams',false],['lore',false],['looking-for-group',false]]},
 {name:'CREATOR LOUNGE',scope:'creators',text:[['content-chat',false],['collaborations',false],['recording-schedule',false],['uploads',false],['content-ideas',false]]},
 {name:'EVENTS',scope:'members',text:[['event-announcements',true],['event-signups',false],['event-chat',false],['event-results',true]]},
 {name:'SUPPORT',scope:'members',text:[['help',false],['bug-reports',false],['support-info',true]]},
 {name:'VOICE',scope:'members',voice:['General','SMP Lounge','AFK']},
 {name:'CREATOR VOICE',scope:'creators',voice:['Recording 01','Recording 02','Collaboration']},
 {name:'STAFF',scope:'staff',text:[['staff-chat',false],['staff-notices',false],['player-reports',false],['moderation-discussion',false],['staff-resources',false]],voice:['Staff Meeting']},
 {name:'MANAGEMENT',scope:'management',text:[['management-chat',false],['staff-management',false],['season-planning',false],['server-development',false]]},
 {name:'SYSTEM LOGS',scope:'management',text:[['moderation-logs',true],['automod-logs',true],['security-logs',true],['join-leave-logs',true]]}
];
export const privateAccess=scope=>scope==='entry'?[]:scope==='members'?privateMemberRoles:scope==='creators'?['Content Creator',...privateStaff]:scope==='staff'?privateStaff:scope==='management'?privateManagement:[];
export function privatePreview(){
 return 'Private Minecraft SMP — invite-only template\nRoles: '+privateRoles.join(', ')+'\n'+privateLayout.map(cat=>cat.name+' ['+cat.scope+']: '+[...(cat.text||[]).map(([name])=>name),...(cat.voice||[])].join(', ')).join('\n');
}
