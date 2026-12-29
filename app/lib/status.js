// Works out what a session is doing from its terminal stream.
// Signals are recorded as facts, and `deriveStatus` is the only place that ranks them.

const { Terminal } = require('@xterm/headless');

const IDLE_MS = 1200;             // no output for this long means the program is quiet
const SCREEN_CHECK_MS = 300;      // how often a busy screen is checked for a prompt
const ECHO_MS = 150;              // output this soon after a key press is echo
const REPAINT_MS = 500;           // output this soon after a resize is a repaint
const RESUMED_MS = 3000;          // this much steady output means the agent moved on by itself
const STALE_PROGRESS_MS = 30000;  // a program that died never clears its progress
const PROMPT_LINES = 20;

// Focus changes, mouse reports and query replies come from the terminal, not the user.
const TERMINAL_REPORT = /^\x1b(\[[IO]|\[<[\d;]+[Mm]|\[M[\s\S]{3}|\[[?>]?[\d;]*[cRn]|\[\?[\d;]*\$y|\][\s\S]*|P[\s\S]*)$/;

// facts: { exitCode, hook, progress: null|'active'|'error', notified, prompt, busy }
function deriveStatus(facts) {
  if (facts.exitCode !== null) return facts.exitCode === 0 ? 'exited' : 'error';
  if (facts.hook) return facts.hook;
  if (facts.progress === 'error') return 'error';
  if (facts.prompt || facts.notified) return 'needs-you';
  if (facts.busy || facts.progress === 'active') return 'working';
  return 'idle';
}

class StatusTracker {
  #facts = { exitCode: null, hook: null, progress: null, notified: false, prompt: false, busy: false };
  #status = 'idle';
  #term;
  #isWaiting;
  #onChange;
  #onQuiet;
  #mutedUntil = 0;
  #parsingMuted = false;
  #busySince = 0;
  #notifiedAt = 0;
  #idleTimer = null;
  #screenTimer = null;
  #progressTimer = null;

  constructor({ cols, rows, isWaiting, onChange, onQuiet = () => {} }) {
    this.#isWaiting = isWaiting;
    this.#onChange = onChange;
    this.#onQuiet = onQuiet;
    this.#term = new Terminal({ cols, rows, scrollback: 0, allowProposedApi: true });
    this.#term.onBell(() => this.#notify());
    this.#term.parser.registerOscHandler(9, data => this.#osc9(data));
    this.#term.parser.registerOscHandler(99, data => {
      if (!/^[^;]*\bp=(\?|close|alive)/.test(data)) this.#notify();
      return true;
    });
    this.#term.parser.registerOscHandler(777, data => {
      if (data.startsWith('notify;')) this.#notify();
      return true;
    });
  }

  get status() { return this.#status; }

  output(data) {
    const now = Date.now();
    const muted = now < this.#mutedUntil;
    // Parsing happens later, so what it finds must be judged by when the output arrived.
    this.#term.write('', () => { this.#parsingMuted = muted; });
    this.#term.write(data);
    this.#screenTimer ??= setTimeout(() => this.#checkScreen(), SCREEN_CHECK_MS);
    if (muted) return;
    if (!this.#facts.busy) this.#busySince = now;
    if (this.#facts.notified && now - Math.max(this.#busySince, this.#notifiedAt) > RESUMED_MS) this.#facts.notified = false;
    clearTimeout(this.#idleTimer);
    this.#idleTimer = setTimeout(() => { this.#set({ busy: false }); this.#onQuiet(); }, IDLE_MS);
    this.#set({ busy: true });
  }

  // Shows what a program had on screen before we were connected to it, which is not activity.
  restore({ cols, rows, screen }) {
    this.#term.resize(cols, rows);
    this.#mute(REPAINT_MS);
    this.output(screen);
  }

  input(data) {
    if (TERMINAL_REPORT.test(data)) return;
    this.#mute(ECHO_MS);
    // An answer to a prompt, or an interruption, sends no event of its own.
    const unreported = this.#facts.hook === 'needs-you' || /^(\x1b|\x03)$/.test(data);
    this.#set({ notified: false, ...(unreported && { hook: null }) });
  }

  resize(cols, rows) {
    if (this.#facts.exitCode !== null) return;
    if (cols === this.#term.cols && rows === this.#term.rows) return;
    this.#mute(REPAINT_MS);
    this.#term.resize(cols, rows);
  }

  // Precise state reported by an agent hook. It outranks every heuristic until cleared with null.
  hook(status) { this.#set({ hook: status }); }

  exit(exitCode) {
    this.#set({ exitCode });
    this.dispose();
  }

  dispose() {
    for (const timer of [this.#idleTimer, this.#screenTimer, this.#progressTimer]) clearTimeout(timer);
    this.#term.dispose();
  }

  #mute(ms) { this.#mutedUntil = Math.max(this.#mutedUntil, Date.now() + ms); }

  #notify() {
    if (this.#parsingMuted) return; // shells ring the bell at a key they cannot use
    this.#notifiedAt = Date.now();
    this.#set({ notified: true });
  }

  #osc9(data) {
    const progress = /^4;(\d)/.exec(data);
    if (progress) this.#progress(progress[1]);
    else if (!/^\d+(;|$)/.test(data)) this.#notify(); // other numbered forms are ConEmu commands
    return true;
  }

  #progress(state) {
    clearTimeout(this.#progressTimer);
    if (state === '0') return this.#set({ progress: null });
    if (state === '4') return this.#set({ progress: null, notified: true }); // paused
    if (state === '2') return this.#set({ progress: 'error' });
    this.#progressTimer = setTimeout(() => this.#set({ progress: null }), STALE_PROGRESS_MS);
    this.#set({ progress: 'active' });
  }

  #checkScreen() {
    this.#screenTimer = null;
    const buffer = this.#term.buffer.active;
    const lines = [];
    for (let y = this.#term.rows - 1; y >= 0 && lines.length < PROMPT_LINES; y--) {
      const text = buffer.getLine(buffer.baseY + y)?.translateToString(true) || '';
      if (text.trim()) lines.unshift(text);
    }
    this.#set({ prompt: this.#isWaiting(lines) });
  }

  #set(facts) {
    Object.assign(this.#facts, facts);
    const status = deriveStatus(this.#facts);
    if (status === this.#status) return;
    this.#status = status;
    this.#onChange(status);
  }
}

module.exports = { StatusTracker, deriveStatus };
