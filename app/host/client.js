// The UI side of the PTY host: finds a running host or starts one, then speaks its protocol.

const crypto = require('crypto');
const fs = require('fs');
const net = require('net');
const os = require('os');
const path = require('path');
const { execFile, spawn } = require('child_process');
const { EventEmitter } = require('events');
const { encode, onMessages } = require('./protocol');

const ADDRESS_FILE = 'pty-host.json';
const START_TIMEOUT_MS = 10000;
const REPLY_TIMEOUT_MS = 3000;
const RETRY_MS = 100;
const END_TIMEOUT_MS = 5000;
const GONE = new Set(['ENOENT', 'ECONNREFUSED']); // no address, or nothing listens there

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

function isRunning(pid) {
  try { process.kill(pid, 0); return true; }
  catch (err) { return err.code === 'EPERM'; }
}

// Ends a process and everything it started. taskkill also fails for a process that is already ending, so what counts
// is whether one it names is still running.
async function endTree(pid) {
  const failure = await new Promise(resolve => {
    execFile('taskkill.exe', ['/PID', String(pid), '/T', '/F'], { windowsHide: true }, (err, _stdout, stderr) => resolve(err && { err, stderr }));
  });
  if (!failure) return;
  const pids = [pid, ...(failure.stderr.match(/\d+/g) || []).map(Number)]; // the text around them is in the user's language
  for (const deadline = Date.now() + END_TIMEOUT_MS; pids.some(isRunning); await sleep(50)) {
    if (Date.now() > deadline) throw failure.err;
  }
}

// `ms` may be Infinity: a paused host takes only a few connections, so waiting on one is better than trying again.
function connect({ pipe, token }, ms = REPLY_TIMEOUT_MS) {
  return new Promise((resolve, reject) => {
    const socket = net.connect(pipe);
    const fail = err => { clearTimeout(timer); socket.destroy(); reject(err || new Error('The PTY host refused the connection')); };
    socket.on('error', fail);
    socket.once('close', () => fail());
    const timer = ms === Infinity ? null : setTimeout(() => fail(new Error('The PTY host did not answer')), ms);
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
  return child.pid;
}

async function connectWithin(address, ms) {
  const deadline = Date.now() + ms;
  for (;;) {
    try { return await connect(address); }
    catch (err) {
      if (Date.now() > deadline) throw new Error(`The PTY host did not start: ${err.message}`);
      await sleep(50);
    }
  }
}

// Null when there is no host. Throws when the file cannot be read, because there may be one.
function readAddress(dir) {
  let text;
  try { text = fs.readFileSync(path.join(dir, ADDRESS_FILE), 'utf8'); }
  catch (err) { if (GONE.has(err.code)) return null; throw err; }
  try { return JSON.parse(text); } catch { return null; } // the app ended while writing it, before the host had a PTY
}

function newAddress(dir) {
  const name = `agentterm-${crypto.randomUUID()}`;
  return {
    pipe: process.platform === 'win32' ? `\\\\.\\pipe\\${name}` : path.join(dir, 'host.sock'),
    token: crypto.randomBytes(32).toString('hex'),
  };
}

// PTYs that were already running send nothing until they are attached.
// Emits 'started' (id, pid) before the first output, 'data' (id, data), 'exit' (id, exitCode) and 'lost' when the host itself goes away.
class PtyHost extends EventEmitter {
  #socket;
  #spawning = new Map();
  #detached; // ids whose output is dropped, because the screen that comes with attach() has it
  #attaching = new Map();

  constructor(socket, running) {
    super();
    this.running = running; // [{ id, pid, info }] already running when we connected. `info` is what spawn was given
    this.#detached = new Set(running.map(({ id }) => id));
    this.#socket = socket;
    socket.on('message', message => this.#receive(message));
    socket.on('close', () => {
      for (const { reject } of [...this.#spawning.values(), ...this.#attaching.values()]) reject(new Error('The PTY host stopped'));
      this.emit('lost');
    });
  }

  // The host left running by an earlier UI, or null when there is none. Throws when that is not known within `ms`:
  // a host that does not answer may still run agents.
  static async find(dir, ms = REPLY_TIMEOUT_MS) {
    const deadline = Date.now() + ms;
    for (;;) {
      try {
        const address = readAddress(dir);
        if (!address) return null;
        const { socket, running } = await connect(address, Math.max(deadline - Date.now(), 1));
        return new PtyHost(socket, running);
      } catch (err) {
        if (GONE.has(err.code)) return null;
        if (Date.now() >= deadline) throw new Error(`Agents that were left running do not answer: ${err.message}`);
        await sleep(RETRY_MS);
      }
    }
  }

  // Ends a host that does not answer, with everything it runs.
  static async end(dir) {
    const address = readAddress(dir);
    if (!address) return;
    try { (await connect(address, RETRY_MS)).socket.destroy(); }
    catch (err) { if (GONE.has(err.code)) return; } // its process id may be another program's by now
    if (!address.pid) throw new Error('The PTY host was started by an older version. End it in Task Manager');
    if (process.platform !== 'win32') return void process.kill(address.pid, 'SIGKILL');
    await endTree(address.pid);
  }

  static async open(dir) {
    const found = await PtyHost.find(dir);
    if (found) return found;
    const address = newAddress(dir);
    if (process.platform !== 'win32') fs.rmSync(address.pipe, { force: true });
    fs.mkdirSync(dir, { recursive: true });
    const pid = startHost(address);
    fs.writeFileSync(path.join(dir, ADDRESS_FILE), JSON.stringify({ ...address, pid }), { mode: 0o600 });
    const { socket, running } = await connectWithin(address, START_TIMEOUT_MS);
    return new PtyHost(socket, running);
  }

  #send(message) { this.#socket.write(encode(message)); }

  #receive(message) {
    if (message.type === 'data') { if (!this.#detached.has(message.id)) this.emit('data', message.id, message.data); }
    else if (message.type === 'started') this.emit('started', message.id, message.pid);
    else if (message.type === 'exit') this.emit('exit', message.id, message.exitCode);
    else if (message.type === 'attached') {
      this.#detached.delete(message.id);
      this.#attaching.get(message.id)?.resolve(message);
      this.#attaching.delete(message.id);
    } else if (message.type === 'spawned') {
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

  // Resolves to { cols, rows, screen }: escape sequences that draw what the PTY has shown so far.
  attach(id) {
    return new Promise((resolve, reject) => {
      this.#detached.add(id);
      this.#attaching.set(id, { resolve, reject });
      this.#send({ type: 'attach', id });
    });
  }

  write(id, data) { this.#send({ type: 'write', id, data }); }
  resize(id, cols, rows) { this.#send({ type: 'resize', id, cols, rows }); }
  // Whether PTYs run on when this UI goes away. The host ends them if it was never told.
  keepRunning(value) { this.#send({ type: 'keepRunning', value }); }
  kill(id) { this.#send({ type: 'kill', id }); }

  // Resolves once everything sent so far has reached the host.
  close() { return new Promise(resolve => this.#socket.end(resolve)); }
}

module.exports = { PtyHost };
