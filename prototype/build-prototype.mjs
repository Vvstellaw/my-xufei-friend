import {readFile,writeFile} from 'node:fs/promises';
const root=new URL('./',import.meta.url);
const [html,css,app,interactions]=await Promise.all(['index.html','style.css','app.js','interactions.js'].map(name=>readFile(new URL(name,root),'utf8')));
const output=html.replace('<link rel="stylesheet" href="./style.css">',`<style>${css}</style>`).replace('  <script src="./app.js" defer></script>\n  <script src="./interactions.js" defer></script>','').replace('</body>',`<script>${app}\n${interactions}</script>\n</body>`);
await writeFile(new URL('许飞朋友_可点击原型.html',root),output);
console.log('Created: prototype/许飞朋友_可点击原型.html');
