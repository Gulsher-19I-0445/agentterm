// PTY host: a separate process that owns every PTY and serves the UI over a local socket.
// It knows nothing about agents, git or windows. A client going away never ends a PTY;
// only an explicit `kill` or the program exiting does.

const crypto = require('crypto');
const net = require('net');
const pty = require('@lydell/node-pty');
const { encode, onMessages } = require('./protocol');

const { AGENTTERM_HOST_PIPE: pipe, AGENTTERM_HOST_TOKEN: token } = process.env;
const IDLE_EXIT_MS = 10000; // with no client and no PTY left there is nothing to host

const ptys = new Map();
const clients = new Set();
let idleTimer = null;

function broadcast(message) {
  const line = encode(message);
  for (const socket of clients) socket.write(line);
}

function exitWhenUnused() {
  clearTimeout(idleTimer);
  if (!clients.size && !ptys.size) idleTimer = setTimeout(() => process.exit(0), IDLE_EXIT_MS);
}

function spawn({ id, file, args, cwd, env, cols, rows }) {
  const proc = pty.spawn(file, args, { name: 'xterm-256color', cwd, env, cols, rows });
  ptys.set(id, proc);
  let announced = false;
  proc.onData(data => {
    // Windows has no process id to give until the console has connected.
    if (!announced) broadcast({ type: 'started', id, pid: proc.pid });
    announced = true;
    broadcast({ type: 'data', id, data });
  });
  proc.onExit(({ exitCode }) => {
    ptys.delete(id);
    broadcast({ type: 'exit', id, exitCode });
    exitWhenUnused();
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
  write({ id, data }) { ptys.get(id)?.write(data); },
  resize({ id, cols, rows }) { ptys.get(id)?.resize(cols, rows); },
  kill({ id }) { ptys.get(id)?.kill(); },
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
    reply({ type: 'welcome', running: [...ptys.keys()] });
  });
  socket.on('error', () => {});
  socket.on('close', () => { clients.delete(socket); exitWhenUnused(); });
});

// A PTY that exits mid-write or mid-resize throws from node-pty; other sessions must survive it.
process.on('uncaughtException', err => console.error('pty host:', err));

server.on('error', () => process.exit(1));
server.listen(pipe, exitWhenUnused);
