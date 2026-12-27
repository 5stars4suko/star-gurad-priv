import test from 'node:test';
import assert from 'node:assert/strict';
import {panels,panelType,panelBody,activePanel,safeMemberRole} from './panel-policy.mjs';
test('all requested panel choices and combined onboarding hub exist',()=>{
 for(const k of ['information','whitelist','required-mods','access-help','tickets'])assert.ok(panelType(k));
 assert.ok(panels.information.text.includes('/starlink CODE'));
 assert.ok(panels.information.text.includes('whitelist'));
 assert.ok(panels.information.text.includes('Required Mods'));
 assert.deepEqual(panels['access-help'].buttons,['access']);
 assert.ok(Object.keys(panels).length<=25);
 assert.equal(panelType('__proto__'),null);
});
test('custom text persists across reposts; unknown and empty text rejected',()=>{
 assert.equal(panelBody('required-mods',' Fabric API ',null),'Fabric API');
 assert.equal(panelBody('required-mods',null,'Fabric API'),'Fabric API');
 assert.equal(panelBody('required-mods',null,null),panels['required-mods'].text);
 assert.throws(()=>panelBody('information','  ',null));
 assert.throws(()=>panelBody('information','x'.repeat(3001),null));
 assert.throws(()=>panelBody('tickets','text',null));
});
test('replaced or moved panels cannot grant roles or issue codes',()=>{
 const cfg={channel:'chan1',message:'msg1'};
 assert.equal(activePanel(cfg,'chan1','msg1'),true);
 assert.equal(activePanel(cfg,'chan2','msg1'),false);
 assert.equal(activePanel(cfg,'chan1','msg2'),false);
 assert.equal(activePanel(null,'chan1','msg1'),false);
});
test('only editable ordinary member roles can be granted',()=>{
 const role={id:'member',managed:false,editable:true,permissions:{bitfield:0n}};
 const ok=r=>safeMemberRole(r,'everyone',['staff'],8n|16n);
 assert.equal(ok(role),true);
 assert.equal(ok({...role,id:'everyone'}),false);
 assert.equal(ok({...role,id:'staff'}),false);
 assert.equal(ok({...role,managed:true}),false);
 assert.equal(ok({...role,editable:false}),false);
 assert.equal(ok({...role,permissions:{bitfield:8n}}),false);
 assert.equal(ok({...role,permissions:{bitfield:16n}}),false);
});
