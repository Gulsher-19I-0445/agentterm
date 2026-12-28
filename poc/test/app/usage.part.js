runPart(async () => {
  const s = await startSession({ agentId: 'claude', command: `node "${FAKE_AGENT}" claude talk`, folder: REPO, isolate: false, shellKind: 'powershell' });
  const meter = () => $('#statusRight [data-act="usage"]').textContent.trim();
  check('E4 no usage data is said to be not available', meter() === 'Usage not available', meter());
  $('#statusRight [data-act="usage"]').click();
  check('E4 also in the panel', /Claude Code.*not available/.test($('#usagePanel').textContent), $('#usagePanel').textContent);
  await until(() => /ready/.test(screen(s)));
  const usage = { input_tokens: 1200, cache_creation_input_tokens: 300, cache_read_input_tokens: 5000, output_tokens: 42 };
  const helper = await open(false);
  await prompt(helper);
  const entry = JSON.stringify({ type: 'assistant', message: { id: 'm1', model: 'claude-opus-5-6', usage } });
  type(helper, `Add-Content "$env:CLAUDE_CONFIG_DIR\\projects\\some-folder\\talk.jsonl" '${entry}'`);
  activate(s.info.id);
  check('E4 the status bar follows the transcript', await until(() => meter() === '6.5k tokens'), meter());
  const panel = $('#usagePanel').textContent;
  check('E4 each figure is shown with its source', ['6,500, of which 5,000 from the cache', '42', 'limit not available', 'talk.jsonl'].every(part => panel.includes(part)), panel);
  activate(helper.info.id);
  check('E4 the panel follows the session, and a shell has no meter', !$('#statusRight [data-act="usage"]') && !$('#usagePanel').textContent.includes('6,500'), $('#usagePanel').textContent);
  activate(s.info.id);
  const shown = meter();
  type(helper, `Add-Content "$env:CLAUDE_CONFIG_DIR\\projects\\some-folder\\talk.jsonl" '${entry.slice(0, 8)}'`);
  check('E4 a line that cannot be read removes the figures', shown === '6.5k tokens' && await until(() => meter() === 'Usage not available') && !$('#usagePanel').textContent.includes('6,500'), [shown, $('#usagePanel').textContent]);
})
