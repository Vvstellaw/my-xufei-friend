import http from 'node:http';
import {readFile,readdir,mkdir,writeFile} from 'node:fs/promises';
import {fileURLToPath,pathToFileURL} from 'node:url';
import path from 'node:path';
import {loadCorpus,PROMPT_VERSION} from './retrieval.mjs';
import {searchPlan,searchPublicWeb} from './web-search.mjs';
import {startStyleWorker} from './style-worker.mjs';
import {loadFriendProfile,FRIEND_VERSION} from './friend-profile.mjs';
import {openChatStore} from './storage/chat-store.mjs';
import {accountController} from './account-http.mjs';
import {startMaintenance} from './maintenance.mjs';
import {deepSeekProvider} from './model-provider.mjs';
import {createChatHandler} from './chat-handler.mjs';
import {runtimeConfig} from './runtime-config.mjs';
import {ASSEMBLER_VERSION} from './context-assembler.mjs';
import {MEMORY_VERSION} from './memory-service.mjs';
import {createPhoneAccess} from './phone-access.mjs';
import {openRuntime} from './open-runtime.mjs';
import {modelConfigVault} from './model-config.mjs';
import os from 'node:os';

const here=path.dirname(fileURLToPath(import.meta.url));
const root=path.dirname(here);
const appMode=process.argv.includes('--private')?'private':process.argv.includes('--api')?'api':process.env.FRIEND_MODE||'demo';
if(!['demo','api','private'].includes(appMode))throw new Error('FRIEND_MODE需为demo/api/private');
if(appMode!=='demo')try{process.loadEnvFile(path.join(root,'.env.local'));}catch(error){if(error.code!=='ENOENT')throw error;}
// No shared owner credential: each browser supplies its own temporary key.
delete process.env.DEEPSEEK_API_KEY;
const modelConfigs=modelConfigVault();
let model=process.env.DEEPSEEK_MODEL||'deepseek-flash';
const port=Number(process.env.MVP_PORT||(appMode==='private'?4174:4177));
let phoneHost=process.env.PHONE_HOST||'';
const phonePort=Number(process.env.PHONE_PORT||4176);
if(phoneHost&&(!/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(phoneHost)||!Object.values(os.networkInterfaces()).flat().some(address=>address?.family==='IPv4'&&address.address===phoneHost))){console.warn('手机入口已暂停：请将PHONE_HOST更新为当前Wi-Fi地址。本机入口继续运行。');phoneHost='';}
if(!Number.isInteger(phonePort)||phonePort<1024||phonePort>65535||phonePort===port)throw new Error('PHONE_PORT无效');
const phoneAccess=createPhoneAccess({host:phoneHost,port:phonePort});
if(!Number.isInteger(port)||port<1024||port>65535)throw new Error('MVP_PORT 无效');
const runtime=appMode==='private'?null:await openRuntime(root,{mode:appMode,model});
const corpus=runtime?.corpus||await loadCorpus(root);
const profile=runtime?.profile||await loadFriendProfile(root);
const styleWorker=runtime?.styleWorker||await startStyleWorker(root);
model=runtime?.model||model;
const activeStyleVersion=runtime?.styleVersion||'editorial-style-v2';
const backups=path.join(root,'runtime/backups',...(appMode==='private'?[]:[appMode]));
let store;
try{store=await openChatStore({directory:process.env.FRIEND_DB_DIR||path.join(root,'runtime/private',appMode==='private'?'chat-db':appMode+'-chat-db'),beforeMigration:async(db,version)=>{
  await mkdir(backups,{recursive:true});
  await writeFile(path.join(backups,'pre-migration-'+version+'-'+new Date().toISOString().replace(/[:.]/g,'-')+'.tar'),Buffer.from(await (await db.dumpDataDir('none')).arrayBuffer()));
}});}
catch(error){styleWorker.close();throw error;}
const chatRuntime=createChatHandler({store,corpus,profile,styleWorker,model,styleVersion:activeStyleVersion,generate:runtime?.generate||deepSeekProvider({model,profile}),
  search:runtime?.search||(async()=>({status:'not_requested',sources:[],queries:[]})),...(runtime?{retrieve:runtime.retrieve,assemble:runtime.assemble}:{})});
