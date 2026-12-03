// Read-only audit of reachable history, including base64-embedded frontend assets.
import {spawnSync,execFileSync} from 'node:child_process';
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const git=args=>execFileSync('git',args,{cwd:root,encoding:'utf8',windowsHide:true,maxBuffer:32*1024*1024});
const objects=git(['-c','core.quotepath=false','rev-list','--objects','--all']).trim().split(/\r?\n/).map(line=>({hash:line.slice(0,40),path:line.slice(41)}));
const secrets=[];
try{for(const line of(await readFile(path.join(root,'.env.local'),'utf8')).split(/\r?\n/)){const match=line.match(/^(?:DEEPSEEK_API_KEY|.*TOKEN|.*SECRET|.*PASSWORD)=(.+)$/);if(match?.[1].trim().length>12)secrets.push(match[1].trim().replace(/^['"]|['"]$/g,''));}}catch(error){if(error.code!=='ENOENT')throw error;}
for(const name of ['friend-share-state.json','friend-entry-config.json','phone-test-owner.json'])try{const o=JSON.parse(await readFile(path.join(root,'runtime/private',name),'utf8'));for(const k of ['secret','invite','key','serviceToken','cookie'])if(typeof o[k]==='string'&&o[k].length>12)secrets.push(o[k]);}catch(error){if(error.code!=='ENOENT')throw error;}
const result=spawnSync('git',['cat-file','--batch'],{cwd:root,input:objects.map(o=>o.hash).join('\n')+'\n',windowsHide:true,maxBuffer:96*1024*1024});if(result.status!==0)throw new Error('Cannot read history objects');
let offset=0,blobs=0;const problems=[];
const unsafe=/sk-[a-zA-Z0-9]{20,}|gh[pousr]_[a-zA-Z0-9]{25,}|github_pat_[a-zA-Z0-9_]{30,}/;
const check=text=>unsafe.test(text)||secrets.some(secret=>text.includes(secret));
for(const object of objects){
  const end=result.stdout.indexOf(10,offset),header=result.stdout.subarray(offset,end).toString('ascii').match(/^([a-f0-9]+) (\w+) (\d+)$/);if(!header)throw new Error('Unexpected object');
  const size=Number(header[3]),blob=result.stdout.subarray(end+1,end+1+size);offset=end+size+2;if(header[2]!=='blob')continue;blobs++;
  const p=object.path;
  if(/^(?:runtime\/(?:private|backups)|deployment\/private|tmp|evals\/runs|docs\/verification)\//.test(p)||/^data\/(?!README\.md$)/.test(p)||/(^|\/)\.env(?:\.local)?$/.test(p))problems.push({object:object.hash,path:p,reason:'private path in history'});
  const text=blob.toString('utf8');if(check(text))problems.push({object:object.hash,path:p,reason:'credential-like value'});
  if(p.endsWith('worker/assets.json'))for(const item of Object.values(JSON.parse(text)))if(check(Buffer.from(item.data,'base64').toString('utf8')))problems.push({object:object.hash,path:p,reason:'credential in embedded asset'});
}
const report={head:git(['rev-parse','HEAD']).trim(),commits:Number(git(['rev-list','--count','--all']).trim()),objects:objects.length,blobs,problems,scope:'all reachable local branches/tags; raw blobs and decoded embedded frontend; known private credentials and forbidden paths',limit:'pattern and known-value checks do not replace manual content review'};
await mkdir(path.join(root,'tmp'),{recursive:true});await writeFile(path.join(root,'tmp/open-source-history-audit.json'),JSON.stringify(report,null,2));console.log(JSON.stringify(report));if(problems.length)process.exitCode=1;
