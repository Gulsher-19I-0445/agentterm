runPart(async () => {
  check('shells offered', state.shells.length >= 2, state.shells);
  const a = await open(false);
  await prompt(a);
  await until(() => a.status === 'idle');
  check('A1 idle, branch and count shown', /Idle.*main.*0 changes/.test(row(a)), row(a));

  type(a, '1..12 | % { "tick $_"; sleep -m 200 }');
  let ms = await until(() => /Working/.test(row(a)));
  check('A1 working within 2 s', ms && ms < 2000, ms);
  await until(() => a.status === 'idle');

  type(a, 'sleep 1; [Console]::Write([char]7)');
  await sleep(1000);
  ms = await until(() => /Needs you/.test(row(a)));
  check('A2 bell shows Needs you within 2 s', ms && ms < 2000, ms);
  type(a, '');
  check('A2 answering clears it', await until(() => a.status === 'idle'), a.status);
  type(a, '$x = Read-Host "Overwrite? [y/n]"');
  check('A2 prompt shows Needs you', await until(() => a.status === 'needs-you', 3000), a.status);
  type(a, 'y');
  check('A2 answered prompt clears', await until(() => a.status === 'idle'), a.status);

  type(a, 'exit 3');
  check('A1 non-zero exit is Error', await until(() => /Error/.test(row(a))), row(a));
})
