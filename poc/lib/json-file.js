// A JSON file the app reads once, at startup, and then only writes. What it could not read is set aside, never overwritten.

const fs = require('fs');

const READ_TRIES = 10; // a virus scanner or backup holds a file for a moment
const RETRY_MS = 100;

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

class JsonFile {
  #path;
  #isUnread = false; // the file holds something the app does not know

  constructor(path) { this.#path = path; }

  // Undefined when there is no file, or none that can be read. Never throws, because the app must open.
  read() {
    const text = this.#text();
    if (text === undefined) return undefined;
    try { return JSON.parse(text.replace(/^\uFEFF/, '')); }
    catch (err) {
      console.error(`${this.#path}: ${err.message}`);
      this.#isUnread = true;
      try { this.#setAside(); } catch (e) { console.error(e.message); } // the next write tries again
      return undefined;
    }
  }

  #text() {
    for (let tries = 1; ; tries++) {
      try { return fs.readFileSync(this.#path, 'utf8'); }
      catch (err) {
        if (err.code === 'ENOENT') return undefined;
        if (tries < READ_TRIES) { sleep(RETRY_MS); continue; }
        console.error(err.message);
        this.#isUnread = true;
        return undefined;
      }
    }
  }

  write(value) {
    fs.writeFileSync(`${this.#path}.new`, `${JSON.stringify(value, null, 2)}\n`);
    if (this.#isUnread) this.#setAside();
    fs.renameSync(`${this.#path}.new`, this.#path);
  }

  #setAside() {
    try { fs.renameSync(this.#path, `${this.#path}.unreadable`); }
    catch (err) { if (err.code !== 'ENOENT') throw err; }
    this.#isUnread = false;
  }
}

module.exports = { JsonFile };