const accountHttp=accountController(store);
const maintenance=startMaintenance({store,directory:backups,onError:()=>console.error('自动备份失败，请检查磁盘与备份目录。')});
try{await maintenance.backup();}catch(error){await maintenance.close();styleWorker.close();await store.close();throw error;}
const articlePath=runtime?.materialPaths.article||path.join(path.dirname(corpus.metadataPath),'阅读.html');
const cataloguePath=path.join(root,'data/02_整理工作区/资料目录.html');
const rawPath=runtime?null:registeredMaterialPath(corpus.metadata.raw_path);
const frontendPath=path.join(root,'frontend/dist');
const frontendAssets=await readdir(path.join(frontendPath,'assets'),{withFileTypes:true}).catch(()=>{throw new Error('请先运行 npm run build 构建手机页面');});
const allowedHosts=new Set([`127.0.0.1:${port}`,`localhost:${port}`]);
const staticFiles=new Map([
  ['/',[path.join(frontendPath,'index.html'),'text/html; charset=utf-8']],
  ['/privacy',[path.join(frontendPath,'privacy.html'),'text/html; charset=utf-8']],
  ['/lab/',[path.join(here,'index.html'),'text/html; charset=utf-8']],
  ['/app.js',[path.join(here,'app.js'),'text/javascript; charset=utf-8']],
  ['/style.css',[path.join(here,'style.css'),'text/css; charset=utf-8']],
  ['/materials/article',[articlePath,'text/html; charset=utf-8']],
  ...(!runtime?[['/materials/original.jpg',[rawPath,'image/jpeg']]]:[]),
]);
for(const asset of frontendAssets){
  if(asset.isFile()&&/^[a-zA-Z0-9_-]+\.(js|css)$/.test(asset.name))staticFiles.set('/assets/'+asset.name,[path.join(frontendPath,'assets',asset.name),asset.name.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8']);
}
const headers={'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const json=(res,status,value)=>{res.writeHead(status,{...headers,'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify(value));};

function registeredMaterialPath(value){
  if(typeof value!=='string'||!value||path.isAbsolute(value))throw new Error('资料路径必须相对于项目目录');
  const resolved=path.resolve(root,value),relative=path.relative(root,resolved);
  if(relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('资料路径越过项目目录');
  return resolved;
}

function rebaseReaderLinks(value){
  const html=value.replace(/<div class="links">[\s\S]*?<\/div>/g,'<p><a href="/materials/original.jpg">打开原始截图</a></p>').replace(/<details><summary>来源与核对信息<\/summary>[\s\S]*?<\/details>/g,'<p class="muted">用户提供的文章截图；文字已对照截图核对，原始发布网页待核实。</p>');
  return html.replace(/\b(href|src)="([^"]*)"/g,(attribute,name,link)=>{
    if(!link||link.startsWith('#')||link.startsWith('/'))return attribute;
    try{
      const target=new URL(link.replaceAll('&amp;','&'),pathToFileURL(articlePath));
      if(target.protocol!=='file:')return attribute;
      const targetPath=fileURLToPath(target);
      if(path.relative(rawPath,targetPath)==='')return `${name}="/materials/original.jpg"`;
      if(path.relative(cataloguePath,targetPath)==='')return `${name}="/"`;
    }catch{}
    return attribute;
  });
}

