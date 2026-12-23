// The user's settings, in a JSON file they may also edit by hand while the app is closed.

const fs = require('fs');

const DEFAULTS = {
  keepAgentsRunning: false, // when the app closes or crashes. Agents left running can keep spending tokens
};

class Settings {
  #file;
  #values;

  constructor(file) {
    this.#file = file;
    let saved = {};
    try { saved = JSON.parse(fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '')); }
    catch (err) { if (err.code !== 'ENOENT') { console.error(`${file}: ${err.message}`); fs.renameSync(file, `${file}.unreadable`); } }
    this.#values = { ...DEFAULTS, ...saved };
    for (const [name, value] of Object.entries(DEFAULTS)) if (typeof this.#values[name] !== typeof value) this.#values[name] = value;
  }

  all() { return { ...this.#values }; }

  set(name, value) {
    if (typeof value !== typeof DEFAULTS[name]) throw new Error(`"${name}" cannot be ${JSON.stringify(value)}`);
    const values = { ...this.#values, [name]: value };
    fs.writeFileSync(`${this.#file}.new`, `${JSON.stringify(values, null, 2)}\n`);
    fs.renameSync(`${this.#file}.new`, this.#file);
    this.#values = values;
  }
}

module.exports = { Settings };
