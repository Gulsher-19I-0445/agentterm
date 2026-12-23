#!/usr/bin/env node
// A scripted model that speaks the Anthropic Messages API, so the real Claude Code and Copilot CLI can be
// driven without an account. Usage: node mock-model.js [port, default 8765]. It listens on 127.0.0.1 only.
// The last prompt decides the answer: "write FILE TEXT", "run COMMAND" and "ask QUESTION" call a
// tool, "wait N" takes N seconds.

const http = require('http');

// The agents name the same tool and its fields differently. `input` holds both agents' fields, and only those the tool declares are sent.
const tool = (names, input) => tools => {
  const found = tools.find(t => names.includes(t.name));
  if (!found) return { type: 'text', text: 'No such tool.' };
  const fields = Object.entries(input).filter(([field]) => field in found.input_schema.properties);
  return { type: 'tool_use', id: `toolu_${Date.now()}`, name: found.name, input: Object.fromEntries(fields) };
};
const text = words => () => ({ type: 'text', text: words });

function answer(prompt) {
  const [, verb, rest] = /\b(write|run|ask|wait)\s+([^\n<]+)/.exec(prompt) || [];
  if (verb === 'write') {
    const [file, ...words] = rest.trim().split(' ');
    const content = `${words.join(' ')}\n`;
    return tool(['Write', 'create'], { file_path: file, content, path: file, file_text: content });
  }
  if (verb === 'run') return tool(['Bash', 'powershell', 'bash'], { command: rest.trim(), description: 'Run a command' });
  if (verb === 'ask') {
    const options = ['Red', 'Blue'].map(label => ({ label, description: label }));
    return tool(['AskUserQuestion', 'ask_user'], { questions: [{ question: rest, header: 'Choice', options, multiSelect: false }], question: rest, choices: ['Red', 'Blue'] });
  }
  return text(verb === 'wait' ? 'Waited.' : 'Understood.');
}

const partsOf = content => (typeof content === 'string' ? [{ type: 'text', text: content }] : content);

function reply({ messages, tools = [] }) {
  const parts = partsOf(messages.findLast(m => m.role === 'user').content);
  if (parts.some(p => p.type === 'tool_result')) return { block: text('Done.')(), seconds: 0 };
  const prompt = parts.filter(p => p.type === 'text' && !p.text.startsWith('<system-reminder>')).map(p => p.text).join('\n');
  return { block: answer(prompt)(tools), seconds: Number(/\bwait (\d+)/.exec(prompt)?.[1] || 0) };
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', chunk => { body += chunk; });
  req.on('end', async () => {
    const send = data => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify(data)); };
    if (req.url.includes('count_tokens')) return send({ input_tokens: 1200 });
    if (!req.url.includes('/messages')) { res.writeHead(404); return res.end('{}'); }
    const request = JSON.parse(body);
    const { block, seconds } = reply(request);
    console.log(`${request.model} ${JSON.stringify(block)}`);
    await new Promise(resolve => setTimeout(resolve, seconds * 1000));
    const usage = { input_tokens: 1200, cache_creation_input_tokens: 300, cache_read_input_tokens: 5000, output_tokens: 42 };
    const stop = block.type === 'tool_use' ? 'tool_use' : 'end_turn';
    const message = { id: `msg_${Date.now()}`, type: 'message', role: 'assistant', model: request.model, stop_sequence: null };
    if (!request.stream) return send({ ...message, content: [block], stop_reason: stop, usage });
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    const event = data => res.write(`event: ${data.type}\ndata: ${JSON.stringify(data)}\n\n`);
    event({ type: 'message_start', message: { ...message, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } });
    const isText = block.type === 'text';
    event({ type: 'content_block_start', index: 0, content_block: isText ? { type: 'text', text: '' } : { ...block, input: {} } });
    event({ type: 'content_block_delta', index: 0, delta: isText ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } });
    event({ type: 'content_block_stop', index: 0 });
    event({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
    event({ type: 'message_stop' });
    res.end();
  });
});
server.listen(Number(process.argv[2]) || 8765, '127.0.0.1', () => console.log('Ready'));
