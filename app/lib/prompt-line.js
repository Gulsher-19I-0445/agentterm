// Follows what the user types into an agent's input box, to know the text they submit.
// It sees only key presses, so text recalled from the agent's own history is missed.

const TOKENS = /\x1b\[200~([\s\S]*?)\x1b\[201~|(\x1b\r|\\\r|\n)|\x1b(?:\[[<>=?]?[\d;]*[ -/]*[@-~]|[\]P][\s\S]*?(?:\x07|\x1b\\)|O.|.)?|[\s\S]/g;
const MAX_NAME = 40;

class PromptLine {
  #text = '';

  // Returns the text submitted by this input, or null.
  input(data) {
    let submitted = null;
    for (const [token, pasted, newline] of data.matchAll(TOKENS)) {
      if (pasted !== undefined) this.#text += pasted;
      else if (newline) this.#text += ' ';
      else if (token === '\r') {
        submitted ??= this.#text.replace(/\s+/g, ' ').trim() || null;
        this.#text = '';
      } else if (token === '\x7f' || token === '\b') this.#text = [...this.#text].slice(0, -1).join('');
      else if (token === '\x17') this.#text = this.#text.replace(/\S+\s*$/, '');
      else if (token === '\x03' || token === '\x15') this.#text = '';
      else if (token >= ' ') this.#text += token;
    }
    return submitted;
  }
}

function nameFromPrompt(prompt) {
  const chars = [...prompt];
  return chars.length <= MAX_NAME ? prompt : `${chars.slice(0, MAX_NAME - 1).join('').trimEnd()}…`;
}

module.exports = { PromptLine, nameFromPrompt };
