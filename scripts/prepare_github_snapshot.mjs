import {readFile,writeFile,readdir,stat} from 'node:fs/promises';
import {execFileSync,spawnSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),command=process.argv[2]||'audit';
if(!['stage','audit'].includes(command))throw new Error('Use stage or audit');
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:20*1024*1024});
const roots=['mvp','frontend','scripts','tests','prototype','portfolio','hosting','docs','deployment','examples','.github'];
const skipped=new Set(['.git','node_modules','dist','__pycache__']);
const extensions=new Set(['.mjs','.js','.cjs','.ts','.tsx','.py','.ps1','.html','.css','.json','.sql','.md','.yaml','.yml','.svg','.sh','.txt','.drawio']);
const selected=[];
async function walk(relative){
  for(const item of await readdir(path.join(root,relative),{withFileTypes:true})){
    if(item.isSymbolicLink())continue;const name=path.posix.join(relative,item.name);
    if(item.isDirectory()){if(!skipped.has(item.name))await walk(name);}
    else if(extensions.has(path.extname(name))||['.gitignore','.env.example','Dockerfile','Caddyfile'].includes(item.name))selected.push(name);
  }
}
for(const directory of roots)await walk(directory);
for(const file of ['README.md','CHANGELOG.md','TODO.md','VERSION','LICENSE','THIRD_PARTY_NOTICES.md','CONTRIBUTING.md','SECURITY.md','.gitignore','.gitattributes','.dockerignore','.env.example','package.json','package-lock.json','资料怎么查看.md','data/README.md','runtime/README.md','evals/README.md'])selected.push(file);
await walk('evals/templates');
const ignoredResult=spawnSync('git',['check-ignore','--stdin','-z'],{cwd:root,input:Buffer.from(selected.join('\0')+'\0'),windowsHide:true,maxBuffer:10*1024*1024});
if(![0,1].includes(ignoredResult.status))throw new Error('git check-ignore failed');
const ignored=new Set(ignoredResult.stdout.toString('utf8').split('\0').filter(Boolean));
const files=[...new Set(selected.filter(name=>!ignored.has(name)))].sort();
if(command==='stage'){
  await writeFile(path.join(root,'tmp/github-snapshot-paths.nul'),Buffer.from(files.join('\0')+'\0'));
  git(['--literal-pathspecs','add','--pathspec-from-file=tmp/github-snapshot-paths.nul','--pathspec-file-nul']);
  // Git skips traversal into the existing Sites repository. Store its selected
  // source files as ordinary blobs without moving or altering that repository.
  const embedded=files.filter(name=>name.startsWith('hosting/friend-entry/'));
  const objects=spawnSync('git',['hash-object','-w','--no-filters','--stdin-paths'],{cwd:root,input:embedded.join('\n')+'\n',encoding:'utf8',windowsHide:true,maxBuffer:1024*1024});
  if(objects.status!==0)throw new Error('Could not hash embedded source');
  const hashes=objects.stdout.trim().split(/\r?\n/);if(hashes.length!==embedded.length)throw new Error('Embedded source hash count mismatch');
  const indexInfo=embedded.map((name,i)=>'100644 '+hashes[i]+'\t'+name+'\0').join('');
  const indexed=spawnSync('git',['update-index','--add','-z','--index-info'],{cwd:root,input:Buffer.from(indexInfo),windowsHide:true});
  if(indexed.status!==0)throw new Error('Could not stage embedded source');
}
const entries=git(['ls-files','--stage','-z']).split('\0').filter(Boolean).map(line=>{const [head,name]=line.split('\t');return {mode:head.split(' ')[0],hash:head.split(' ')[1],path:name};});
if(entries.some(entry=>entry.mode==='160000'))throw new Error('Embedded Git repository was staged as a gitlink instead of source files');
if(command==='audit'&&!entries.length)throw new Error('No staged source snapshot');
const secrets=[];
try{for(const line of (await readFile(path.join(root,'.env.local'),'utf8')).split(/\r?\n/)){const match=line.match(/^(?:DEEPSEEK_API_KEY|.*TOKEN|.*SECRET|.*PASSWORD)=(.+)$/);if(match?.[1].trim().length>12)secrets.push(match[1].trim().replace(/^['"]|['"]$/g,''));}}catch(error){if(error.code!=='ENOENT')throw error;}
for(const name of ['friend-share-state.json','friend-entry-config.json','phone-test-owner.json']){
  try{const value=JSON.parse(await readFile(path.join(root,'runtime/private',name),'utf8'));for(const key of ['secret','invite','key','serviceToken','cookie'])if(typeof value[key]==='string'&&value[key].length>12)secrets.push(value[key]);}catch(error){if(error.code!=='ENOENT')throw error;}
}
const problems=[],manifest=[];
const secretPattern=/(?:sk-[a-zA-Z0-9]{20,}|gh[pousr]_[a-zA-Z0-9]{25,}|github_pat_[a-zA-Z0-9_]{30,})/;
const batch=spawnSync('git',['cat-file','--batch'],{cwd:root,input:entries.map(entry=>entry.hash).join('\n')+'\n',windowsHide:true,maxBuffer:30*1024*1024});
if(batch.status!==0)throw new Error('Could not read staged blobs');let position=0;
for(const entry of entries){
  if(entry.path.split('/').some(part=>['.git','node_modules','__pycache__'].includes(part))||/^(runtime\/(private|backups)|tmp|data\/(?!README\.md)|evals\/runs|docs\/verification)\//.test(entry.path)||/(^|\/)\.env(?:\.local)?$/.test(entry.path))problems.push({path:entry.path,reason:'excluded private/runtime path'});
  const end=batch.stdout.indexOf(10,position),header=batch.stdout.subarray(position,end).toString('ascii').match(/^([a-f0-9]+) blob (\d+)$/);
  if(!header||header[1]!==entry.hash)throw new Error('Unexpected Git blob batch response');
  const size=Number(header[2]),blob=batch.stdout.subarray(end+1,end+1+size),text=blob.toString('utf8');position=end+size+2;
  const check=value=>secretPattern.test(value)||secrets.some(secret=>value.includes(secret));
  if(check(text))problems.push({path:entry.path,reason:'credential-like value'});
  if(entry.path==='hosting/friend-entry/worker/assets.json')for(const asset of Object.values(JSON.parse(text)))if(check(Buffer.from(asset.data,'base64').toString('utf8')))problems.push({path:entry.path,reason:'credential in embedded frontend asset'});
  const local=await readFile(path.join(root,entry.path));if(!blob.equals(local))problems.push({path:entry.path,reason:'index bytes differ from working source'});
  if(blob.length>5*1024*1024)problems.push({path:entry.path,reason:'unexpectedly large source file'});
  manifest.push({path:entry.path,bytes:blob.length,sha256:createHash('sha256').update(blob).digest('hex')});
}
if(!entries.some(entry=>entry.path==='hosting/friend-entry/worker/index.js'))problems.push({path:'hosting/friend-entry/worker/index.js',reason:'fixed-entry source missing'});
const pkg=JSON.parse(await readFile(path.join(root,'package.json'),'utf8')),lock=JSON.parse(await readFile(path.join(root,'package-lock.json'),'utf8')),version=(await readFile(path.join(root,'VERSION'),'utf8')).trim();
if(pkg.version!==version||lock.version!==version||lock.packages[''].version!==version)problems.push({path:'VERSION',reason:'version mismatch'});
await writeFile(path.join(root,'tmp/github-snapshot-audit.json'),JSON.stringify({version,files:manifest.length,total_bytes:manifest.reduce((n,file)=>n+file.bytes,0),problems,manifest},null,2));
console.log(JSON.stringify({version,files:manifest.length,total_bytes:manifest.reduce((n,file)=>n+file.bytes,0),problems}));
if(problems.length)process.exitCode=1;
