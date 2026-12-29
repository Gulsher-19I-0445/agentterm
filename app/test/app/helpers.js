// Shared by every part. Each part runs in its own copy of the app.
const started = Date.now();
const check = (name, ok, detail = '') => console.log(`${ok ? 'PASS' : 'FAIL'} ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)${ok ? '' : ` ${JSON.stringify(detail)}`}`);
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function until(fn, ms = 10000) {
  const start = Date.now();
  while (Date.now() - start < ms) { const v = await fn(); if (v) return Date.now() - start || 1; await sleep(40); }
  return 0;
}
let clipboard = '';
Object.defineProperty(navigator, 'clipboard', { value: { writeText: async t => { clipboard = t; }, readText: async () => clipboard } });
const { state, startSession, activate, openOutput, ready } = window.__agentterm;

const open = (isolate, shellKind = 'powershell') => startSession({ agentId: 'shell', command: '', folder: REPO, isolate, shellKind });
const type = (s, text) => api.write(s.info.id, `${text}\r`);
const screen = s => { const b = s.term.buffer.active; let t = ''; for (let y = 0; y < b.length; y++) t += b.getLine(y).translateToString(true) + '\n'; return t; };
const row = s => document.querySelector(`#sessionList [data-id="${s.info.id}"]`).textContent.replace(/\s+/g, ' ');

const press = (init, target = document.activeElement) => target.dispatchEvent(new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ctrlKey: true, ...init }));
const inTerminal = () => document.activeElement === active()?.term.textarea;

// The prompt's path may wrap over several rows.
const prompt = async s => check('shell prompt appears', await until(() => /PS [^>]*>$/.test(screen(s).trimEnd())), screen(s));

async function runPart(part) {
  try { await ready; await part(); }
  catch (err) { check('script ran to the end', false, err.stack); }
  console.log('FINISHED');
}
