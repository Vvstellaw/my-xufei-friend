import http from 'node:http';
import { readFile } from 'node:fs/promises';

const port = Number(process.env.PORTFOLIO_PORT || 4188);
const file = new URL('./index.html', import.meta.url);
const server = http.createServer(async (request, response) => {
  const url = new URL(request.url, 'http://127.0.0.1');
  if (url.pathname === '/favicon.ico') { response.writeHead(204).end(); return; }
  if (!['GET','HEAD'].includes(request.method) || !['/','/index.html'].includes(url.pathname)) {
    response.writeHead(404, { 'Content-Type':'text/plain;charset=utf-8' }).end('Not found'); return;
  }
  try {
    const body = await readFile(file);
    response.writeHead(200, { 'Content-Type':'text/html;charset=utf-8', 'Cache-Control':'no-store' });
    response.end(request.method === 'HEAD' ? undefined : body);
  } catch {
    response.writeHead(503, { 'Content-Type':'text/plain;charset=utf-8' }).end('Run node portfolio/build.mjs first.');
  }
});
server.listen(port, '127.0.0.1', () => console.log(`Portfolio ready: http://127.0.0.1:${port}`));
