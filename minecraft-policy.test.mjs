import test from 'node:test';
import assert from 'node:assert/strict';
import {nameOK,uuidOK,matchesKey,jobOK,heartbeat,playerSnapshot,serverOnline,formatDuration,codeOK} from './minecraft-policy.mjs';
const p={uuid:'fd27c820-4d3d-45a1-a972-2a424b4d58c2',name:'Player_1',playTicks:1200,kills:2,deaths:3,mobKills:4};
test('whitelist jobs are strictly constrained to valid usernames and two actions',()=>{assert.ok(jobOK('add','Player_1'));assert.ok(jobOK('remove','Player_1'));for(const s of ['x;op admin','player name','../p','a\nban','@a'])assert.equal(nameOK(s),false);assert.equal(jobOK('op','Player_1'),false);});
test('bridge tokens and link code shape',()=>{assert.ok(matchesKey('a'.repeat(64),'a'.repeat(64)));assert.equal(matchesKey('a'.repeat(64),'b'.repeat(64)),false);assert.equal(matchesKey('x','x'),false);assert.ok(codeOK('123ABC456DEF'));assert.ok(uuidOK(p.uuid));});
test('valid heartbeat accepts only bounded stats',()=>{const data={online:1,max:20,uptime:1000,version:'1.21.11',whitelist:true,players:[p]};assert.equal(heartbeat(data).players[0].name,'Player_1');assert.throws(()=>heartbeat({...data,online:21}));assert.throws(()=>heartbeat({...data,players:[p,p]}));assert.throws(()=>playerSnapshot({...p,kills:-1}));});
test('stale telemetry is offline and duration is readable',()=>{assert.ok(serverOnline(new Date(1000),2000));assert.equal(serverOnline(new Date(1000),92000),false);assert.equal(formatDuration(90061000),'1d 1h 1m');});
