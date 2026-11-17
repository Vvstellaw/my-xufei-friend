import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.dirname(directory);
const read = name => readFile(path.join(root, name), 'utf8');
const definitions = [
  ['overview','项目概览','CASE OVERVIEW','01-项目概览.md',['source-prd','source-architecture','source-todo']],
  ['prd','产品需求','PRODUCT REQUIREMENTS','02-产品需求.md',['source-prd']],
  ['design','交互设计','INTERACTION DESIGN','03-交互设计.md',['source-design','source-prototype']],
  ['architecture','技术架构','SYSTEM ARCHITECTURE','04-技术架构.md',['source-architecture','source-engineering']],
  ['evaluation','数据与评测','DATA & EVALUATION','05-数据与评测.md',['source-data','source-pipeline','source-report','source-ab1','source-ab2','source-scores']],
  ['validation','迭代验收','DELIVERY & VALIDATION','06-迭代验收.md',['source-engineering','source-frontend','source-sharing','source-todo']],
];
// Deliberate allowlist: no runtime files, environment files, credentials or real chat database.
const sourceDefinitions = [
  ['source-prd','完整 PRD v0.1','docs/许飞朋友_PRD_v0.1.md','prd'],
  ['source-design','原型设计说明','docs/DESIGN.md','design'],
  ['source-prototype','原型说明与验证记录','prototype/README.md','design'],
  ['source-architecture','完整架构与实际进度','docs/ARCHITECTURE.md','architecture'],
  ['source-data','数据与评测方案','docs/DATA_AND_EVAL.md','evaluation'],
  ['source-pipeline','数据管线方案','docs/数据管线说明_MVP.md','evaluation'],
  ['source-report','第一轮资料处理完成报告','data/02_整理工作区/批次结果/round1-2026-11-14/完成报告.md','evaluation'],
  ['source-ab1','第一轮开发对照记录','evals/runs/friend-ab-20261115-001/README.md','evaluation'],
  ['source-ab2','第二轮开发复测与限制','evals/runs/friend-ab-20261115-002/README.md','evaluation'],
  ['source-scores','第一轮用户评分汇总','evals/runs/friend-ab-20261115-001/用户评分汇总.json','evaluation'],
  ['source-engineering','聊天与记忆工程验收','docs/verification/2026-11-16/工程闭环验收.md','validation'],
  ['source-frontend','React 三页接入验收','docs/verification/2026-11-16/手机三页接入验收.md','validation'],
  ['source-sharing','最新分享状态与待办','docs/verification/2026-11-17/固定朋友入口发布与待办.md','validation'],
  ['source-todo','完整实施清单','TODO.md','validation'],
];
const escape = value => String(value).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const sourceIds = new Map(sourceDefinitions.map(([id,,filename]) => [path.resolve(root, filename), id]));
const imageData = new Map();

function inline(value, filename) {
  const tokens = [];
  const token = html => `\u0000${tokens.push(html) - 1}\u0000`;
  let result = value.replace(/`([^`]+)`/g, (_, content) => token(`<code>${escape(content)}</code>`));
  result = result.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, target) => {
    const image = imageData.get(path.resolve(path.dirname(filename), target));
    return token(image ? `<img src="${image}" alt="${escape(alt)}" loading="lazy">` : `<span class="source-path">[图片：${escape(alt)}]</span>`);
  });
  result = result.replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, target) => {
    const id = sourceIds.get(path.resolve(path.dirname(filename), target.split('#')[0]));
    if (id) return token(`<a href="#${id}">${escape(label)}</a>`);
    if (/^https?:\/\//i.test(target)) return token(`<a href="${escape(target)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>`);
    return token(`<span title="原项目路径：${escape(target)}">${escape(label)}</span>`);
  });
  result = escape(result).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
  // Repeated expansion handles a code token within a link label without emitting raw Markdown.
  for (let i = 0; i < 3; i++) result = result.replace(/\u0000(\d+)\u0000/g, (_, index) => tokens[Number(index)]);
  return result;
}

