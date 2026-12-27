import test from 'node:test';
import assert from 'node:assert/strict';
import {parseWhitelistName,whitelistMessageEligible,canSubmitWhitelist,whitelistResultText} from './whitelist-channel-policy.mjs';
test('strict whitelist name parsing accepts single Java username or recognized prefix',()=>{
 for(const [raw,expected] of [['Player_123','Player_123'],[' IGN:  Username ','Username'],['Minecraft username: MyName','MyName'],['username: abc','abc']])assert.equal(parseWhitelistName(raw),expected);
 for(const raw of ['ab','abcdefghijklmnopq','Name Other','Name\nOther','IGN\n: MyName','/whitelist add Name','Name;op','<@1234567890>','@everyone','https://example.com','Name!','Player#1234',null])assert.equal(parseWhitelistName(raw),null);
});
test('only new humans in configured exact guild and channel can trigger requests',()=>{
 const cfg={enabled:true,channel:'channel'},m={guildId:'guild',channelId:'channel',author:{id:'actor',bot:false}};
 assert.equal(whitelistMessageEligible(m,'guild',cfg),true);
 for(const msg of [{...m,guildId:'other'},{...m,channelId:'thread'},{...m,author:{id:'bot',bot:true}},{...m,webhookId:'hook'},{...m,system:true}])assert.equal(whitelistMessageEligible(msg,'guild',cfg),false);
 assert.equal(whitelistMessageEligible(m,'guild',{...cfg,enabled:false}),false);
 assert.equal(whitelistMessageEligible(m,'guild',null),false);
});
test('administrator or explicitly selected trusted role only',()=>{
 assert.equal(canSubmitWhitelist(true,[],null),true);
 assert.equal(canSubmitWhitelist(false,['trusted'],'trusted'),true);
 assert.equal(canSubmitWhitelist(false,['other'],'trusted'),false);
 assert.equal(canSubmitWhitelist(false,['other'],null),false);
});
test('confirmation is never shown for pending/running jobs',()=>{
 for(const s of ['pending','running','unknown'])assert.equal(whitelistResultText('Player',s),null);
 assert.match(whitelistResultText('Player','completed'),/confirmed/);
 assert.match(whitelistResultText('Player','failed'),/could not confirm/);
 assert.throws(()=>whitelistResultText('bad name','completed'));
});
