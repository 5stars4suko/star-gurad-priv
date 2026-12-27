import http from 'node:http';
import {randomBytes} from 'node:crypto';
import {guildAdmin} from './permissions.mjs';
import {bridgeRoute,mcInfo,statusText,queueWhitelist} from './minecraft.mjs';
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const token=()=>randomBytes(32).toString('hex');
export function startServer({client,db,guild,secret,enabled}){
 const applicationId=process.env.DISCORD_CLIENT_ID,clientSecret=process.env.DISCORD_CLIENT_SECRET,base=process.env.DASHBOARD_URL;
 const origin=base?new URL(base).origin:null,oauth=enabled&&applicationId&&clientSecret&&origin?.startsWith('https://');
 const sessions=new Map(),states=new Map();
 setInterval(()=>{for(const m of [sessions,states])for(const [k,v] of m)if(v.expires<Date.now())m.delete(k);},60000).unref();
 const cookie=(key,value,seconds)=>key+'='+value+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age='+seconds;
 const page=(title,content)=>'<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>'+esc(title)+'</title><style>body{font:16px system-ui;background:#12131d;color:#f2f1ff;margin:0}header,main{max-width:1050px;margin:auto;padding:24px}header{display:flex;justify-content:space-between;align-items:center;border-bottom:1px solid #34354a}h1,h2{letter-spacing:-.04em}section{background:#1c1e2d;border:1px solid #34354a;border-radius:12px;padding:20px;margin:18px 0}button,a.btn{background:#8659e7;color:white;border:0;border-radius:8px;padding:10px 16px;font:inherit;text-decoration:none}a{color:#baa5ff}input,select{padding:10px;background:#12131d;color:white;border:1px solid #4b4d61;border-radius:8px;margin:5px}table{width:100%;border-collapse:collapse;font-size:14px}th,td{padding:10px;border-bottom:1px solid #34354a;text-align:left}small{color:#b6b7c9}div.scroll{overflow:auto}</style><header><strong>✦ Star Guard Private</strong><a href="/logout">Sign out</a></header><main>'+content+'</main></html>';
 const server=http.createServer(async(req,res)=>{
  const send=(status,body)=>{res.writeHead(status,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",'Referrer-Policy':'no-referrer'});res.end(body);};
  const go=path=>{res.writeHead(303,{Location:path,'Cache-Control':'no-store'});res.end();};
  try{
   const u=new URL(req.url,'http://localhost');
   if(u.pathname==='/minecraft/bridge')return await bridgeRoute(req,res,db,guild,secret);
   if(u.pathname==='/health')return send(200,'Development service ready');
   if(!oauth)return send(503,page('Offline development','<h1>Development mode</h1><p>Discord dashboard access is disabled. The authenticated Minecraft bridge can be tested locally.</p>'));
   const cookies=Object.fromEntries((req.headers.cookie||'').split(';').map(x=>x.trim().split('=')));
   if(u.pathname==='/login'&&req.method==='GET'){const state=token();states.set(state,{expires:Date.now()+600000});res.setHeader('Set-Cookie',cookie('pvstate',state,600));return go('https://discord.com/oauth2/authorize?'+new URLSearchParams({client_id:applicationId,redirect_uri:origin+'/callback',response_type:'code',scope:'identify',state}));}
   if(u.pathname==='/callback'&&req.method==='GET'){
    const state=u.searchParams.get('state'),p=states.get(state);if(!p||p.expires<Date.now()||state!==cookies.pvstate)return send(400,'Invalid login state.');states.delete(state);
    const r=await fetch('https://discord.com/api/v10/oauth2/token',{method:'POST',headers:{'Content-Type':'application/x-www-form-urlencoded'},body:new URLSearchParams({client_id:applicationId,client_secret:clientSecret,grant_type:'authorization_code',code:u.searchParams.get('code')||'',redirect_uri:origin+'/callback'}),signal:AbortSignal.timeout(10000)});if(!r.ok)return send(403,'Discord authorization failed.');
    const access=(await r.json()).access_token,me=await fetch('https://discord.com/api/v10/users/@me',{headers:{Authorization:'Bearer '+access},signal:AbortSignal.timeout(10000)});if(!me.ok)return send(403,'Discord profile unavailable.');const user=await me.json(),g=client.guilds.cache.get(guild);if(!await guildAdmin(g,user.id))return send(403,'Administrator permission required.');
    const id=token();sessions.set(id,{user:user.id,csrf:token(),expires:Date.now()+3600000});res.setHeader('Set-Cookie',cookie('pvsession',id,3600));return go('/');
   }
   if(u.pathname==='/logout'){sessions.delete(cookies.pvsession);res.setHeader('Set-Cookie',cookie('pvsession','',0));return go('/');}
   const s=sessions.get(cookies.pvsession),g=client.guilds.cache.get(guild);
   if(!s||s.expires<Date.now())return send(200,page('Sign in','<section><h1>Private SMP dashboard</h1><a class="btn" href="/login">Sign in with Discord</a></section>'));
   if(!await guildAdmin(g,s.user))return send(403,'Administrator permission required.');
   if(u.pathname!=='/')return send(404,'Not found.');
   if(req.method==='POST'){
    if(req.headers.origin!==origin)return send(403,'Invalid origin.');
    let raw='';for await(const chunk of req){raw+=chunk;if(raw.length>8000)return send(413,'Too large.');}
    const form=new URLSearchParams(raw);if(form.get('csrf')!==s.csrf||form.get('action')!=='whitelist')return send(403,'Invalid request.');
    await queueWhitelist(db,guild,s.user,form.get('operation'),form.get('username'));return go('/');
   }
   if(req.method!=='GET')return send(405,'Method not allowed.');
   const info=await mcInfo(db,guild);
   const table=(headers,rows)=>'<div class="scroll"><table><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr>'+rows.map(row=>'<tr>'+row.map(v=>'<td>'+esc(v)+'</td>').join('')+'</tr>').join('')+'</table></div>';
   return send(200,page('Minecraft','<h1>'+esc(g.name)+' — Minecraft</h1><section><h2>Server status</h2><p>'+esc(statusText(info.status))+'</p><small>Last heartbeat: '+esc(info.status?.last_seen||'Never')+'</small></section><section><h2>Whitelist management</h2><form method="post"><input type="hidden" name="csrf" value="'+esc(s.csrf)+'"><input type="hidden" name="action" value="whitelist"><select name="operation"><option value="add">Add player</option><option value="remove">Remove player</option></select><input name="username" placeholder="Minecraft username" pattern="[A-Za-z0-9_]{3,16}" required><button>Queue change</button></form>'+table(['Username','Action','Status','Result','ID'],info.jobs.map(j=>[j.name,j.action,j.status,j.result,j.id]))+'</section><section><h2>Player statistics</h2>'+table(['Player','Hours played','Player kills','Deaths','Mob kills','Last seen'],info.players.map(p=>[p.name,(p.stats.playTicks/72000).toFixed(1),p.stats.kills,p.stats.deaths,p.stats.mobKills,p.last_seen]))+'</section>'));
  }catch(e){console.error('Dashboard request error',e.code||'error');return send(500,page('Error','<h1>Request failed</h1><p>Check settings or retry.</p>'));}
 });
 server.listen(Number(process.env.PORT||3000),enabled?'0.0.0.0':'127.0.0.1',()=>console.log(enabled?'Private service ready':'Offline development bridge ready on loopback'));
}
