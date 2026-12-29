// PTY host: a separate process that owns every PTY and serves the UI over a local socket.
// It knows nothing about agents, git or windows. When the last client goes away, also by crashing, its PTYs end,
// unless a client asked to keep them.

const crypto = require('crypto');
const net = require('net');
const pty = require('@lydell/node-pty');
const { Terminal } = require('@xterm/headless');
const { SerializeAddon } = require('@xterm/addon-serialize');
const { endLeftovers } = require('./leftovers');
const { encode, onMessages } = require('./protocol');

const { AGENTTERM_HOST_PIPE: pipe, AGENTTERM_HOST_TOKEN: token } = process.env;
const SCROLLBACK = 10000; // lines, as many as the UI keeps
const IDLE_EXIT_MS = 10000; // with no client and no PTY left there is nothing to host
const SWEEP_DELAY_MS = 1000; // what ends by itself has ended by then

const ptys = new Map(); // id -> { proc, screen, info, held }
const clients = new Set();
let keepsRunning = false; // what the last client asked for
let idleTimer = null;
const ended = new Set(); // ids of PTYs that may have left something running
let isSweeping = false;

function broadcast(message) {
  const line = encode(message);
  for (const socket of clients) socket.write(line);
}

function exitWhenUnused() {
  clearTimeout(idleTimer);
  if (!clients.size && !ptys.size && !isSweeping) idleTimer = setTimeout(() => process.exit(0), IDLE_EXIT_MS);
}

// Until nothing is found, because what is ended may have started something meanwhile.
async function sweep() {
  if (isSweeping) return;
  isSweeping = true;
  while (ended.size) {
    await new Promise(resolve => setTimeout(resolve, SWEEP_DELAY_MS));
    const ids = [...ended];
    try { if (!(await endLeftovers(process.pid, ids)).length) for (const id of ids) ended.delete(id); }
    catch (err) {
      console.error('leftovers were not ended:', err.message);
      ended.clear();
    }
  }
  isSweeping = false;
  exitWhenUnused();
}

// What a PTY has shown so far, for a UI that connects later. Replaying the raw output instead would repeat the
// program's questions to the terminal, and the answers would reach it as typing.
class Screen {
  #term;
  #serializer = new SerializeAddon();
  #modes = new Map([[25, true], [1006, false], [1016, false]]); // cursor and mouse modes the serializer leaves out

  constructor({ cols, rows }) {
    this.#term = new Terminal({ cols, rows, scrollback: SCROLLBACK, allowProposedApi: true });
    this.#term.loadAddon(this.#serializer);
    for (const [final, isOn] of [['h', true], ['l', false]]) {
      this.#term.parser.registerCsiHandler({ prefix: '?', final }, params => {
        for (const mode of params) if (this.#modes.has(mode)) this.#modes.set(mode, isOn);
        return false;
      });
    }
  }

  write(data) { this.#term.write(data); }

  // The terminal parses later, so this waits its turn behind the output that came before it.
  resize(cols, rows) { this.#term.write('', () => this.#term.resize(cols, rows)); }

  read(done) {
    this.#term.write('', () => {
      const modes = [...this.#modes].map(([mode, isOn]) => `\x1b[?${mode}${isOn ? 'h' : 'l'}`).join('');
      done({ cols: this.#term.cols, rows: this.#term.rows, screen: this.#serializer.serialize() + modes });
    });
  }
}

function spawn({ id, file, args, cwd, env, cols, rows, info }) {
  const proc = pty.spawn(file, args, { name: 'xterm-256color', cwd, env: { ...env, AGENTTERM_SESSION: id }, cols, rows });
  const entry = { proc, screen: new Screen({ cols, rows }), info, held: null };
  ptys.set(id, entry);
  const send = message => { if (entry.held) entry.held.push(message); else broadcast(message); };
  let announced = false;
  proc.onData(data => {
    // Windows has no process id to give until the console has connected.
    if (!announced) send({ type: 'started', id, pid: proc.pid });
    announced = true;
    entry.screen.write(data);
    send({ type: 'data', id, data });
  });
  proc.onExit(({ exitCode }) => {
    ptys.delete(id);
    send({ type: 'exit', id, exitCode });
    ended.add(id);
    sweep();
  });
}

const handlers = {
  spawn(message, reply) {
    try {
      spawn(message);
      reply({ type: 'spawned', id: message.id });
    } catch (err) {
      reply({ type: 'spawned', id: message.id, error: err.message });
    }
  },
  // Replies with the screen. What the PTY does meanwhile is held back, so that it follows the screen it is not on.
  attach({ id }, reply) {
    const entry = ptys.get(id);
    if (!entry) return reply({ type: 'attached', id, screen: '' });
    entry.held ??= [];
    entry.screen.read(found => {
      reply({ type: 'attached', id, ...found });
      const held = entry.held;
      entry.held = null;
      for (const message of held) broadcast(message);
    });
  },
  write({ id, data }) { ptys.get(id)?.proc.write(data); },
  resize({ id, cols, rows }) {
    ptys.get(id)?.proc.resize(cols, rows);
    ptys.get(id)?.screen.resize(cols, rows);
  },
  keepRunning({ value }) { keepsRunning = value === true; },
  kill({ id }) { ptys.get(id)?.proc.kill(); },
};

function sameToken(given) {
  const a = Buffer.from(String(given));
  const b = Buffer.from(token);
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

const server = net.createServer(socket => {
  let trusted = false;
  const reply = message => socket.write(encode(message));
  onMessages(socket, message => {
    if (trusted) return handlers[message.type]?.(message, reply);
    if (message.type !== 'hello' || !sameToken(message.token)) return socket.destroy();
    trusted = true;
    clients.add(socket);
    clearTimeout(idleTimer);
    reply({ type: 'welcome', running: [...ptys].map(([id, { proc, info }]) => ({ id, pid: proc.pid, info })) });
  });
  socket.on('error', () => {});
  socket.on('close', () => {
    if (clients.delete(socket) && !clients.size && !keepsRunning) for (const { proc } of ptys.values()) proc.kill();
    exitWhenUnused();
  });
});

// A PTY that exits mid-write or mid-resize throws from node-pty; other sessions must survive it.
process.on('uncaughtException', err => console.error('pty host:', err));

server.on('error', () => process.exit(1));
server.listen(pipe, exitWhenUnused);
