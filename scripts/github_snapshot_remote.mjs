// Uses the user's existing standard Git Credential Manager login. Never prints,
// stores, or places its access token on the command line.
import {spawnSync,execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const login='Vvstellaw',name='my-xufei-friend',full=login+'/'+name;
const action=process.argv[2]||'status';
if(!['status','ensure','release'].includes(action))throw new Error('Use status, ensure or release');
const credential=spawnSync('git',['credential','fill'],{cwd:root,input:'protocol=https\nhost=github.com\n\n',encoding:'utf8',windowsHide:true,timeout:15000,env:{...process.env,GCM_INTERACTIVE:'Never',GIT_TERMINAL_PROMPT:'0'}});
const fields=Object.fromEntries((credential.stdout||'').split(/\r?\n/).filter(line=>line.includes('=')).map(line=>[line.slice(0,line.indexOf('=')),line.slice(line.indexOf('=')+1)]));
if(credential.status!==0||!fields.password)throw new Error('No existing GitHub credential; sign in through Git Credential Manager first.');
async function api(route,{method='GET',body,allow404=false}={}){
  const response=await fetch('https://api.github.com'+route,{method,headers:{Authorization:'Bearer '+fields.password,Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28','User-Agent':'my-xufei-friend-snapshot',...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{}),signal:AbortSignal.timeout(30000)});
  const value=await response.json();if(allow404&&response.status===404)return null;
  if(!response.ok)throw new Error('GitHub '+method+' '+route+' failed: HTTP '+response.status+' '+String(value.message||'').slice(0,180));
  return value;
}
const user=await api('/user');if(user.login!==login)throw new Error('Git credential account differs from the selected GitHub account; no changes made.');
let repository=await api('/repos/'+full,{allow404:true});
if(action==='ensure'&&!repository)repository=await api('/user/repos',{method:'POST',body:{name,private:true,description:'我的一个许飞朋友：聊天、显式记忆与RAG工程Alpha快照；正式账号和稳定上线仍在开发。',auto_init:false,has_wiki:false}});
if(!repository){console.log(JSON.stringify({repository:full,exists:false,authenticated_login:user.login}));process.exit(0);}
if(!repository.private||repository.owner.login!==login)throw new Error('Expected a private repository owned by the selected user; no code uploaded.');
const directory=path.join(root,'runtime/private/publish');await mkdir(directory,{recursive:true});
if(action==='release'){
  const version=JSON.parse(await readFile(path.join(root,'package.json'),'utf8')).version,tag='v'+version;
  const sha=execFileSync('git',['rev-parse',tag+'^{commit}'],{cwd:root,encoding:'utf8',windowsHide:true}).trim();
  const remoteCommit=await api('/repos/'+full+'/commits/'+encodeURIComponent(tag));if(remoteCommit.sha!==sha)throw new Error('Remote tag does not match local snapshot commit');
  let release=await api('/repos/'+full+'/releases/tags/'+encodeURIComponent(tag),{allow404:true});
  if(!release){
    const notes=await readFile(path.join(root,'docs/releases',tag+'.md'),'utf8');
    release=await api('/repos/'+full+'/releases',{method:'POST',body:{tag_name:tag,target_commitish:sha,name:tag+' · 内部工程 Alpha 快照',draft:false,prerelease:true,body:'源码快照 commit：`'+sha+'`\n\n'+notes}});
  }
  const receipt={repository:full,url:repository.html_url,visibility:'private',version,tag,commit:sha,release_url:release.html_url,uploaded_at:new Date().toISOString()};
  await writeFile(path.join(directory,'github-upload-'+tag+'.json'),JSON.stringify(receipt,null,2));console.log(JSON.stringify(receipt));
}else{
  const info={repository:full,url:repository.html_url,clone_url:repository.clone_url,visibility:'private',default_branch:repository.default_branch};
  await writeFile(path.join(directory,'github-repository.json'),JSON.stringify(info,null,2));console.log(JSON.stringify(info));
}
