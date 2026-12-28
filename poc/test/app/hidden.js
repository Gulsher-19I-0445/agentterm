// Windows can have desktops that are not on the screen. An app there draws and takes input as usual, but nobody
// sees it and it cannot take the focus. Everything it starts stays there too.

const { spawnSync } = require('child_process');
const path = require('path');

const quote = arg => `"${arg.replace(/(\\*)"/g, '$1$1\\"').replace(/\\+$/, '$&$&')}"`;

// Runs this whole script again on a hidden desktop. Returns its exit code, or null when there is nothing to do:
// it is there already, or this is not Windows. With endLeftovers nothing it started outlives it, however it ends.
function rerunHidden({ endLeftovers }) {
  if (process.platform !== 'win32' || process.env.AGENTTERM_HIDDEN_COMMAND) return null;
  const env = {
    ...process.env,
    AGENTTERM_HIDDEN_COMMAND: [process.execPath, ...process.argv.slice(1)].map(quote).join(' '),
    PSModulePath: undefined, // PowerShell 7 sets one that Windows PowerShell cannot load its own modules from
  };
  const args = ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'hidden.ps1')];
  const { error, status } = spawnSync('powershell.exe', endLeftovers ? [...args, '-EndLeftovers'] : args, { env, stdio: 'inherit' });
  if (error) throw error;
  return status ?? 1;
}

module.exports = { rerunHidden };
