// Preloaded into the main process: reports URLs instead of opening the user's browser, and answers its message
// boxes with the first button.
const { dialog, shell } = require('electron');
dialog.showMessageBoxSync = (_win, { message }) => { console.log(`ASKED ${message}`); return 0; };
shell.openExternal = async url => { console.log(`OPENED ${url}`); };
