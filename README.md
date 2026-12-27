# Star Guard Private V2 — development source
Prepared for offline development while Discord reviews the existing restriction. This is not a replacement bot identity or a deployed service. Leave DISCORD_ENABLED=false until Discord restores or explicitly authorizes developer access. Do not use these files to bypass platform enforcement.

## Implemented
- One configured private Discord guild and one authenticated Paper server bridge per instance.
- Discord /minecraft link and /minecraft unlink. Linking creates a single-use random code, valid for ten minutes; the online-mode authenticated Minecraft player enters /starlink CODE. Existing links are unique by Discord ID and Minecraft UUID. Unlink does not change the whitelist.
- /minecraft status: last heartbeat, server online count, maximum slots, version, whitelist state and JVM uptime. No recent heartbeat (>90 seconds) is reported as unavailable/offline, not as zero players.
- /minecraft stats: linked player playtime, player kills, deaths, mob kills and last seen. The plugin reports online players every heartbeat and quitting players on a best-effort basis. Historical players who have not connected while the bridge runs do not have statistics.
- /minecraft whitelist action:add|remove username:... and /minecraft job id:...: administrator-only queue. The server verifies the resulting whitelist membership and returns the outcome. No unrestricted remote console, no automatic whitelist opening, no operator commands. Operations are serialized, rate-limited, expire and retry only with a bounded lease. A player can be whitelisted by exact username before linking so linking works even when the server is private. Link codes alone never grant whitelist access.
- Admin-only web dashboard: live Minecraft heartbeat, statistics, and whitelist queue/results. Uses existing authorized Discord OAuth application; admin permission is checked on each protected request.
- Existing improved private SMP template with 12 categories, 52 channels, 8 roles, preview and explicit server-owner APPLY confirmation, ten-minute setup cooldown and paced Discord writes. Unrelated channels are preserved; no owner bypass or mass deletions.
- Basic single-member warn, timeout, kick, ban commands with role hierarchy validation, reason and confirmation for kick/ban, local case records.
- No public applications, interviews, creator recruitment, staff recruitment, reset, nuke, mass ban or mass role commands.

## Offline development
The Node source targets Node 22+ and PostgreSQL. The example environment contains empty secrets. DISCORD_ENABLED defaults false; offline mode binds only to loopback and does not log into Discord or register commands. The backend requires a development database, a placeholder-format 17–20 digit guild identifier (not a new Discord application), and an independent randomly generated 64-character lowercase hex bridge key. Never use or share a Discord token as a bridge key. The plugin uses the same bridge key. No external Discord deployment is required to test Minecraft-only bridge behavior.

Run npm run check and npm test for syntax and unit tests. With dependencies and a local PostgreSQL database available, the offline service may be started using npm start with DISCORD_ENABLED=false. The Paper companion project is inside paper-plugin. It targets Paper 1.21.11 and Java 21; build its JAR locally with Maven (mvn package from that folder). The source and Maven project are supplied, not a verified compiled plugin JAR. Maven/Paper dependencies were not available in this development environment. The plugin config accepts a loopback HTTP endpoint for local development or HTTPS for an authorized later installation. It requires a Minecraft server with online-mode authentication (offline mode/proxy configurations are not supported by this version).

## Scope and limitations
This is a clean private-only development edition, not a full port of the old Star Guard beta. Advanced moderation/AutoMod, automatic welcome and leave messages, autoroles, staff tools, tickets, event and creator tools, and additional dashboard settings remain planned. No application workflows were carried over. Player telemetry, link claims, whitelist operations, and Discord/OAuth/permission interactions require real server integration tests. No live Discord login, Railway deployment, bot identity changes or Minecraft server changes were performed.

## Ticket system (dev.2)
After updating the bot, retain the same Railway environment variables and PostgreSQL database. Tables are created automatically on startup. No Paper plugin update is needed.

- In Discord, an administrator runs `/ticket setup channel:#support staff_role:@Moderator`. Optionally select an existing category and up to four more staff roles (`staff_role_2` through `staff_role_5`). If omitted, a Tickets category is created or reused from the existing ticket settings. Existing category permissions are not modified; ticket channels have their own private overwrites.
- The panel posts General Support, Player Reports, and Bug Reports buttons. Each opens a tailored subject/details form. The ticket opener and configured staff roles can read and reply, and the opener can attach evidence. Discord administrators and the server owner inherently bypass channel restrictions.
- One active ticket per member per type, with a 60-second per-type cooldown. Staff can claim a ticket. Close Ticket prompts staff for a reason, retains the channel and conversation, and makes it read-only for ordinary opener/staff permissions. Administrator permissions inherently bypass read-only restrictions. Staff may remove old archives manually; no automated message or channel deletion.
- `/ticket settings` shows current settings. Running setup again changes the staff roles/category for future tickets only; existing tickets retain their original access and must be reviewed manually if staff roles change. Replacing the panel invalidates old buttons.
- The bot needs Manage Channels, Manage Roles, View Channel, Send Messages and Embed Links. Role selection is for trusted support staff. Existing users with administrator permission can view all tickets, including player reports. 
- No external Discord deployment was tested. The ticket feature is administered with slash commands; no ticket dashboard or transcript export was added.

## Configurable SMP panels (dev.3)
Run `/panel panel:<choice> channel:#channel` as a server administrator. Supported choices: Information Hub, Whitelist Information, Required Mods, Access Help, Account Linking, Server Status, Player Statistics, Server Rules, Getting Started, Server Information, Staff Information, FAQ and Support Tickets.

Examples:
- `/panel panel:Information Hub channel:#information` posts the complete Discord role, whitelist, account linking, required mods, status and support guide.
- `/panel panel:Required Mods channel:#required-mods content:<your real mod list and links>` posts the server's actual approved mods. The default message explicitly says that the list is not configured.
- `/panel panel:Whitelist Information channel:#whitelist` explains requesting staff whitelist access, then account linking.
- `/panel panel:Access Help channel:#access-help member_role:@SMP Member` creates a button to grant the selected ordinary member role to anyone able to see the panel in the configured private guild. If omitted, the bot uses the previously configured role or the SMP Member role from the private template. The bot must have Manage Roles and its role must be above the member role. Never configure this for a staff role. The bot rejects elevated roles and current/historical ticket staff roles.
- `/panel panel:Support Tickets channel:#support` relocates or reposts the existing ticket panel, retaining staff role and category configuration. Run `/ticket setup` first.

All information panels accept optional custom content (up to 3000 characters). If omitted, the previously saved text is kept; otherwise defaults are used. Supply the actual server address, rules, and mod list yourself; no server information is invented. Reposting in the same channel edits the tracked message if it still exists and is accessible. Moving a panel retires old interactive actions. The account-linking, status and personal-stats buttons return ephemeral results, not another member's data. The Access Help button grants Discord access only; it does not change the Minecraft whitelist. Configure the access-help channel's visibility carefully, because no further approval is required from users able to access it.

Database tables are added on startup; preserve existing Railway variables/database. No Paper bridge update is required. No live Discord integration test was performed.
