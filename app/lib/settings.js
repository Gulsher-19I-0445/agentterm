// The user's settings, in a JSON file they may also edit by hand while the app is closed.

const { JsonFile } = require('./json-file');

const DEFAULTS = {
  keepAgentsRunning: false, // when the app closes or crashes. Agents left running can keep spending tokens
};

class Settings {
  #file;
  #values;

  constructor(file) {
    this.#file = new JsonFile(file);
    this.#values = { ...DEFAULTS, ...this.#file.read() };
    for (const [name, value] of Object.entries(DEFAULTS)) if (typeof this.#values[name] !== typeof value) this.#values[name] = value;
  }

  all() { return { ...this.#values }; }

  set(name, value) {
    if (typeof value !== typeof DEFAULTS[name]) throw new Error(`"${name}" cannot be ${JSON.stringify(value)}`);
    const values = { ...this.#values, [name]: value };
    this.#file.write(values);
    this.#values = values;
  }
}

module.exports = { Settings };
