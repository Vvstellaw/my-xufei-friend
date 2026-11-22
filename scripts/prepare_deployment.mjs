import {readFile,writeFile,mkdir,cp,readdir,stat} from 'node:fs/promises';
import {execFileSync} from 'node:child_process';
import {createHash} from 'node:crypto';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {loadCorpus} from '../mvp/retrieval.mjs';
import {loadFriendProfile} from '../mvp/friend-profile.mjs';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url))),version=(await readFile(path.join(root,'VERSION'),'utf8')).trim();
const output=path.join(root,'runtime/private/deployment','release-'+version+'-'+Date.now());await mkdir(output,{recursive:true});
const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8',windowsHide:true}).split('\0').filter(Boolean);
const allowed=file=>/^(mvp|scripts|frontend|deployment)\//.test(file)||['package.json','package-lock.json','.dockerignore','VERSION'].includes(file);
for(const file of new Set(files.filter(allowed))){if(file.includes('/private/')||file.includes('/node_modules/')||file.includes('/dist/')||/\/\.env(?!\.example$)/.test(file))continue;const destination=path.join(output,file);await mkdir(path.dirname(destination),{recursive:true});await cp(path.join(root,file),destination);}
await cp(path.join(root,'deployment/.env.example'),path.join(output,'deployment/.env.example'));
const corpus=await loadCorpus(root),profile=await loadFriendProfile(root);
const dataFiles=new Set(profile.manifest.files.filter(f=>f.path.startsWith('data/')).map(f=>f.path));
for(const file of ['metadata.json','paragraphs.jsonl','阅读.html'])dataFiles.add(path.relative(root,path.join(path.dirname(corpus.metadataPath),file)).replaceAll('\\','/'));
dataFiles.add(corpus.metadata.raw_path);
const index='data/03_RAG可用资料/索引/round1-2026-11-14/';for(const file of ['embeddings.npy','chunk_ids.json'])dataFiles.add(index+file);
for(const relative of dataFiles){const safe=path.resolve(root,relative);if(!safe.startsWith(root+path.sep)||!relative.startsWith('data/'))throw new Error('Invalid material path');const destination=path.join(output,'deployment/private',relative);await mkdir(path.dirname(destination),{recursive:true});await cp(safe,destination);}
const models=path.join(root,'tmp/pipeline-runtime/models');await cp(models,path.join(output,'deployment/private/models'),{recursive:true});
await mkdir(path.join(output,'deployment/private/runtime/private'),{recursive:true});
await mkdir(path.join(output,'deployment/private/runtime/backups'),{recursive:true});
const manifest=[];
const secrets=[];
try{const env=await readFile(path.join(root,'.env.local'),'utf8');for(const line of env.split(/\r?\n/)){const match=line.match(/^(?:DEEPSEEK_API_KEY|.*TOKEN|.*SECRET|.*PASSWORD)=(.+)$/);if(match?.[1].trim().length>12)secrets.push(Buffer.from(match[1].trim().replace(/^['"]|['"]$/g,'')));}}catch(error){if(error.code!=='ENOENT')throw error;}
async function walk(directory){for(const entry of await readdir(directory,{withFileTypes:true})){const file=path.join(directory,entry.name);if(entry.isSymbolicLink())throw new Error('Symlink not packaged');if(entry.isDirectory())await walk(file);else{const bytes=await readFile(file);if(secrets.some(secret=>bytes.includes(secret)))throw new Error('Private credential found in package; no archive created');manifest.push({path:path.relative(output,file).replaceAll('\\','/'),bytes:bytes.length,sha256:createHash('sha256').update(bytes).digest('hex')});}}}
await walk(output);
const report={version,created_at:new Date().toISOString(),source_commit:execFileSync('git',['rev-parse','HEAD'],{cwd:root,encoding:'utf8',windowsHide:true}).trim(),working_changes_included:true,contains:['source','frozen runtime materials','offline embedding model'],excluded:['API keys','cookies','invites','accounts','chat database','chat exports','user feedback originals','Windows Python packages'],container_verified:false,files:manifest};
await writeFile(path.join(output,'deployment-manifest.json'),JSON.stringify(report,null,2));
await writeFile(path.join(output,'开始部署.txt'),'本包未包含密钥、账号与旧聊天库。先阅读 deployment/README.md；配置.env；首次服务器构建与验收尚待有服务器后执行。人物资料只用于已授权内测，不能因打包而视为已获得公开发布许可。\n');
const archive=output+'.tar.gz';execFileSync('tar',['-czf',archive,'-C',path.dirname(output),path.basename(output)],{windowsHide:true,timeout:120000});
console.log(JSON.stringify({directory:output,archive,bytes:(await stat(archive)).size,files:manifest.length,contains_user_database:false,contains_api_key:false,container_verified:false}));
