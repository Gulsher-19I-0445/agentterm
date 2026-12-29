runPart(async () => {
  const a = await open(false);
  await prompt(a);
  state.follow = false;
  const disk = async () => (await api.getFile(a.info.id, 'docs/plan.md')).modified;
  const editor = () => monaco.editor.getEditors().find(e => $('#mdEditor').contains(e.getDomNode()));
  const typeText = text => { editor().setPosition({ lineNumber: 1, column: 1 }); editor().trigger('keyboard', 'type', { text }); };
  const save = () => runCommand('saveEdits');
  let asked = [];
  let answer = false;
  window.confirm = text => { asked.push(text); return answer; };

  openOutput('docs/plan.md', 'preview');
  await until(() => $('#outActions [data-act="edit"]') && $('#mdBody h1'));
  $('#outActions [data-act="edit"]').click();
  check('B7 the editor opens beside the preview', await until(() => editor() && $('#editHost').getBoundingClientRect().right <= $('#mdHost').getBoundingClientRect().left + 1 && $('#mdBody h1')), $('#outBody').className);
  const before = await disk();
  typeText('# Typed heading\n\n');
  check('B7 the preview follows the typing', await until(() => /Typed heading/.test($('#mdBody h1').textContent)), $('#mdBody').textContent.slice(0, 80));
  check('B7 nothing is written until saving', await disk() === before && Boolean($('#outTabs .unsaved')));
  save();
  check('B7 saving writes the file', await until(async () => (await disk()).startsWith('# Typed heading')) && await until(() => !$('#outTabs .unsaved')) && !asked.length, [asked, (await disk()).slice(0, 60)]);

  const { html } = await markdownPreview.render('\uFEFF# First', { fileUrl: 'file:///C:/x.md', monaco });
  check('B7 a byte-order mark does not hide the first heading', /<h1/.test(html), html);

  type(a, "Add-Content docs\\plan.md 'By the agent'");
  check('B7 without edits, the editor follows the file', await until(() => editor().getValue().includes('By the agent')), editor().getValue().slice(-60));
  typeText('Mine. ');
  // Something may still have the file open after the change before.
  type(a, "while ($true) { try { Add-Content docs\\plan.md 'Agent again' -ErrorAction Stop; break } catch { Start-Sleep -Milliseconds 100 } }");
  check('B7 a change under unsaved edits is announced', await until(() => !$('#mdConflict').hidden) && editor().getValue().startsWith('Mine. '), editor().getValue().slice(0, 40));
  save();
  await until(() => asked.length);
  check('B7 saving over it asks, and No keeps both', /changed on disk/.test(asked[0]) && !(await disk()).startsWith('Mine') && editor().getValue().startsWith('Mine. '), asked);
  answer = true;
  save();
  check('B7 Yes overwrites', await until(async () => (await disk()).startsWith('Mine. ')) && !(await disk()).includes('Agent again') && await until(() => $('#mdConflict').hidden), (await disk()).slice(-60));

  typeText('Lost? ');
  answer = false;
  asked = [];
  closeOutput('docs/plan.md');
  await closeSession(a.info.id);
  check('B7 closing the tab or session asks about unsaved edits', asked.length === 2 && state.sessions.size === 1 && a.openTabs.length === 1, asked);
  runCommand('discardEdits');
  check('B7 discarding brings back the file', await until(() => editor().getValue().startsWith('Mine. ')), editor().getValue().slice(0, 40));
  typeText('Left. '); // the window closes with unsaved edits
  await until(() => $('#outTabs .unsaved'));
  console.log('EXPECT-ASKED Some documents have unsaved edits.');
})
