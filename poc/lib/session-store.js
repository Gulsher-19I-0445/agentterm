// Remembers sessions on disk, so that one can be resumed after it was closed or the app stopped.
// A record is the session's info plus startedAt.

const { JsonFile } = require('./json-file');

const MAX_RECORDS = 100;

class SessionStore {
  #file;
  #records;

  constructor(file) {
    this.#file = new JsonFile(file);
    this.#records = this.#file.read() ?? [];
  }

  // Newest first.
  list() { return this.#records; }

  get(id) { return this.#records.find(r => r.id === id); }

  save(record) {
    const at = this.#records.findIndex(r => r.id === record.id);
    if (at >= 0) this.#records[at] = { ...record };
    else this.#records = [{ ...record }, ...this.#records].slice(0, MAX_RECORDS);
    this.#file.write(this.#records);
  }

  remove(id) {
    this.#records = this.#records.filter(r => r.id !== id);
    this.#file.write(this.#records);
  }
}

module.exports = { SessionStore };
