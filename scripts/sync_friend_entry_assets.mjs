import {readFile,readdir,writeFile} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const assets={};
const add=async(route,file,type)=>{assets[route]={type,data:(await readFile(file)).toString('base64')};};
await add('/',path.join(root,'frontend/dist/index.html'),'text/html; charset=utf-8');
await add('/privacy',path.join(root,'frontend/dist/privacy.html'),'text/html; charset=utf-8');
for(const file of (await readdir(path.join(root,'frontend/dist/assets'))).sort()){
  if(!/^[a-zA-Z0-9_-]+\.(js|css)$/.test(file))continue;
  await add('/assets/'+file,path.join(root,'frontend/dist/assets',file),file.endsWith('.js')?'text/javascript; charset=utf-8':'text/css; charset=utf-8');
}
const html=Buffer.from(assets['/'].data,'base64').toString('utf8');
for(const match of html.matchAll(/(?:src|href)="(\/assets\/[^"]+)"/g))if(!assets[match[1]])throw new Error('Missing entry asset: '+match[1]);
await writeFile(path.join(root,'hosting/friend-entry/worker/assets.json'),JSON.stringify(assets)+'\n');
console.log('Synced public frontend assets: '+Object.keys(assets).join(', '));