function markdownToHtml(markdown, filename) {
  const lines = markdown.replace(/\r/g, '').split('\n');
  const output = [];
  let i = 0;
  const isTable = line => /^\s*\|/.test(line);
  const isList = line => /^\s*(?:[-*]|\d+[.)])\s+/.test(line);
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^```/.test(line)) {
      const block = []; i++;
      while (i < lines.length && !/^```/.test(lines[i])) block.push(lines[i++]);
      i++;
      output.push(`<pre><code>${escape(block.join('\n'))}</code></pre>`); continue;
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/);
    if (heading) { const level = heading[1].length; output.push(`<h${level}>${inline(heading[2], filename)}</h${level}>`); i++; continue; }
    if (isTable(line) && /^\s*\|[\s:|\-]+\|\s*$/.test(lines[i + 1] || '')) {
      const cells = row => row.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map(cell => cell.trim());
      const header = cells(line); i += 2;
      const rows = [];
      while (i < lines.length && isTable(lines[i])) rows.push(cells(lines[i++]));
      output.push(`<div class="table-wrap"><table><thead><tr>${header.map(cell => `<th scope="col">${inline(cell, filename)}</th>`).join('')}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(cell => `<td>${inline(cell, filename)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`); continue;
    }
    if (isList(line)) {
      const tag = /^\s*\d/.test(line) ? 'ol' : 'ul';
      const items = [];
      while (i < lines.length && isList(lines[i]) && (/^\s*\d/.test(lines[i]) ? 'ol' : 'ul') === tag) items.push(lines[i++].replace(/^\s*(?:[-*]|\d+[.)])\s+/, ''));
      output.push(`<${tag}>${items.map(item => `<li>${inline(item, filename)}</li>`).join('')}</${tag}>`); continue;
    }
    if (/^>\s?/.test(line)) {
      const quote = [];
      while (i < lines.length && /^>\s?/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
      output.push(`<blockquote>${inline(quote.join(' '), filename)}</blockquote>`); continue;
    }
    if (/^[-*_]{3,}\s*$/.test(line)) { output.push('<hr>'); i++; continue; }
    const paragraph = [line]; i++;
    while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|>)/.test(lines[i]) && !isTable(lines[i]) && !isList(lines[i])) paragraph.push(lines[i++]);
    output.push(`<p>${inline(paragraph.join('\n'), filename).replace(/\n/g, '<br>')}</p>`);
  }
  return output.join('\n');
}

const documents = await Promise.all(definitions.map(async ([id,title,kind,name,sources]) => {
  const filename = path.join(directory, 'content', name);
  return { id,title,kind,sources,filename,markdown:await readFile(filename, 'utf8') };
}));
const sources = await Promise.all(sourceDefinitions.map(async ([id,title,name,parent]) => {
  const filename = path.join(root, name);
  const original = await readFile(filename, 'utf8');
  const markdown = name.endsWith('.json') ? `# ${title}\n\n原始记录 / ${name}\n\n\x60\x60\x60json\n${original}\n\x60\x60\x60` : original;
  return { id,title,parent,filename,kind:'ORIGINAL PROJECT DOCUMENT',markdown };
}));
for (const doc of [...documents, ...sources]) {
  for (const match of doc.markdown.matchAll(/!\[[^\]]*\]\(([^)]+)\)/g)) {
    const filename = path.resolve(path.dirname(doc.filename), match[1]);
    if (!filename.startsWith(root + path.sep) || !/\.(png|jpg|jpeg|webp)$/i.test(filename)) continue;
    try {
      const image = await readFile(filename);
      if (image.length > 2_000_000) continue;
      const type = /\.png$/i.test(filename) ? 'png' : /\.webp$/i.test(filename) ? 'webp' : 'jpeg';
      imageData.set(filename, `data:image/${type};base64,${image.toString('base64')}`);
    } catch { /* Missing historical images are shown as a caption, never a broken network request. */ }
  }
  doc.html = markdownToHtml(doc.markdown, doc.filename);
  delete doc.filename;
}

const [prototypeHtml,prototypeCss,prototypeApp,prototypeInteractions,template,css,app] = await Promise.all([
  'prototype/index.html','prototype/style.css','prototype/app.js','prototype/interactions.js',
  'portfolio/template.html','portfolio/style.css','portfolio/app.js',
].map(read));
const embeddedCss = `html,body{height:100%;overflow:hidden}.workbench{display:block!important;padding:0!important;min-height:0!important}.review-panel,.notes-panel,.stage-label,.stage-caption,.status-bar,.home-indicator,.mobile-review{display:none!important}.phone-stage,.phone{width:100%!important;height:100dvh!important;min-height:0!important;max-height:none!important}.phone{border:0!important;border-radius:0!important;box-shadow:none!important}.phone .app{height:100%}.app-header{padding-top:17px!important}.modal-overlay,.recording-overlay{position:fixed!important}`;
const bridge = `
const baseRender=render;
render=function(options={}){baseRender(options);parent.postMessage({type:'portfolio:page',page},'*');};
window.addEventListener('message',event=>{if(event.source!==parent)return;if(event.data?.type==='portfolio:navigate'&&['chat','memory','settings'].includes(event.data.page))navigate(event.data.page);if(event.data?.type==='portfolio:states')document.getElementById('mobile-review').click();});
window.addEventListener('load',()=>requestAnimationFrame(()=>render({forceBottom:true})),{once:true});
parent.postMessage({type:'portfolio:page',page},'*');`;
const prototype = prototypeHtml
  .replace('<link rel="stylesheet" href="./style.css">', `<style>${prototypeCss}\n${embeddedCss}</style>`)
  .replace(/\s*<script src="\.\/(app|interactions)\.js" defer><\/script>/g, '')
  .replace('</body>', `<script>${prototypeApp.replace('xufei-friend-prototype-v1','xufei-friend-portfolio-demo-v1')}\n${prototypeInteractions}\n${bridge}</script></body>`);
const nav = documents.map((doc,index) => `<a href="#${doc.id}"${index === 0 ? ' aria-current="page"' : ''}><span>${String(index + 1).padStart(2,'0')}</span>${escape(doc.title)}</a>`).join('\n');
const payload = JSON.stringify({documents,sources,prototype}).replace(/</g, '\\u003c');
const output = template.replace('/* PORTFOLIO_CSS */', () => css).replace('<!-- DOCUMENT_NAV -->', () => nav).replace('/* PORTFOLIO_DATA */', () => payload).replace('/* PORTFOLIO_APP */', () => app);
await writeFile(path.join(directory, 'index.html'), output);
// A clearly named single-file handoff at the project root is convenient for direct opening and sharing.
await writeFile(path.join(root, '许飞朋友_产品作品集.html'), output);
console.log(`Built portfolio: ${documents.length} key documents, ${sources.length} original sources, ${imageData.size} embedded images.`);
console.log('Open: 许飞朋友_产品作品集.html');
