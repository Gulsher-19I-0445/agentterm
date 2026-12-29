// Stands in for the GitHub CLI, with the arguments, output and exit codes of gh 2.108.0. It never uses the network.
// install(dir) puts it first on the PATH. It keeps what it was asked in dir/created.json, and prints the checks
// in dir/checks.json, as [{ name, bucket, link }].

const fs = require('fs');
const path = require('path');

const EXE = process.platform === 'win32' ? 'gh.exe' : 'gh';

// A program that is started without a shell must be a real executable: a copy of node, which loads this file first.
function install(dir, env = process.env) {
  const node = process.versions.electron ? env.npm_node_execpath : process.execPath;
  try { fs.linkSync(node, path.join(dir, EXE)); } catch { fs.copyFileSync(node, path.join(dir, EXE)); }
  const key = Object.keys(env).find(name => name.toUpperCase() === 'PATH');
  Object.assign(env, { [key]: `${dir}${path.delimiter}${env[key]}`, FAKE_GH_DIR: dir, NODE_OPTIONS: `--require "${__filename.split('\\').join('/')}"` });
}

function run([, command, ...args]) {
  const dir = process.env.FAKE_GH_DIR;
  const option = name => args[args.indexOf(name) + 1];
  if (command === 'create') {
    if (fs.existsSync(path.join(dir, 'refuse'))) { console.error('pull request create failed: refused'); process.exit(1); }
    const created = { base: option('--base'), head: option('--head'), title: option('--title'), body: fs.readFileSync(0, 'utf8') };
    fs.writeFileSync(path.join(dir, 'created.json'), JSON.stringify(created));
    console.log('https://github.com/someone/something/pull/7');
    process.exit(0);
  }
  let checks;
  try { checks = JSON.parse(fs.readFileSync(path.join(dir, 'checks.json'), 'utf8')); }
  catch { console.error("no checks reported on the 'x' branch"); process.exit(1); }
  console.log(JSON.stringify(checks));
  process.exit(checks.some(c => c.bucket === 'fail') ? 1 : checks.some(c => c.bucket === 'pending') ? 8 : 0);
}

if (path.basename(process.execPath).toLowerCase() === EXE) run(process.argv.slice(1));

module.exports = { install };
