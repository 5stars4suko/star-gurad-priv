import test from 'node:test';
import assert from 'node:assert/strict';
import {ticketTypes,ticketType,roleIds,staffAllowed,ticketInput,ticketChannelName} from './ticket-policy.mjs';
const guild='123456789012345678',mod='123456789012345679',admin='123456789012345680';
test('exactly three supported ticket types; reject prototype keys',()=>{
 assert.deepEqual(Object.keys(ticketTypes),['support','player','bug']);
 assert.equal(ticketType('player').label,'Player Reports');
 assert.equal(ticketType('__proto__'),null);assert.equal(ticketType('unknown'),null);
});
test('multiple unique staff roles, never everyone',()=>{
 assert.deepEqual(roleIds([mod,admin],guild),[mod,admin]);
 for(const bad of [[],[guild],[mod,mod],['invalid'],Array(6).fill(mod)])assert.throws(()=>roleIds(bad,guild));
});
test('only staff or administrator; outsider and opener not implicitly authorized',()=>{
 assert.equal(staffAllowed(false,[mod],[mod,admin]),true);
 assert.equal(staffAllowed(true,[],[mod]),true);
 assert.equal(staffAllowed(false,[guild],[mod,admin]),false);
 assert.equal(staffAllowed(false,[],[mod]),false);
});
test('ticket form validates lengths and whitespace and channel names do not expose player names',()=>{
 assert.deepEqual(ticketInput(' Test ',' Details '),{subject:'Test',details:'Details'});
 assert.throws(()=>ticketInput(' ','details'));
 assert.throws(()=>ticketInput('x'.repeat(101),'details'));
 assert.throws(()=>ticketInput('test','x'.repeat(1001)));
 assert.equal(ticketChannelName('player','123'),'ticket-player-123');
});
