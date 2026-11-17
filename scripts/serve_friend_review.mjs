import http from 'node:http';
import {readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import path from 'node:path';
const root=path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const run=process.argv[2]||'friend-ab-20261115-001';
const port=Number(process.argv[3]||4180);
if(!['friend-ab-20261115-001','friend-ab-20261115-002'].includes(run)||![4180,4181].includes(port))throw new Error('Invalid review target');
const page=path.join(root,'evals/runs',run,'评分页面.html');
const server=http.createServer(async(req,res)=>{
  if(!new Set([`127.0.0.1:${port}`,`localhost:${port}`]).has(req.headers.host)){res.writeHead(403);return res.end();}
  const url=new URL(req.url,`http://127.0.0.1:${port}`);
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405);return res.end();}
  if(url.pathname==='/favicon.ico'){res.writeHead(204);return res.end();}
  if(url.pathname!=='/'){res.writeHead(404);return res.end();}
  try{const content=await readFile(page);res.writeHead(200,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'none'; img-src data:; base-uri 'none'; frame-ancestors 'none'"});res.end(req.method==='HEAD'?undefined:content);}catch{res.writeHead(503);res.end('Review page not ready');}
});
server.listen(port,'127.0.0.1',()=>console.log(`Review ready: http://127.0.0.1:${port}/`));
server.on('error',e=>{console.error(e.code||'Review server error');process.exitCode=1;});