async function bodyJson(req,maxBytes=64000){
  const chunks=[];let size=0;
  for await(const chunk of req){size+=chunk.length;if(size>maxBytes){const error=new Error('消息太长，请缩短后重试');error.status=413;throw error;}chunks.push(chunk);}
  try{const body=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!body||typeof body!=='object'||Array.isArray(body))throw new Error();return body;}catch{const error=new Error('请求格式不正确');error.status=400;throw error;}
}
const handleRequest=async(req,res)=>{
  try{
    const onPhone=phoneAccess.isPhone(req),hosts=onPhone?new Set([`${phoneHost}:${phonePort}`]):allowedHosts;
    if(!hosts.has(req.headers.host))return json(res,403,{error:'请求地址不允许'});
    if(req.headers.origin&&!new Set([...hosts].map(host=>'http://'+host)).has(req.headers.origin))return json(res,403,{error:'请求来源不允许'});
    const url=new URL(req.url,`http://127.0.0.1:${port}`);
    const access=phoneAccess.authorize(req,res,url);if(access.handled)return;
    if(req.method==='GET'&&url.pathname==='/api/health')return json(res,styleWorker.available()?200:503,{status:styleWorker.available()?'ok':'degraded',model,provider:runtime?.provider||'DeepSeek official',prompt_version:runtime?'open-example-context-v1':PROMPT_VERSION,style_version:activeStyleVersion,friend_version:profile.manifest.version,assembler_version:runtime?'open-example-context-v1':ASSEMBLER_VERSION,memory_version:MEMORY_VERSION,runtime_config_version:runtimeConfig.version,style_retrieval:runtime?'example_keywords':styleWorker.available()?'local_bge_rrf':'unavailable',public_search:runtime?'disabled':'DeepSeek Search API; automatic when relevant',materials:{source_id:corpus.metadata.source_id,title:corpus.metadata.title,paragraphs:corpus.paragraphs.length,status:corpus.metadata.source_status_label},storage:store.kind,mode:appMode,notice:runtime?.notice||'私有资料实验模式'});
    if(url.pathname.startsWith('/api/')){
      const identity=await accountHttp.identify(req,res,access.user),user=identity.user;
      if(await accountHttp.handle(req,res,url,identity)){
        if(res.statusCode<300&&/^\/api\/auth\/(login|register|logout|delete|password)$/.test(url.pathname))modelConfigs.clear(req);
        return;
      }
      if(url.pathname==='/api/model-config')return modelConfigs.handle(req,res,url,user,req.method==='PUT'?await bodyJson(req,2048):undefined,json);
      if(req.method==='GET'&&url.pathname==='/api/data/export')return json(res,200,await store.data.exportUser(user));
      if(req.method==='GET'&&url.pathname==='/api/bootstrap')return json(res,200,{mode:modelConfigs.get(req,user)?'api':appMode,notice:modelConfigs.get(req,user)?'自己的API：聊天上下文会发送至DeepSeek，按你的账户计费':appMode==='api'?'请到设置 → 模型 API填写自己的key':runtime?.notice||'',identity:identity.account?'账号用户':onPhone?'手机内测配对':'游客试用',auth:identity.auth,can_authenticate:identity.canAuthenticate,phone_client:onPhone,phone_available:!identity.account&&!onPhone&&phoneAccess.available(),storage:store.kind,conversations:await store.listConversations(user)});
      if(req.method==='POST'&&url.pathname==='/api/phone-link'){
        if(identity.account)return json(res,409,{error:'请在手机HTTPS入口登录同一账号，账号不使用游客临时配对'});
        if(onPhone)return json(res,403,{error:'请在电脑端生成手机链接'});
        return json(res,201,phoneAccess.issue(user,req.headers['x-friend-space']==='qa'));
      }
      if(req.method==='POST'&&url.pathname==='/api/phone-access/close'){
        if(onPhone)return json(res,403,{error:'请在电脑端结束配对'});
        phoneAccess.revoke(user);return json(res,200,{revoked:true});
      }
      if(req.method==='POST'&&url.pathname==='/api/conversations')return json(res,201,await store.createConversation(user,await bodyJson(req)));
      const page=url.pathname.match(/^\/api\/conversations\/([a-f0-9-]+)\/messages$/i);
      if(req.method==='GET'&&page)return json(res,200,await store.page(user,page[1],url.searchParams.get('before')));
      const stop=url.pathname.match(/^\/api\/generations\/([a-f0-9-]+)\/stop$/i);
      if(req.method==='POST'&&stop){await chatRuntime.stop(user,stop[1]);return json(res,200,{stopped:true});}
      if(req.method==='POST'&&url.pathname==='/api/import-legacy')return json(res,201,await store.importLegacy(user,await bodyJson(req,2000000)));
      if(req.method==='GET'&&url.pathname==='/api/memories')return json(res,200,await store.memory.list(user));
      if(req.method==='PATCH'&&url.pathname==='/api/memory-settings')return json(res,200,await store.memory.settings(user,(await bodyJson(req)).enabled));
      if(req.method==='POST'&&url.pathname==='/api/memories'){
        const body=await bodyJson(req);return json(res,201,await store.memory.save(user,body.source_message_id,body.content,{maxChars:runtimeConfig.memory.max_chars,maxActive:runtimeConfig.memory.max_active}));
      }
      const memory=url.pathname.match(/^\/api\/memories\/([a-f0-9-]+)(\/source)?$/i);
      if(memory){
        if(req.method==='GET'&&memory[2])return json(res,200,await store.memory.source(user,memory[1]));
        if(req.method==='PATCH'&&!memory[2]){const body=await bodyJson(req);return json(res,200,await store.memory.edit(user,memory[1],body.content,body.revision,runtimeConfig.memory.max_chars));}
        if(req.method==='DELETE'&&!memory[2]){await store.memory.remove(user,memory[1]);return json(res,200,{deleted:true});}
      }
      if(req.method==='POST'&&url.pathname==='/api/chat'){
        if(!(req.headers['content-type']||'').startsWith('application/json'))return json(res,415,{error:'请使用JSON请求'});
        const config=modelConfigs.get(req,user);
        if(!config&&appMode!=='demo')return json(res,428,{error:'请先在设置 → 模型 API填写自己的API key。'});
        const options=config?{model:config.model,generate:deepSeekProvider({apiKey:config.key,model:config.model,profile}),...(!runtime?{search:(history,enabled,signal)=>searchPublicWeb(searchPlan(history.at(-1).content,history.slice(0,-1),enabled),{apiKey:config.key,signal})}:{})}:{};
        return await chatRuntime.handle(req,res,await bodyJson(req),user,headers,options);
      }
      return json(res,404,{error:'接口不存在'});
    }
    if(req.method==='GET'&&url.pathname==='/favicon.ico'){res.writeHead(204,headers);return res.end();}
    if(req.method!=='GET')return json(res,405,{error:'方法不允许'});
    const file=staticFiles.get(url.pathname);
    if(!file)return json(res,404,{error:'页面不存在'});
    let content=await readFile(file[0]);
    if(url.pathname==='/materials/article'&&!runtime){
      // Rebase the registered offline reader's links onto this server's explicit routes.
      content=Buffer.from(rebaseReaderLinks(content.toString('utf8')));
    }
    res.writeHead(200,{...headers,'Content-Type':file[1],'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'"});res.end(content);
  }catch(error){if(!res.headersSent)json(res,error.status||500,{error:error.status?error.message:'本地服务出现问题，请稍后重试。'});else res.end();}
};
const server=http.createServer(handleRequest);
const phoneServer=phoneHost?http.createServer(handleRequest):null;
if(phoneServer){
  phoneServer.listen(phonePort,phoneHost,()=>{phoneAccess.setReady(true);console.log(`Phone preview ready: http://${phoneHost}:${phonePort} (pairing required)`);});
  phoneServer.on('error',error=>{phoneAccess.setReady(false);console.error('手机入口启动失败：'+error.code);});
}
server.listen(port,'127.0.0.1',()=>console.log(`Chat ready: http://127.0.0.1:${port} | ${appMode} | ${model}`));
server.on('error',error=>{styleWorker.close();phoneAccess.setReady(false);phoneServer?.close();void store.close();console.error(error.code==='EADDRINUSE'?`端口 ${port} 已占用，请检查是否已启动或修改 MVP_PORT。`:'本地服务启动失败');process.exitCode=1;});
let stopping=false;
for(const signal of ['SIGINT','SIGTERM'])process.on(signal,()=>{
  if(stopping)return;stopping=true;
  void(async()=>{await chatRuntime.shutdown();modelConfigs.close();styleWorker.close();phoneServer?.close();await new Promise(resolve=>server.close(resolve));await maintenance.close();await store.close();process.exit(0);})();
});
