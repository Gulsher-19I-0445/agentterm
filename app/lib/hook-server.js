// Receives agents' hook events on a loopback port. A session's address holds a secret, so other programs cannot post.

const crypto = require('crypto');
const fs = require('fs');
const http = require('http');
const path = require('path');

const MAX_EVENT = 8 * 1024 * 1024; // a hook repeats the content of a file the agent wrote

class HookServer {
  #file;
  #onEvent;
  #opening = null;
  #server = null;
  #base = null;
  #token = null;

  constructor(dir, onEvent) {
    this.#file = path.join(dir, 'hook-server.json');
    this.#onEvent = onEvent;
  }

  open() { return (this.#opening ??= this.#open().catch(err => console.error('hook events are off:', err.message))); }

  // Null when the server could not start. Agents then work without hooks.
  address(sessionId) { return this.#base && `${this.#base}/${sessionId}`; }

  // Uses the last port and secret again, so that agents started by an earlier run of the app still reach it.
  async #open() {
    let last = {};
    try { last = JSON.parse(fs.readFileSync(this.#file, 'utf8')); } catch {}
    this.#token = last.token || crypto.randomUUID();
    const port = await this.#listen(last.port || 0).catch(() => this.#listen(0));
    this.#base = `http://127.0.0.1:${port}/${this.#token}`;
    fs.writeFileSync(this.#file, JSON.stringify({ port, token: this.#token }), { mode: 0o600 });
  }

  #listen(port) {
    return new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => this.#receive(req, res));
      server.once('error', reject);
      server.listen(port, '127.0.0.1', () => {
        this.#server = server;
        resolve(server.address().port);
      });
    });
  }

  #receive(req, res) {
    const [, token, sessionId, agent, event] = req.url.split('/');
    if (req.method !== 'POST' || token !== this.#token) return res.writeHead(403).end();
    const chunks = [];
    let size = 0;
    req.on('data', chunk => {
      size += chunk.length;
      if (size > MAX_EVENT) req.destroy(); else chunks.push(chunk);
    });
    req.on('error', () => {});
    req.on('end', () => {
      res.end();
      let payload;
      try { payload = JSON.parse(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/, '')); } catch { return; }
      if (payload && typeof payload === 'object') this.#onEvent(sessionId, agent, event, payload);
    });
  }

  close() { this.#server?.close(); }
}

module.exports = { HookServer };
