// The UI side of the PTY host: finds a running host or starts one, then speaks its protocol.

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');
const { EventEmitter } = require('events');
const { encode, onMessages } = require('./protocol');

const ADDRESS_FILE = 'pty-host.json';
const START_TIMEOUT_MS = 10000;
const REPLY_TIMEOUT_MS = 3000;

function connect({ pipe, token }) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pipe);
    const fail = err => { clearTimeout(timer); socket.destroy(); reject(err || new Error('The PTY host refused the connection')); };
    socket.on('error', fail);
    socket.once('close', () => fail());
    const timer = setTimeout(() => fail(new Error('The PTY host did not answer')), REPLY_TIMEOUT_MS);
    socket.once('connect', () => socket.write(encode({ type: 'hello', token })));
    onMessages(socket, message => {
      if (message.type === 'welcome') { clearTimeout(timer); resolve({ socket, running: message.running }); }
      else socket.emit('message', message);
    });
  });
}

function startHost({ pipe, token }) {
  const child = spawn(process.execPath, [path.join(__dirname, 'host.js')], {
    detached: true, stdio: 'ignore', windowsHide: true, cwd: os.homedir(),
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AGENTTERM_HOST_PIPE: pipe, AGENTTERM_HOST_TOKEN: token },
  });
  child.unref();
}

async function connectWithin(address, ms) {
  const deadline = Date.now() + ms;
  for (;;) {
    try { return await connect(address); }
    catch (err) {
      if (Date.now() > deadline) throw new Error(`The PTY host did not start: ${err.message}`);
      await new Promise(resolve => setTimeout(resolve, 50));
    }
  }
}

function newAddress(dir) {
  const name = `agentterm-${crypto.randomUUID()}`;
  return {
    pipe: process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(dir, 'host.sock'),
    token: crypto.randomBytes(32).toString('hex'),
  };
}

// Emits 'started' (id, pid) before the first output, 'data' (id, data), 'exit' (id, exitCode) and 'lost' when the host itself goes away.
class PtyHost extends EventEmitter {
  #socket;
  #spawning = new Map();

  constructor(socket, running) {
    super();
    this.running = running; // ids already running when we connected
    this.#socket = socket;
    socket.on('message', message => this.#receive(message));
    socket.on('close', () => {
      for (const { reject } of this.#spawning.values()) reject(new Error('The PTY host stopped'));
      this.emit('lost');
    });
  }

  // The host left running by an earlier UI, or null.
  static async find(dir) {
    try {
      const { socket, running } = await connect(JSON.parse(fs.readFileSync(path.join(dir, ADDRESS_FILE), 'utf8')));
      return new PtyHost(socket, running);
    } catch { return null; }
  }

  static async open(dir) {
    const found = await PtyHost.find(dir);
    if (found) return found;
    const address = newAddress(dir);
    if (process.platform !== 'win32') fs.rmSync(address.pipe, { force: true });
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, ADDRESS_FILE), JSON.stringify(address), { mode: 0o600 });
    startHost(address);
    const { socket, running } = await connectWithin(address, START_TIMEOUT_MS);
    return new PtyHost(socket, running);
  }

  #send(message) { this.#socket.write(encode(message)); }

  #receive(message) {
    if (message.type === 'data') this.emit('data', message.id, message.data);
    else if (message.type === 'started') this.emit('started', message.id, message.pid);
    else if (message.type === 'exit') this.emit('exit', message.id, message.exitCode);
    else if (message.type === 'spawned') {
      const { resolve, reject } = this.#spawning.get(message.id);
      this.#spawning.delete(message.id);
      if (message.error) reject(new Error(message.error)); else resolve();
    }
  }

  spawn(options) {
    return new Promise((resolve, reject) => {
      this.#spawning.set(options.id, { resolve, reject });
      this.#send({ type: 'spawn', ...options });
    });
  }

  write(id, data) { this.#send({ type: 'write', id, data }); }
  resize(id, cols, rows) { this.#send({ type: 'resize', id, cols, rows }); }
  kill(id) { this.#send({ type: 'kill', id }); }

  // Resolves once everything sent so far has reached the host.
  close() { return new Promise(resolve => this.#socket.end(resolve)); }
}

module.exports = { PtyHost };
