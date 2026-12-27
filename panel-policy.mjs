export const panels=Object.freeze({
 information:{label:'Information Hub',emoji:'ℹ️',text:'Welcome to the private SMP! Here is everything you need to get started.\n\n**1. Discord access** — Use the Access Help panel to receive the SMP Member role.\n**2. Whitelist** — Post your exact Minecraft Java username in the configured whitelist channel if authorized, or ask staff to whitelist you. The Discord role does not grant Minecraft access.\n**3. Account linking** — Once whitelisted, press Link Account or run `/minecraft link` in Discord. Join Minecraft and run `/starlink CODE` within 10 minutes. Never share the code.\n**4. Required mods** — Check the Required Mods panel for the approved versions and downloads.\n**5. Server status** — Use Check Status or `/minecraft status` to see the latest heartbeat.\n**6. Help** — Open a General Support, Player Report, or Bug Report ticket when needed.',buttons:['link','status','stats']},
 whitelist:{label:'Whitelist Information',emoji:'📋',text:'The Minecraft whitelist is managed by server staff.\n\n1. If automatic whitelist is configured, post your exact Minecraft Java username in the whitelist channel. Otherwise contact staff in a General Support ticket.\n2. Wait for the bot or staff to confirm your whitelist access.\n3. Join the Minecraft server and link your account.\n\nReceiving a Discord role or linking an account does not automatically whitelist you.',buttons:['link']},
 'required-mods':{label:'Required Mods',emoji:'🧩',text:'The official required mod list and supported Minecraft versions have not been configured. Ask staff for the approved modpack and download links before joining.'},
 'access-help':{label:'Access Help',emoji:'🔑',text:'Use the button below to receive the SMP Member role and unlock the Discord member channels.',buttons:['access']},
 'account-linking':{label:'Account Linking',emoji:'🔗',text:'1. Make sure staff have whitelisted your Minecraft username.\n2. Click Link Account to receive a private one-time code.\n3. Join the Minecraft server and run `/starlink CODE` within 10 minutes.\n4. Use `/minecraft stats` to check your linked player stats.\n\nKeep your code private. Use `/minecraft unlink` to disconnect your account; this does not remove your whitelist entry.',buttons:['link']},
 'server-status':{label:'Server Status',emoji:'🟢',text:'Check the latest Minecraft server status, online player count, uptime, version, and whitelist state. An old or missing heartbeat is reported as unavailable rather than showing a false zero.',buttons:['status']},
 'player-stats':{label:'Player Statistics',emoji:'📊',text:'Check your linked Minecraft account statistics privately. View your playtime, player kills, deaths, mob kills, and last recorded activity. Link your account first.',buttons:['stats','link']},
 rules:{label:'Server Rules',emoji:'📜',text:'The official SMP rules have not been configured on this panel yet. Ask staff for the current rules before playing.'},
 'getting-started':{label:'Getting Started',emoji:'🚀',text:'Read the rules, use Access Help for your Discord member role, check the Required Mods panel, request whitelist access in the whitelist channel or from staff, and then link your Minecraft account. Contact support if you get stuck.',buttons:['link']},
 'server-info':{label:'Server Information',emoji:'🌌',text:'This is the private SMP. Ask staff for the approved Minecraft address, server version, and connection instructions. Check the latest server status using the button below.',buttons:['status']},
 staff:{label:'Staff Information',emoji:'🛡️',text:'Staff can help with whitelist access, moderation, and technical issues. Use a support ticket to contact the team. Please do not post sensitive reports in public channels.'},
 faq:{label:'Frequently Asked Questions',emoji:'❓',text:'**Why can’t I join Minecraft?** Check the whitelist channel confirmation or ask staff to confirm your whitelist entry and required versions.\n**How do I link my account?** Click Link Account and use the private code in Minecraft.\n**Can I view my stats?** Yes, after linking.\n**Where can I report bugs or players?** Open the appropriate support ticket.',buttons:['link','stats']},
 tickets:{label:'Support Tickets',emoji:'🎫',text:'',buttons:[]}
});
export const panelType=k=>Object.hasOwn(panels,k)?panels[k]:null;
export function panelBody(kind,provided,previous){
 const spec=panelType(kind);if(!spec||kind==='tickets')throw Error('Choose an information panel.');
 const content=provided==null?(previous??spec.text):String(provided).trim();
 if(!content||content.length>3000)throw Error('Panel content must be 1–3,000 characters.');
 return content;
}
export function activePanel(config,channel,message){
 return !!config&&config.channel===channel&&config.message===message;
}
export function safeMemberRole(role,guild,blocked,privilegedMask){
 return !!role&&typeof role.id==='string'&&role.id!==guild&&!role.managed&&role.editable===true&&!blocked.includes(role.id)&&(BigInt(role.permissions?.bitfield??0)&privilegedMask)===0n;
}
