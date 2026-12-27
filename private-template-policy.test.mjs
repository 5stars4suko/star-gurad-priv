import test from 'node:test';
import assert from 'node:assert/strict';
import {privateRoles,privateLayout,privateAccess,privatePreview} from './private-template-policy.mjs';
test('private template has only read-only entry channels visible to everyone',()=>{
 const entry=privateLayout.filter(c=>c.scope==='entry');assert.equal(entry.length,1);assert.ok(entry[0].text.every(([,read])=>read));
 assert.ok(!entry[0].text.some(([name])=>name==='server-information'||name==='whitelist-info'));
 for(const c of privateLayout.filter(c=>c.scope!=='entry'))assert.ok(privateAccess(c.scope).length>0);
});
test('ordinary SMP member cannot access staff and management areas',()=>{
 assert.ok(privateAccess('members').includes('SMP Member'));
 for(const scope of ['staff','management','creators'])assert.ok(!privateAccess(scope).includes('SMP Member'));
 assert.ok(!privateAccess('management').includes('Moderator'));
 assert.ok(privateAccess('creators').includes('Content Creator'));
});
test('all role references exist and preview fits a Discord reply',()=>{
 for(const c of privateLayout)for(const r of privateAccess(c.scope))assert.ok(privateRoles.includes(r));
 assert.ok(privatePreview().length<1900);
 assert.ok(privateLayout.length>=10);
});
