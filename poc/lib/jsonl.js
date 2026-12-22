// Reads a growing JSON-lines log, returning only what was added since the last read.

const fsp = require('fs').promises;

const NEWLINE = 10;

class JsonLines {
  #file;
  #offset = 0;

  constructor(file) { this.#file = file; }

  // Entries on complete lines that contain one of the given texts. Lines that are not JSON are skipped.
  async read(texts) {
    const added = await this.#added();
    return added.split('\n').filter(line => texts.some(text => line.includes(text))).flatMap(line => {
      try { return [JSON.parse(line)]; } catch { return []; }
    });
  }

  async #added() {
    let handle;
    try { handle = await fsp.open(this.#file); } catch { return ''; }
    try {
      const { size } = await handle.stat();
      if (size < this.#offset) this.#offset = 0; // replaced by a shorter file
      const buffer = Buffer.alloc(size - this.#offset);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, this.#offset);
      const end = buffer.subarray(0, bytesRead).lastIndexOf(NEWLINE) + 1; // the last line may still be being written
      this.#offset += end;
      return buffer.toString('utf8', 0, end);
    } finally {
      await handle.close();
    }
  }
}

module.exports = { JsonLines };
