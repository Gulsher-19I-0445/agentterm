// node-pty forks a helper for each PTY it ends. In the app that is a windowless Electron, but the PTY host of a
// test runs in Node, which has no console to share, so Windows opens a window for each one.
// Requiring this hides them, also in every Node process started from here.

const childProcess = require('child_process');

const { fork } = childProcess;
childProcess.fork = (file, args, options) => fork(file, args, { windowsHide: true, ...options });

const self = `--require "${__filename.replaceAll('\\', '/')}"`;
const { NODE_OPTIONS = '' } = process.env;
if (!NODE_OPTIONS.includes(self)) process.env.NODE_OPTIONS = `${NODE_OPTIONS} ${self}`.trim();
