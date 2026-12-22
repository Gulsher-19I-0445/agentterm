// Converts between Windows paths and the forms each shell prints.

const os = require('os');
const path = require('path');

const WSL_SHARE = /^\\\\wsl(?:\.localhost|\$)\\([^\\]+)(\\.*)?$/i;

function isInside(root, abs) {
  const rel = path.relative(root, abs);
  return !rel.startsWith('..') && !path.isAbsolute(rel);
}

// Agents' output and files are untrusted: touching another network share would send it the user's credentials.
const isLocal = p => !/^[\\/]{2}/.test(p) || WSL_SHARE.test(p);

// Windows has two names for a WSL share. Everything here uses the newer one.
const oneWslName = p => p.replace(/^\\\\wsl\$\\/i, '\\\\wsl.localhost\\');

const drivePath = (letter, rest) => `${letter.toUpperCase()}:\\${rest.split('/').join('\\')}`;

function windowsToWsl(p) {
  const share = WSL_SHARE.exec(p);
  if (share) return (share[2] || '\\').split('\\').join('/');
  const drive = /^([A-Za-z]):[\\/]*(.*)$/.exec(p);
  if (!drive) return p.split('\\').join('/');
  return `/mnt/${drive[1].toLowerCase()}/${drive[2].split('\\').join('/')}`;
}

function wslToWindows(p, distro) {
  const mount = /^\/mnt\/([a-z])(?:\/(.*))?$/i.exec(p);
  if (mount) return drivePath(mount[1], mount[2] || '');
  return `\\\\wsl.localhost\\${distro}${p.split('/').join('\\')}`;
}

function gitBashToWindows(p) {
  const drive = /^\/([a-z])(?:\/(.*))?$/i.exec(p);
  if (drive) return drivePath(drive[1], drive[2] || '');
  const tmp = /^\/tmp(?:\/(.*))?$/.exec(p);
  return tmp ? path.join(os.tmpdir(), tmp[1] || '') : null;
}

// Turns a path printed in a terminal into native absolute paths worth trying, best first.
function nativeCandidates(printed, { shell, bases }) {
  if (process.platform !== 'win32') {
    const p = printed.replace(/^~(?=\/)/, os.homedir());
    return path.isAbsolute(p) ? [p] : bases.map(base => path.join(base, p));
  }
  if (/^[\\/]{2}/.test(printed)) {
    const p = printed.split('/').join('\\');
    return isLocal(p) ? [p] : [];
  }
  if (/^[A-Za-z]:[\\/]/.test(printed)) return [path.normalize(printed)];
  if (/^~[\\/]/.test(printed)) return shell.kind === 'wsl' ? [] : [path.join(os.homedir(), printed.slice(2))];
  if (printed.startsWith('/')) {
    const p = shell.kind === 'wsl' ? wslToWindows(printed, shell.distro) : gitBashToWindows(printed);
    return p ? [p] : [];
  }
  return bases.map(base => path.join(base, printed));
}

module.exports = { isInside, isLocal, oneWslName, windowsToWsl, wslToWindows, gitBashToWindows, nativeCandidates };
