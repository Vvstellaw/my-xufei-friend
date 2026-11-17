import {mkdir,readFile,writeFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const directory=path.join(root,'runtime/private'),ownerPath=path.join(directory,'phone-test-owner.json');
await mkdir(directory,{recursive:true});let cookie='';
try{const owner=JSON.parse(await readFile(ownerPath,'utf8'));if(/^friend_local=[a-f0-9]{64}$/.test(owner.cookie))cookie=owner.cookie;}catch(error){if(error.code!=='ENOENT')throw error;}
const base='http://127.0.0.1:4174';
const boot=await fetch(base+'/api/bootstrap',{headers:cookie?{Cookie:cookie}:{}});
if(!boot.ok)throw new Error('请先启动本机聊天服务');
cookie=boot.headers.get('set-cookie')?.split(';')[0]||cookie;
if(!cookie)throw new Error('未能建立稳定的手机内测身份');
await writeFile(ownerPath,JSON.stringify({cookie,scope:'local phone testing owner; keep private'},null,2));
const response=await fetch(base+'/api/phone-link',{method:'POST',headers:{Cookie:cookie,'Content-Type':'application/json'},body:'{}'});
const result=await response.json();if(!response.ok)throw new Error(result.error||'无法生成手机链接');
await writeFile(path.join(directory,'phone-test-link.json'),JSON.stringify(result,null,2));
console.log(JSON.stringify(result));
