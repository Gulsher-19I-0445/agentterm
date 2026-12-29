// Change tracking: what differs in a folder now from when the session started.
// A tracker has changes() -> [{ path, status }], original(rel) -> version, and dispose().

const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const { git } = require('./git');

const MAX_FILE = 2 * 1024 * 1024; // files larger than this are not diffed
const MAX_SNAPSHOT_FILES = 5000;
const IGNORE_DIRS = new Set(['.git', 'node_modules', '.next', 'dist', 'build', 'out', '.venv', 'venv', '__pycache__', 'target', '.cache', '.turbo']);

const toPosix = p => p.split(path.sep).join('/');
const isIgnored = rel => rel.split('/').some(segment => IGNORE_DIRS.has(segment));
const byPath = (a, b) => a.path.localeCompare(b.path);

async function readVersion(abs) {
  try {
    const stat = await fsp.stat(abs);
    if (!stat.isFile()) return { exists: false };
    const version = { exists: true, mtime: stat.mtimeMs, size: stat.size };
    if (stat.size > MAX_FILE) return { ...version, tooLarge: true };
    return { ...version, content: await fsp.readFile(abs) };
  } catch {
    return { exists: false };
  }
}

// ---------- what a session's changes are compared with ----------
// It is kept in a folder, so that tracking can continue after the app was closed.

