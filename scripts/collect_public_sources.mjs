/** Small, explicit URL collection. Saves raw HTTP responses; performs no text processing. */
import {readFile,writeFile,mkdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';

const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const batchName=process.argv[2];
if(!/^batch-\d{4}-\d{2}-\d{2}-\d{3}$/.test(batchName))throw new Error('Invalid batch name');
const batchDir=path.join(root,'data/04_管理记录/采集记录',batchName);
const rawRoot=path.resolve(root,'data/01_原始材料');
const inventory=JSON.parse(await readFile(path.join(root,'data/04_管理记录/原始材料目录.json'),'utf8'));
const input=JSON.parse(await readFile(path.join(batchDir,'candidates.json'),'utf8'));
if(input.scope!=='collection_only'||input.cleaning_allowed!==false)throw new Error('Only collection-only batches are supported');
let previous;
try{previous=JSON.parse(await readFile(path.join(batchDir,'collection.json'),'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
const startedAt=previous?.started_at_utc||new Date().toISOString(),records=previous?.records||[];
const limit=6*1024*1024;
const selection=process.argv.slice(3).find(value=>/^COL-\d{3}$/.test(value));
const checkOnly=process.argv.includes('--check-config');
if(process.argv.slice(3).some(value=>value!==selection&&value!=='--check-config'))throw new Error('Unsupported argument');
const candidates=selection?input.candidates.filter(candidate=>candidate.id===selection):input.candidates;
if(!candidates.length)throw new Error('Candidate not found');
const storage=new Map();
for(const candidate of candidates){
  if(!/^COL-\d{3}$/.test(candidate.id))throw new Error('Invalid candidate ID');
  const relativeDirectory=candidate.storage_directory||inventory.materials.find(item=>item.id===candidate.id)?.storage_directory;
  if(typeof relativeDirectory!=='string'||path.isAbsolute(relativeDirectory))throw new Error('Specify a project-relative storage_directory for '+candidate.id);
  const target=path.resolve(root,relativeDirectory),relative=path.relative(rawRoot,target);
  if(!relative||relative.startsWith('..')||path.isAbsolute(relative))throw new Error('Capture target must remain under data/01_原始材料');
  const url=new URL(candidate.capture_url);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Only public HTTP(S) URLs are allowed');
  storage.set(candidate.id,target);
}
if(checkOnly){
  console.log(JSON.stringify({batch:batchName,network_requests:0,writes:0,targets:candidates.map(candidate=>({id:candidate.id,directory:path.relative(root,storage.get(candidate.id)).split(path.sep).join('/')}))}));
  process.exit(0);
}
for(const candidate of candidates){
  if(!/^COL-\d{3}$/.test(candidate.id))throw new Error('Invalid candidate ID');
  const url=new URL(candidate.capture_url);
  if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error('Only public HTTP(S) URLs are allowed');
  const attemptNumber=records.filter(record=>record.id===candidate.id).length+1;
  const materialDir=storage.get(candidate.id);
  const dir=path.join(materialDir,'采集记录',`attempt-${String(attemptNumber).padStart(3,'0')}`);await mkdir(dir,{recursive:true});
  const attemptPath=path.relative(root,dir).split(path.sep).join('/');
  const captureTime=new Date().toISOString();
  const record={...candidate,path_base:'project_root',storage_directory:path.relative(root,materialDir).split(path.sep).join('/'),attempt_number:attemptNumber,attempt_path:attemptPath,collected_at_utc:captureTime,quality_status:'awaiting_user_review',content_review_status:'not_reviewed',cleaning_performed:false,extraction_performed:false,like_count:null,comment_count:null,share_count:null,metrics_note:'计数不从网页自动推断；能看到明确标注时另留观察记录。'};
  await writeFile(path.join(dir,'request.json'),JSON.stringify({url:candidate.capture_url,method:'GET',headers:{'User-Agent':'XufeiSourceReviewCollector/0.1','Accept':'text/html,application/json;q=0.9,*/*;q=0.5'},credentials:'none',capture_scope:'raw_response_only'},null,2),{flag:'wx'});
  try{
    const response=await fetch(url,{headers:{'User-Agent':'XufeiSourceReviewCollector/0.1','Accept':'text/html,application/json;q=0.9,*/*;q=0.5'},signal:AbortSignal.timeout(20000),redirect:'follow'});
    const chunks=[];let length=0,truncated=false;
    for await(const chunk of response.body){
      if(length+chunk.length>limit){chunks.push(chunk.subarray(0,limit-length));length=limit;truncated=true;break;}
      chunks.push(chunk);length+=chunk.length;
    }
    const bytes=Buffer.concat(chunks),contentType=response.headers.get('content-type')||'';
    const extension=contentType.includes('json')?'json':contentType.includes('html')?'html':'bin';
    const filename=attemptNumber===1?`response.${extension}`:`response_attempt-${String(attemptNumber).padStart(3,'0')}.${extension}`;
    const bodyFile=path.join(materialDir,filename);await writeFile(bodyFile,bytes,{flag:'wx'});
    const safeHeaders={};for(const key of ['content-type','content-length','last-modified','etag','location'])if(response.headers.has(key))safeHeaders[key]=response.headers.get(key);
    Object.assign(record,{http_status:response.status,final_url:response.url,response_headers:safeHeaders,body_path:path.relative(root,bodyFile).split(path.sep).join('/'),body_bytes:bytes.length,body_sha256:createHash('sha256').update(bytes).digest('hex'),body_truncated:truncated,capture_status:response.ok?'http_response_saved_unreviewed':'http_error_response_saved'});
  }catch(error){Object.assign(record,{capture_status:'request_failed',error:{name:error.name,code:error.cause?.code||null},http_status:null,body_path:null});}
  await writeFile(path.join(dir,'capture.json'),JSON.stringify(record,null,2));
  records.push(record);
  await writeFile(path.join(batchDir,'collection.json'),JSON.stringify({batch_id:input.batch_id,scope:'collection_only',started_at_utc:startedAt,updated_at_utc:new Date().toISOString(),cleaning_performed:false,formal_registry_modified:false,records},null,2));
  console.log(JSON.stringify({id:record.id,status:record.capture_status,http_status:record.http_status,bytes:record.body_bytes||0}));
}
console.log(`Saved ${records.length} collection attempts for ${new Set(records.map(record=>record.id)).size} sources. No transcription, cleaning, chunking or corpus import performed.`);
