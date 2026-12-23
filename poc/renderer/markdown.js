'use strict';
/* Turns untrusted markdown into safe, highlighted HTML with a heading outline. */

const PURIFY = {
  USE_PROFILES: { html: true },
  ALLOW_DATA_ATTR: false,       // the app's click handling is driven by data attributes
  SANITIZE_NAMED_PROPS: true,   // prefixes ids and names with "user-content-", as GitHub does
  FORBID_TAGS: ['style', 'form', 'picture', 'source', 'video', 'audio', 'track'],
  FORBID_ATTR: ['style', 'srcset', 'background', 'poster'],
};
const ID_PREFIX = 'user-content-';
const MERMAID_SRC = '../node_modules/mermaid/dist/mermaid.min.js';

const markdownPreview = (() => {
  let mermaidReady = null;
  let diagramCount = 0;

  function loadMermaid() {
    mermaidReady ??= new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = MERMAID_SRC;
      script.onload = () => {
        window.mermaid.initialize({ startOnLoad: false, theme: 'dark', securityLevel: 'strict' });
        resolve(window.mermaid);
      };
      script.onerror = () => { mermaidReady = null; reject(new Error('Mermaid could not be loaded')); };
      document.head.append(script);
    });
    return mermaidReady;
  }

  // Returns a loadable URL, or null for anything that would leave this machine. A network share counts:
  // Windows sends the user's credentials to any share it is asked to open.
  function localImage(src, fileUrl) {
    if (/^data:image\//i.test(src)) return src;
    const base = new URL(fileUrl);
    let url, pathname;
    try { url = new URL(src, base); pathname = decodeURIComponent(url.pathname); } catch { return null; }
    return url.protocol === 'file:' && url.host === base.host && !/^[\\/]{2}/.test(pathname) ? url.href : null;
  }

  function resolveImages(doc, fileUrl) {
    for (const el of doc.querySelectorAll('img, [src]')) {
      const src = el.getAttribute('src'); // null when DOMPurify rejected the URL
      const local = src && el.tagName === 'IMG' ? localImage(src, fileUrl) : null;
      if (local) { el.setAttribute('src', local); continue; }
      const stand = doc.createElement(src ? 'a' : 'span');
      if (src) stand.setAttribute('href', src);
      stand.textContent = `[image: ${el.getAttribute('alt') || src || 'blocked'}]`;
      el.replaceWith(stand);
    }
  }

  function addHeadingIds(doc) {
    const used = new Map();
    return [...doc.querySelectorAll('h1,h2,h3,h4,h5,h6')].map(h => {
      const text = h.textContent.trim();
      const slug = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, '').replace(/\s/g, '-');
      const n = used.get(slug) || 0;
      used.set(slug, n + 1);
      h.id = ID_PREFIX + slug + (n ? `-${n}` : '');
      return { id: h.id, level: Number(h.tagName[1]), text };
    });
  }

  function markTaskLists(doc) {
    for (const box of doc.querySelectorAll('li input[type=checkbox]')) box.closest('li').classList.add('task-item');
  }

  async function drawDiagram(doc, pre, source) {
    try {
      const mermaid = await loadMermaid();
      const { svg } = await mermaid.render(`diagram-${++diagramCount}`, source);
      // Shown as an image: an SVG in an <img> cannot run scripts or load anything.
      const img = doc.createElement('img');
      img.className = 'mermaid-diagram';
      img.alt = 'Mermaid diagram';
      const box = /viewBox="[-\d.]+ [-\d.]+ ([\d.]+) ([\d.]+)"/.exec(svg);
      if (box) { img.width = Math.ceil(box[1]); img.height = Math.ceil(box[2]); }
      img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      pre.replaceWith(img);
    } catch (err) {
      const note = doc.createElement('div');
      note.className = 'diagram-error';
      note.textContent = `Mermaid: ${err.message}`;
      pre.before(note);
    }
  }

  async function highlight(code, name, monaco) {
    const language = monaco.languages.getLanguages()
      .find(l => l.id === name || (l.aliases || []).some(a => a.toLowerCase() === name) || (l.extensions || []).includes(`.${name}`));
    if (!language) return;
    code.innerHTML = window.DOMPurify.sanitize(await monaco.editor.colorize(code.textContent.trimEnd(), language.id, {})).replace(/<br\/?>$/, '');
  }

  async function render(text, { fileUrl, monaco }) {
    // Parsed into an inert document first, so nothing loads until every URL has been checked.
    const clean = window.DOMPurify.sanitize(window.marked.parse(text.replace(/^\uFEFF/, '')), PURIFY);
    const doc = new DOMParser().parseFromString(clean, 'text/html');
    resolveImages(doc, fileUrl);
    markTaskLists(doc);
    const headings = addHeadingIds(doc);
    await Promise.all([...doc.querySelectorAll('pre > code[class*="language-"]')].map(code => {
      const name = /language-(\S+)/.exec(code.className)[1].toLowerCase();
      return name === 'mermaid' ? drawDiagram(doc, code.parentElement, code.textContent) : highlight(code, name, monaco);
    }));
    return { html: doc.body.innerHTML, headings };
  }

  return { render, ID_PREFIX };
})();
