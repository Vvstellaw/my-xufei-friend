import {readFile,writeFile,mkdir,copyFile} from 'node:fs/promises';
const root=new URL('../',import.meta.url);
const source=await readFile(new URL('worker/index.js',root),'utf8'),assets=await readFile(new URL('worker/assets.json',root),'utf8');
JSON.parse(assets);if(!source.includes('/* ASSETS */ {}'))throw new Error('Asset marker missing');
await mkdir(new URL('dist/server/',root),{recursive:true});await mkdir(new URL('dist/.openai/',root),{recursive:true});
await writeFile(new URL('dist/server/index.js',root),source.replace('/* ASSETS */ {}',assets.trim()));
await copyFile(new URL('.openai/hosting.json',root),new URL('dist/.openai/hosting.json',root));
console.log('Built fixed HTTPS entry Worker with embedded public frontend assets.');