async function openDir(dir) {
  if (!dir) return fsp.mkdtemp(path.join(os.tmpdir(), 'agentterm-'));
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

const saveBase = (dir, base) => fsp.writeFile(path.join(dir, 'base.json'), JSON.stringify(base));

// Null when the folder is new.
async function readBase(dir) {
  try { return JSON.parse(await fsp.readFile(path.join(dir, 'base.json'), 'utf8')); }
  catch (err) { if (err.code === 'ENOENT') return null; throw err; }
}

// ---------- git repos ----------
// Each check writes the working tree as a git tree and compares it with the tree written at the start.
// The index and new objects live in a temp folder, so the user's index, stash and object store are untouched.
// Files git cannot or should not store there (locked, or too large to diff) are compared by size and time.

const fingerprint = async abs => {
  const stat = await fsp.stat(abs).catch(() => null);
  return stat?.isFile() ? { size: stat.size, key: `${stat.size}:${stat.mtimeMs}` } : null;
};

async function trackGit(root, dir) {
  dir = await openDir(dir);
  let checking = Promise.resolve();
  const dispose = async () => {
    await checking.catch(() => {}); // git must not be writing here while the folder is deleted
    await fsp.rm(dir, { recursive: true, force: true, maxRetries: 5 });
  };
  try {
    const { changes, original, isContinued } = await openGitTracker(root, dir);
    return { changes: () => (checking = changes()), original, isContinued, settle: () => checking.catch(() => {}), dispose };
  } catch (err) {
    await dispose();
    throw err;
  }
}

async function openGitTracker(root, dir) {
  const [objects, index] = (await git(root, ['rev-parse', '--git-path', 'objects', '--git-path', 'index']))
    .trim().split(/\r?\n/).map(p => path.resolve(root, p));
  const env = {
    GIT_INDEX_FILE: path.join(dir, 'index'),
    GIT_OBJECT_DIRECTORY: path.join(dir, 'objects'),
    GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
    GIT_OPTIONAL_LOCKS: '0',
  };
  const saved = await readBase(dir);
  if (saved) await fsp.rm(`${env.GIT_INDEX_FILE}.lock`, { force: true }); // git was cut off when the app stopped
  else {
    await fsp.mkdir(env.GIT_OBJECT_DIRECTORY);
    if (fs.existsSync(index)) await fsp.copyFile(index, env.GIT_INDEX_FILE); // reuses its file hashes
  }

  const everything = ['.', ...[...IGNORE_DIRS].filter(name => name !== '.git').map(name => `:(exclude,glob)**/${name}/**`)];

  // Files whose current content is not in the temporary index.
  async function unindexed() {
    const out = await git(root, ['ls-files', '--others', '--modified', '--exclude-standard', '-z', '--', ...everything], { env });
    const files = new Map();
    for (const rel of new Set(out.split('\0').filter(Boolean))) {
      const print = await fingerprint(path.join(root, rel));
      if (print) files.set(rel, print);
    }
    return files;
  }

  async function writeTree() {
    const large = [...await unindexed()].filter(([, { size }]) => size > MAX_FILE).map(([rel]) => `:(exclude,literal)${rel}`);
    const config = ['-c', 'core.safecrlf=false', '-c', `lfs.storage=${path.join(dir, 'lfs')}`];
    try {
      await git(root, [...config, 'add', '-A', '--ignore-errors', '--pathspec-from-file=-', '--pathspec-file-nul'],
        { env, input: [...everything, ...large].join('\0') });
    } catch (err) {
      const fatal = /^fatal: (.*)$/m.exec(err.stderr);
      if (fatal) throw new Error(`Git cannot read the files in this repo: ${fatal[1]}`);
    }
    return { tree: (await git(root, ['write-tree'], { env })).trim(), loose: await unindexed() };
  }

  const base = saved ? { tree: saved.tree, loose: new Map(saved.loose) } : await writeTree();
  if (!saved) await saveBase(dir, { tree: base.tree, loose: [...base.loose] });
  const inBase = rel => git(root, ['cat-file', '-e', `${base.tree}:${rel}`], { env }).then(() => true, () => false);

  return {
    isContinued: Boolean(saved),
    async changes() {
      const now = await writeTree();
      const out = await git(root, ['diff-tree', '-r', '--no-renames', '--name-status', '-z', base.tree, now.tree], { env });
      const parts = out.split('\0');
      const changes = new Map();
      for (let i = 0; i + 1 < parts.length; i += 2) changes.set(parts[i + 1], parts[i] === 'T' ? 'M' : parts[i]);
      for (const rel of now.loose.keys()) if (!base.loose.has(rel)) changes.set(rel, await inBase(rel) ? 'M' : 'A');
      for (const [rel, before] of base.loose) {
        const print = await fingerprint(path.join(root, rel));
        if (print?.key === before.key) changes.delete(rel);
        else changes.set(rel, print ? 'M' : 'D');
      }
      return [...changes].filter(([rel]) => !isIgnored(rel)).map(([rel, status]) => ({ path: rel, status })).sort(byPath);
    },
    async original(rel) {
      if (base.loose.has(rel)) return { exists: true, tooLarge: true };
      let size;
      try { size = Number(await git(root, ['cat-file', '-s', `${base.tree}:${rel}`], { env })); } catch { return { exists: false }; }
      if (size > MAX_FILE) return { exists: true, tooLarge: true };
      return { exists: true, content: await git(root, ['cat-file', 'blob', `${base.tree}:${rel}`], { env, encoding: 'buffer' }) };
    },
  };
}

// ---------- other folders ----------

async function walk(root, limit, onFile) {
  let count = 0;
  async function visit(dir) {
    let entries;
    try { entries = await fsp.readdir(dir, { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      if (count >= limit) return;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (!IGNORE_DIRS.has(entry.name)) await visit(abs);
      } else if (entry.isFile()) {
        count++;
        await onFile(toPosix(path.relative(root, abs)), abs);
      }
    }
  }
  await visit(root);
  return count >= limit;
}

// The files' contents are kept one after another in one file, and the baseline says where each one is.
async function copyFiles(root, limit, dir) {
  const startedAt = Date.now();
  const files = [];
  const copy = await fsp.open(path.join(dir, 'contents'), 'w');
  try {
    let at = 0;
    const truncated = await walk(root, limit, async (rel, abs) => {
      const { content, ...version } = await readVersion(abs);
      files.push([rel, content ? { ...version, at, length: content.length } : version]);
      if (!content?.length) return;
      await copy.write(content, 0, content.length, at);
      at += content.length;
    });
    return { startedAt, truncated, files };
  } finally { await copy.close(); }
}

async function trackSnapshot(root, dir, { limit = MAX_SNAPSHOT_FILES } = {}) {
  dir = await openDir(dir);
  const saved = await readBase(dir);
  const base = saved ?? await copyFiles(root, limit, dir);
  if (!saved) await saveBase(dir, base);
  const { startedAt, truncated } = base;
  const baseline = new Map(base.files);

  // The version at the start, with its content.
  async function original(rel) {
    const { at, length, ...version } = baseline.get(rel) ?? { exists: false };
    if (at === undefined) return version;
    const contents = await fsp.open(path.join(dir, 'contents'));
    try { return { ...version, content: (await contents.read(Buffer.alloc(length), 0, length, at)).buffer }; }
    finally { await contents.close(); }
  }

  async function statusOf(rel, abs) {
    const before = baseline.get(rel);
    const stat = await fsp.stat(abs).catch(() => null);
    if (!stat) return null;
    if (!before?.exists) return truncated && stat.birthtimeMs < startedAt ? null : 'A'; // past the limit, not new
    if (stat.mtimeMs === before.mtime && stat.size === before.size) return null;
    const [then, now] = await Promise.all([original(rel), readVersion(abs)]);
    return then.content && now.content && then.content.equals(now.content) ? null : 'M';
  }

  return {
    truncated,
    isContinued: Boolean(saved),
    async changes() {
      const changes = [];
      await walk(root, limit, async (rel, abs) => {
        const status = await statusOf(rel, abs);
        if (status) changes.push({ path: rel, status });
      });
      for (const [rel, before] of baseline) {
        if (before.exists && !fs.existsSync(path.join(root, rel))) changes.push({ path: rel, status: 'D' });
      }
      return changes.sort(byPath);
    },
    original,
    settle: async () => {},
    dispose: () => fsp.rm(dir, { recursive: true, force: true, maxRetries: 5 }),
  };
}

// ---------- sessions sharing a folder ----------
// The file system does not say who wrote a file, so a write is credited by which sessions were active. Every
// changed file has one owner, as this session sees it:
//   own      only this session was active, its agent reported the write, or no session was active
//   unclear  it could be this session's or another's
//   others   only another session was active, or another session's agent reported the write
// Once a session is sure to have written a file it keeps it.

const REPORT_DELAY_MS = 5000; // a hook reports a file just after it was written

class Ownership {
  #files; // path -> { owner, since: when it became this session's own, isReported: by another agent }

  // Starts empty when what an earlier version saved has another form.
  constructor(saved) { this.#files = new Map(Array.isArray(saved) ? saved : []); }

  toJSON() { return [...this.#files]; }

  of(rel) { return this.#files.get(rel)?.owner ?? 'own'; }

  written(rel, { active, othersActive }) {
    const known = this.#files.get(rel);
    if (known?.owner === 'own') return;
    if (active && !othersActive) this.#files.set(rel, { owner: 'own', since: Date.now() });
    else if (active && !known?.isReported) this.#files.set(rel, { owner: 'unclear' });
    else if (othersActive && !known) this.#files.set(rel, { owner: 'others' });
  }

  // Changed while the app was closed and could not see who was active.
  unseen(rel) { if (!this.#files.has(rel)) this.#files.set(rel, { owner: 'unclear' }); }

  // An agent's own report of what it wrote. It corrects a guess about that same write: an agent that was quiet
  // for a while did not seem active. `mine` says whether it was this session's agent.
  reported(rel, mine) {
    const known = this.#files.get(rel);
    if (mine) this.#files.set(rel, { owner: 'own', since: 0 });
    else if (known?.owner !== 'own' || Date.now() - known.since < REPORT_DELAY_MS) this.#files.set(rel, { owner: 'others', isReported: true });
  }
}

module.exports = { trackGit, trackSnapshot, walk, Ownership, readVersion, isIgnored, toPosix };
