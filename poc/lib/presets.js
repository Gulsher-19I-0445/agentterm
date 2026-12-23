// Launch presets: saved answers to the New Agent Session dialog, in a JSON file the user may also edit by hand.
// A preset is { name, agent, command, shell, folder, isolate }. No folder means wherever the user is working.

const fs = require('fs');

const TEXT_FIELDS = ['name', 'agent', 'command', 'shell'];

class Presets {
  #file;

  constructor(file) { this.#file = file; }

  // Throws when the file is not valid, so that nothing saves over what the user wrote.
  list() {
    let text;
    try { text = fs.readFileSync(this.#file, 'utf8'); }
    catch (err) { if (err.code === 'ENOENT') return []; throw err; }
    const fail = problem => { throw new Error(`${this.#file}: ${problem}`); };
    let presets;
    try { presets = JSON.parse(text.replace(/^\uFEFF/, '')); } catch (err) { fail(err.message); }
    if (!Array.isArray(presets)) fail('expected a list of presets');
    presets.forEach((preset, i) => {
      const missing = TEXT_FIELDS.find(field => typeof preset?.[field] !== 'string');
      if (missing) fail(`preset ${i + 1} needs "${missing}"`);
    });
    return presets;
  }

  // Replaces the preset called `previous`, or adds one.
  save(preset, previous) {
    if (!preset.name) throw new Error('Give the preset a name');
    const presets = this.list();
    if (preset.name !== previous && presets.some(p => p.name === preset.name)) throw new Error(`There is already a preset called "${preset.name}"`);
    const at = presets.findIndex(p => p.name === previous);
    if (at >= 0) presets[at] = { ...presets[at], ...preset };
    else presets.push(preset);
    this.#write(presets);
  }

  remove(name) { this.#write(this.list().filter(p => p.name !== name)); }

  #write(presets) {
    fs.writeFileSync(`${this.#file}.new`, `${JSON.stringify(presets, null, 2)}\n`);
    fs.renameSync(`${this.#file}.new`, this.#file);
  }
}

module.exports = { Presets };
