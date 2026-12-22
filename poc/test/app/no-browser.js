// Preloaded into the main process: reports URLs instead of opening the user's browser.
const { shell } = require('electron');
shell.openExternal = async url => { console.log(`OPENED ${url}`); };
