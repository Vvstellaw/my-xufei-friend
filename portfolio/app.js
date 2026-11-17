(() => {
  'use strict';
  const data = JSON.parse(document.getElementById('portfolio-data').textContent);
  const frame = document.getElementById('prototype-frame');
  const reader = document.getElementById('reader-scroll');
  const ids = data.documents.map(doc => doc.id);
  const docs = new Map([...data.documents, ...data.sources].map(doc => [doc.id, doc]));
  const positions = new Map();
  let currentId;
  let toastTimer;
  const escape = text => String(text).replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
  function notify(message) {
    const notice = document.getElementById('notice');
    notice.textContent = message;
    notice.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => notice.classList.remove('show'), 2400);
  }
  function setSurface(surface) {
    document.body.dataset.surface = surface;
    document.querySelectorAll('[data-surface]').forEach(button => {
      const selected = button.dataset.surface === surface;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  }
  function showDocument() {
    const id = location.hash.slice(1) || 'overview';
    const doc = docs.get(id) || docs.get('overview');
    if (currentId) positions.set(currentId, reader.scrollTop);
    currentId = doc.id;
    const parent = doc.parent || doc.id;
    document.querySelectorAll('.document-nav a').forEach(link => {
      if (link.hash === `#${parent}`) link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    document.getElementById('document-content').innerHTML = doc.html;
    document.getElementById('document-kind').textContent = doc.kind;
    document.getElementById('document-breadcrumb').textContent = `作品 / ${doc.title}`;
    document.getElementById('reading-time').textContent = `约 ${Math.max(1, Math.ceil(doc.markdown.length / 500))} 分钟`;
    const evidence = document.getElementById('evidence');
    evidence.hidden = !doc.sources?.length;
    evidence.innerHTML = doc.sources?.length ? `<h2>原始依据 / SOURCE DOCUMENTS</h2><p>查看项目原始文档。历史记录保留当时状态，当前进度以最新架构与待办为准。</p>${doc.sources.map(sourceId => { const source = docs.get(sourceId); return `<a href="#${source.id}">${escape(source.title)}<span aria-hidden="true">↗</span></a>`; }).join('')}` : '';
    const index = ids.indexOf(doc.id);
    const pagination = document.getElementById('document-pagination');
    if (doc.parent) pagination.innerHTML = `<a href="#${doc.parent}">← 返回${escape(docs.get(doc.parent).title)}</a>`;
    else pagination.innerHTML = `${index > 0 ? `<a href="#${ids[index - 1]}">← ${escape(docs.get(ids[index - 1]).title)}</a>` : '<span></span>'}${index < ids.length - 1 ? `<a href="#${ids[index + 1]}">${escape(docs.get(ids[index + 1]).title)} →</a>` : '<a href="#overview">返回项目概览 ↑</a>'}`;
    reader.scrollTop = positions.get(doc.id) || 0;
    document.title = `${doc.title} · 我的一个许飞朋友`;
  }
  document.getElementById('focus-reading').addEventListener('click', event => {
    const active = document.body.classList.toggle('reading-mode');
    event.currentTarget.setAttribute('aria-pressed', String(active));
    event.currentTarget.innerHTML = active ? '返回双栏 <span aria-hidden="true">↙</span>' : '专注阅读 <span aria-hidden="true">↗</span>';
    if (active) setSurface('documents');
  });
  document.querySelectorAll('[data-surface]').forEach(button => button.addEventListener('click', () => setSurface(button.dataset.surface)));
  document.querySelectorAll('[data-page]').forEach(button => button.addEventListener('click', () => {
    frame.contentWindow.postMessage({ type:'portfolio:navigate', page:button.dataset.page }, '*');
  }));
  document.getElementById('prototype-states').addEventListener('click', () => frame.contentWindow.postMessage({ type:'portfolio:states' }, '*'));
  window.addEventListener('message', event => {
    if (event.source !== frame.contentWindow || event.data?.type !== 'portfolio:page' || !['chat','memory','settings'].includes(event.data.page)) return;
    document.querySelectorAll('[data-page]').forEach(button => {
      const selected = button.dataset.page === event.data.page;
      button.classList.toggle('selected', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
  });
  document.getElementById('download-document').addEventListener('click', () => {
    const doc = docs.get(currentId);
    const url = URL.createObjectURL(new Blob(['\uFEFF' + doc.markdown], { type:'text/markdown;charset=utf-8' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `许飞朋友_${doc.title}.md`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
    notify('已导出当前文档');
  });
  document.getElementById('print-document').addEventListener('click', () => window.print());
  window.addEventListener('hashchange', showDocument);
  // Keep the prototype mounted when documents change, preserving its draft and demo state.
  frame.srcdoc = data.prototype;
  setSurface(location.hash && location.hash !== '#overview' ? 'documents' : 'prototype');
  showDocument();
})();
