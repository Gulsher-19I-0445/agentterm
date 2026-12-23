// The shells a session can run in, and how each one starts an agent and stays open afterwards.

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFile } = require('child_process');
const { windowsToWsl, wslToWindows } = require('./paths');

const isWin = process.platform === 'win32';

function run(file, args, options = {}) {
  return new Promise((resolve, reject) => {
    execFile(file, args, { windowsHide: true, ...options }, (err, stdout) => (err ? reject(err) : resolve(stdout)));
  });
}

async function whereIs(bin) {
  try { return (await run(isWin ? 'where.exe' : 'which', [bin])).split(/\r?\n/).filter(Boolean); }
  catch { return []; }
}

const powershellArgs = command => (command ? ['-NoLogo', '-NoExit', '-Command', command] : ['-NoLogo']);
const thenShell = (command, shell) => `${command}\nexec ${shell}`;

async function installedOnWindows(bins) {
  const found = await Promise.all(bins.map(whereIs));
  return bins.filter((_, i) => found[i].length);
}

const SHELLS = {
  powershell: {
    name: 'Windows PowerShell',
    find: async () => ({ file: 'powershell.exe' }),
    launch: ({ file }, command, cwd) => ({ file, args: powershellArgs(command), cwd }),
    installed: (_shell, bins) => installedOnWindows(bins),
  },
  pwsh: {
    name: 'PowerShell 7 (pwsh)',
    find: async () => { const [file] = await whereIs('pwsh'); return file ? { file } : null; },
    launch: ({ file }, command, cwd) => ({ file, args: powershellArgs(command), cwd }),
    installed: (_shell, bins) => installedOnWindows(bins),
  },
  gitbash: {
    name: 'Git Bash',
    find: async () => {
      // git.exe sits in <Git>\cmd, <Git>\bin or <Git>\mingw64\bin. System32\bash.exe is WSL, so never search for bash.
      const roots = (await whereIs('git')).flatMap(git => [path.resolve(git, '..', '..'), path.resolve(git, '..', '..', '..')]);
      if (process.env.ProgramFiles) roots.push(path.join(process.env.ProgramFiles, 'Git'));
      const file = roots.map(root => path.join(root, 'bin', 'bash.exe')).find(p => fs.existsSync(p));
      return file ? { file } : null;
    },
    launch: ({ file }, command, cwd) => ({
      file, cwd,
      args: command ? ['--login', '-i', '-c', thenShell(command, 'bash --login -i')] : ['--login', '-i'],
      env: { CHERE_INVOKING: '1' }, // keeps the login profile from changing to the home folder
    }),
    installed: (_shell, bins) => installedOnWindows(bins),
  },
  wsl: {
    name: 'WSL',
    find: async () => {
      try {
        const names = (await run('wsl.exe', ['-l', '-q'], { encoding: 'utf16le', timeout: 10000 })).split(/\r?\n/).map(s => s.trim());
        const distro = names.find(name => name && !name.startsWith('docker-desktop'));
        return distro ? { file: 'wsl.exe', distro, name: `WSL (${distro})` } : null;
      } catch { return null; }
    },
    launch: ({ file, distro }, command, cwd) => ({
      file,
      args: ['-d', distro, '--cd', windowsToWsl(cwd), '--exec', 'bash', ...(command ? ['-lic', thenShell(command, 'bash -li')] : ['-li'])],
    }),
    installed: async ({ file, distro }, bins) => {
      const script = `for b in ${bins.join(' ')}; do command -v "$b" >/dev/null && echo "$b"; done; true`;
      return (await run(file, ['-d', distro, '--exec', 'bash', '-lic', script], { timeout: 20000 })).split(/\r?\n/).filter(b => bins.includes(b));
    },
  },
};

const POSIX_SHELL = {
  name: 'Shell',
  find: async () => ({ file: process.env.SHELL || '/bin/bash' }),
  launch: ({ file }, command, cwd) => ({ file, args: command ? ['-l', '-c', thenShell(command, `${file} -l`)] : ['-l'], cwd }),
  installed: (_shell, bins) => installedOnWindows(bins),
};

const available = isWin ? SHELLS : { posix: POSIX_SHELL };

async function detectShells() {
  const found = await Promise.all(Object.entries(available).map(async ([kind, spec]) => {
    const shell = await spec.find();
    return shell && { kind, name: spec.name, ...shell };
  }));
  return found.filter(Boolean);
}

const launchSpec = (shell, command, cwd) => available[shell.kind].launch(shell, command, cwd);
const installedBins = (shell, bins) => available[shell.kind].installed(shell, bins);

const HOME_VARS = ['CLAUDE_CONFIG_DIR', 'COPILOT_HOME', 'CODEX_HOME'];

// Where agents started from this shell keep their own files. Process ids inside WSL are not Windows ones.
async function agentHome({ kind, file, distro }) {
  if (kind !== 'wsl') return { home: os.homedir(), vars: process.env, toNative: p => p, tracesProcesses: true };
  const toNative = p => wslToWindows(p, distro);
  const script = `printf '%s\\0' "$HOME" ${HOME_VARS.map(name => `"$${name}"`).join(' ')}`;
  const [home, ...values] = (await run(file, ['-d', distro, '--exec', 'bash', '-lic', script], { timeout: 20000 })).split('\0');
  return { home: toNative(home.split('\n').pop()), vars: Object.fromEntries(HOME_VARS.map((name, i) => [name, values[i]])), toNative, tracesProcesses: false };
}

module.exports = { agentHome, detectShells, launchSpec, installedBins };
