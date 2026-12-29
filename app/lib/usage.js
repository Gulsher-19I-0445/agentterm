// Adds up the model calls an agent recorded for a conversation. `input` includes what came from the cache.
// The records are undocumented: once one cannot be read, a sum would be a guess, so there is none.

const isCount = n => typeof n === 'number' && Number.isFinite(n) && n >= 0;

class UsageTally {
  #calls = new Map(); // call id -> { input, cached, output }. An agent can record one call several times.
  #last = null; // the last call of the conversation itself, not of a subagent
  #readable = true;

  add(id, { input, cached, output, limit = null, isMain }) {
    if (!id || ![input, cached, output].every(isCount) || (limit !== null && !isCount(limit))) this.#readable = false;
    this.#calls.set(id, { input, cached, output });
    if (isMain) this.#last = { context: input, limit };
  }

  // For a record that may have been a call.
  addUnreadable() { this.#readable = false; }

  // `source` says where the agent recorded it.
  total(source, premiumRequests = null) {
    if (!this.#readable || !this.#calls.size) return { source, isReadable: this.#readable, calls: 0 };
    const sum = key => [...this.#calls.values()].reduce((n, call) => n + call[key], 0);
    return {
      source, isReadable: true, calls: this.#calls.size, input: sum('input'), cached: sum('cached'), output: sum('output'),
      context: this.#last?.context ?? null, limit: this.#last?.limit ?? null, premiumRequests: isCount(premiumRequests) ? premiumRequests : null,
    };
  }
}

// One session's usage, from its conversations in the order they ran. Null when any part of it is unknown.
function combineUsage(parts) {
  if (parts.some(part => !part.isReadable)) return null;
  const used = parts.filter(part => part.calls);
  if (!used.length) return null;
  const sum = key => used.reduce((n, part) => (n === null || part[key] === null ? null : n + part[key]), 0);
  const { context, limit, source } = used.at(-1);
  return { source, input: sum('input'), cached: sum('cached'), output: sum('output'), context, limit, premiumRequests: sum('premiumRequests') };
}

module.exports = { UsageTally, combineUsage };
