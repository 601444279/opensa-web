import assert from 'node:assert/strict';
import test from 'node:test';
import { legacyAccount, roleAccount, isCompanionOf } from '../src/companion/account.ts';
globalThis.location = {port:'5180'};
const db = new Map();
globalThis.localStorage = {getItem:k=>db.get(k)??null,setItem:(k,v)=>db.set(k,v)};
const {loadCompanionSave} = await import('../src/companion/types.ts');
test('15 位上限、双角色、旧伙伴和网关校验',()=>{
  const ids = new Set();
  for (const owner of ['abcd','ab-cd','abcdefghijklmn','abcdefghijklmno']) {
    for (const character of ['甲','乙']) for(let i=1;i<=4;i++){
      const id=loadCompanionSave(owner,character,i).account;
      assert.match(id,/^[a-z0-9]{1,15}$/);
      assert.ok(isCompanionOf(owner,id,character));
      assert.ok(!isCompanionOf(owner,id,'丙'));
      assert.ok(!isCompanionOf('different',id,character));
      ids.add(id);
    }
  }
  assert.equal(ids.size,32);
  for(const owner of ['abcdefghijklm','abcdefghijklmn','abcdefghijklmno']){
    const key='sa.companion1.'+owner+'.甲', old=legacyAccount(owner,1);
    const saved={...loadCompanionSave(owner,'甲'),account:old};
    db.set(key,JSON.stringify(saved));
    const after=loadCompanionSave(owner,'甲');
    assert.equal(after.account,old.length>15?roleAccount(owner,'甲',1):old);
    assert.equal(after.pass,saved.pass);
    assert.equal(after.charName,saved.charName);
    assert.equal(after.account,JSON.parse(db.get(key)).account);
    assert.ok(isCompanionOf(owner,after.account,'甲'));
  }
});
