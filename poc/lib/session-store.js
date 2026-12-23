// Remembers sessions on disk, so that one can be resumed after it was closed or the app stopped.
// A record is the session's info plus startedAt.

const fs = require('fs');

const MAX_RECORDS = 100;

class SessionStore {
  #file;
  #records;

  constructor(file) {
    this.#file = file;
    try { this.#records = JSON.parse(fs.readFileSync(file, 'utf8')); }
    catch (err) {
      this.#records = [];
      if (err.code !== 'ENOENT') fs.renameSync(file, `${file}.unreadable`);
    }
  }

  // Newest first.
  list() { return this.#records; }

  get(id) { return this.#records.find(r => r.id === id); }

  save(record) {
    const at = this.#records.findIndex(r => r.id === record.id);
    if (at >= 0) this.#records[at] = { ...record };
    else this.#records = [{ ...record }, ...this.#records].slice(0, MAX_RECORDS);
    this.#write();
  }

  remove(id) {
    this.#records = this.#records.filter(r => r.id !== id);
    this.#write();
  }

  #write() {
    fs.writeFileSync(`${this.#file}.new`, JSON.stringify(this.#records, null, 2));
    fs.renameSync(`${this.#file}.new`, this.#file);
  }
}

module.exports = { SessionStore };
