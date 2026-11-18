import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {randomUUID} from 'node:crypto';
import {stripTypeScriptTypes} from 'node:module';
import path from 'node:path';
import {pathToFileURL} from 'node:url';
test('client accounts: adoption, per-account drafts, old memory response exclusion and logout cache clearing',async()=>{
  const directory=path.resolve('tmp/frontend-accounts-'+randomUUID());await mkdir(directory,{recursive:true});
  for(const name of ['api','stream','uuid','store']){
    const source=await readFile('frontend/src/'+name+'.ts','utf8');
    const code=stripTypeScriptTypes(source,{mode:'strip'}).replace(/(['"])\.\/(api|stream|uuid)\1/g,(_,quote,mod)=>quote+'./'+mod+'.mjs'+quote);
    await writeFile(path.join(directory,name+'.mjs'),code);
  }
  const previous={location:globalThis.location,localStorage:globalThis.localStorage,fetch:globalThis.fetch};
  const storage=new Map();globalThis.location={search:'',protocol:'https:',hostname:'friends.example'};globalThis.localStorage={getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)};
  let current='guest',hold=false,releaseOld=null;
  const identity={guest:{kind:'guest',user_id:'guest'},a:{kind:'account',user_id:'a',username:'用户A'},b:{kind:'account',user_id:'b',username:'用户B'},fresh:{kind:'guest',user_id:'fresh'}};
  const conv=id=>({id,title:id,use_materials:true,allow_web:false,created_at:'2026-11-18T01:00:00Z',updated_at:'2026-11-18T01:00:00Z'});
  const response=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json'}});
  globalThis.fetch=async(url,options={})=>{
    const selected=current,p=String(url),body=options.body?JSON.parse(options.body):{};
    if(p==='/api/health')return response({});
    if(p==='/api/auth/register'){current='a';return response({auth:identity.a},201);}
    if(p==='/api/auth/login'){if(body.password==='bad')return response({error:'用户名或密码不正确'},401);current=body.username;return response({auth:identity[current]});}
    if(p==='/api/auth/logout'){current='fresh';return response({ok:true});}
    if(p==='/api/bootstrap')return response({auth:identity[selected],can_authenticate:true,conversations:[conv(selected==='a'?'guest-conv':selected+'-conv')]});
    if(p==='/api/memories'){
      if(selected==='a'&&hold){hold=false;return new Promise(resolve=>{releaseOld=()=>resolve(response({enabled:true,items:[{id:'private-A',content:'A的旧记忆'}]}));});}
      return response({enabled:true,items:selected==='b'?[{id:'memory-B',content:'B的记忆'}]:[]});
    }
    if(p.includes('/messages')){const id=selected==='a'?'guest-conv':selected+'-conv';return response({conversation:conv(id),messages:selected==='fresh'?[]:[{id:'message-'+selected,role:'user',content:'内容-'+selected,created_at:'2026-11-18T01:00:00Z'}],older_cursor:null,generation:null});}
    throw new Error('Unexpected request '+p);
  };
  const {FriendStore}=await import(pathToFileURL(path.join(directory,'store.mjs')));const store=new FriendStore();
  try{
    await store.bootstrap();store.setDraft('游客草稿');await store.authenticate('register',{username:'用户A',password:'mock-password-never-persist',adoptGuest:true});
    assert.equal(store.snapshot().auth.user_id,'a');assert.equal(store.snapshot().draft,'游客草稿');store.setDraft('A的草稿');
    hold=true;const old=store.loadMemories();await Promise.resolve();await store.authenticate('login',{username:'b',password:'mock-password-never-persist',adoptGuest:false});
    assert.equal(store.snapshot().auth.user_id,'b');assert.equal(store.snapshot().draft,'');assert.equal(store.snapshot().chat.messages[0].text,'内容-b');
    releaseOld();await old;assert.equal(store.snapshot().memories.items[0].id,'memory-B','old account response must not overwrite new account state');
    store.setDraft('B的草稿');await store.logout();assert.equal(store.snapshot().auth.kind,'guest');assert.equal(store.snapshot().chat.messages.length,0);assert.equal(store.snapshot().draft,'');assert.equal(store.snapshot().memories.items.length,0);
    await store.authenticate('login',{username:'a',password:'mock-password-never-persist',adoptGuest:false});assert.equal(store.snapshot().draft,'A的草稿');
    await assert.rejects(store.authenticate('login',{username:'b',password:'bad',adoptGuest:false}),/用户名或密码/);assert.equal(store.snapshot().auth.user_id,'a');
    assert(!JSON.stringify([...storage.values()]).includes('mock-password-never-persist'));
  }finally{Object.assign(globalThis,previous);}
});
