runPart(async () => {
  const a = await open(false);
  await prompt(a);
  type(a, 'Set-Content src\\new.js "const n = 1;"');
  await until(() => a.changes.length === 1);
  // ---- clickable paths, by mouse ----
  async function clickText(text, ctrl) {
    const buffer = a.term.buffer.active;
    let y = buffer.length - 1;
    while (y >= 0 && !buffer.getLine(y).translateToString(true).startsWith(text)) y--;
    const box = a.pane.querySelector('.xterm-screen').getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, view: window, ctrlKey: ctrl, button: 0,
      clientX: box.left + (box.width / a.term.cols) * 3.5, clientY: box.top + (box.height / a.term.rows) * (y - buffer.viewportY + 0.5) };
    const el = document.elementFromPoint(at.clientX, at.clientY);
    el.dispatchEvent(new MouseEvent('mousemove', { ...at, clientY: at.clientY - box.height / a.term.rows })); await sleep(150);
    el.dispatchEvent(new MouseEvent('mousemove', at)); await sleep(400);
    el.dispatchEvent(new MouseEvent('mousedown', at)); el.dispatchEvent(new MouseEvent('mouseup', at)); await sleep(400);
  }
  type(a, 'cls; "src/app.js:2:1"; "docs\\plan.md"; "page.html"; "https://example.com/from-terminal"; "src/new.js"');
  await until(() => /^src\/new\.js/m.test(screen(a)));
  await sleep(500);
  state.follow = false; // a late change event must not open tabs here
  a.activeTab = null; a.openTabs = [];
  await clickText('src/app.js', false);
  check('B2 a plain click does nothing', a.activeTab === null, a.activeTab);
  await clickText('src/app.js', true);
  check('B2 unchanged code opens read-only at the line', await until(() => fileEditor && fileEditor.getPosition().lineNumber === 2) && a.openTabs[0].view === 'file', a.openTabs);
  await clickText('src/new.js', true);
  check('B2 changed code opens as a diff', await until(() => a.activeTab === 'src/new.js' && $('#diffHost').classList.contains('active')) && a.openTabs[1].view === 'diff', a.openTabs);
  await clickText('page.html', true);
  check('B2 HTML opens as a preview', await until(() => a.activeTab === 'page.html' && $('#frameHost').classList.contains('active')), a.openTabs);
  await clickText('https://example.com', true);
  console.log('EXPECT-OPENED https://example.com/from-terminal');
  await clickText('docs\\plan.md', true);
  check('B2 markdown opens as a preview', await until(() => a.activeTab === 'docs/plan.md' && $('#mdHost').classList.contains('active')), a.openTabs);

  // ---- markdown ----
  const md = $('#mdBody');
  await until(() => md.querySelector('.mermaid-diagram'));
  check('B3 table', md.querySelectorAll('table td').length === 2);
  check('B3 task list', md.querySelectorAll('.task-item input').length === 2 && md.querySelectorAll('.task-item input:checked').length === 1);
  const diagram = md.querySelector('.mermaid-diagram');
  check('B3 mermaid draws', diagram && await until(() => diagram.complete && diagram.naturalWidth > 50, 3000), diagram && diagram.naturalWidth);
  check('B3 broken mermaid says why', /Mermaid: .*line 2/.test(md.querySelector('.diagram-error')?.textContent), md.querySelector('.diagram-error')?.textContent);
  const colours = new Set([...md.querySelectorAll('code.language-js span')].map(e => getComputedStyle(e).color));
  check('B3 code is highlighted', colours.size >= 3, [...colours]);
  const logo = md.querySelector('img[alt=logo]');
  check('B3 relative image loads', logo && await until(() => logo.complete && logo.naturalWidth === 1, 3000), logo && logo.src);
  check('B3 network images become links', [...md.querySelectorAll('img')].every(i => /^(data:|file:\/\/\/[A-Z]:)/.test(i.src)) && md.textContent.includes('[image: share]') && md.textContent.includes('[image: share2]'), [...md.querySelectorAll('img')].map(i => i.src.slice(0, 80)));
  check('B3 untrusted HTML is inert', !window.__pwned && !md.querySelector('script,[data-close],[style],[onerror]') && document.querySelectorAll('#outEmpty').length === 1);
  const items = [...document.querySelectorAll('.outline-item')];
  check('B3 outline', items.length === 3 && new Set(items.map(i => i.dataset.heading)).size === 3, items.map(i => i.textContent));
  md.style.flex = 'none'; md.style.height = '200px';
  items[2].click();
  check('B3 outline navigates', md.scrollTop > 50, md.scrollTop);
  md.scrollTop = 0; md.querySelector('a[href^="#"]').click();
  check('B3 heading link navigates', md.scrollTop > 50, md.scrollTop);
  md.style.flex = ''; md.style.height = ''; md.scrollTop = 0;
  md.querySelector('h1').click();
  await sleep(300);
  check('B3 clicking the text keeps the preview', $('#mdHost').classList.contains('active') && /plan\.md\s*\(preview\)/.test($('#outTabs .tab.active').textContent), $('#outTabs').textContent);
  md.querySelector('a[href^="https://example.com"]').click();
  console.log('EXPECT-OPENED https://example.com');
  md.querySelector('a[href="../src/app.js"]').click();
  check('B3 relative link opens the file, not the window', await until(() => a.activeTab === 'src/app.js'), location.href);

  openOutput('docs/plan.md', 'preview');
  await sleep(1200);
})
