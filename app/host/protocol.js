// Newline-delimited JSON, shared by the PTY host and the UI's client.

function encode(message) {
  return JSON.stringify(message) + '\n';
}

function onMessages(socket, handle) {
  let pending = '';
  socket.setEncoding('utf8');
  socket.on('data', chunk => {
    const lines = (pending + chunk).split('\n');
    pending = lines.pop();
    for (const line of lines) if (line) handle(JSON.parse(line));
  });
}

module.exports = { encode, onMessages };
