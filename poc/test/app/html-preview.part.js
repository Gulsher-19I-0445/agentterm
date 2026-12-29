runPart(async () => {
  const a = await open(false);
  await prompt(a);
  state.follow = false;
  let reports = [];
  window.addEventListener('message', e => reports.push(e.data));
  const report = async page => { await until(() => reports.some(r => r.page === page), 25000); const found = reports.find(r => r.page === page); reports = []; return found; };
  const button = act => document.querySelector(`#outActions [data-act="${act}"]`);

  // Reaching the network from blocked.html fails the run: see run.js.
  openOutput('blocked.html', 'preview');
  let page = await report('blocked.html');
  check('a page an agent wrote runs, but cannot reach the network', page?.fetched === 'rejected' && page.called === 'yes', page);

  openOutput('allowed.html', 'preview');
  page = await report('allowed.html');
  check('another page is blocked too, until the user allows it', page?.fetched === 'rejected' && button('allowNetwork') && !button('blockNetwork'), page);
  button('allowNetwork').click();
  page = await report('allowed.html');
  check('the button allows it', page?.fetched === 'fulfilled' && await until(() => button('blockNetwork')), page);
  for (const way of ['/image', '/script', '/frame', '/image-in-frame', '/beacon', '/socket', '/worker', '/fetch', 'a call']) console.log(`EXPECT-REACHED ${way}`);

  openOutput('blocked.html', 'preview');
  page = await report('blocked.html');
  check('allowing one page does not allow the next', page?.fetched === 'rejected' && button('allowNetwork'), page);
  openOutput('allowed.html', 'preview');
  page = await report('allowed.html');
  check('the allowed page stays allowed while its tab is open', page?.fetched === 'fulfilled', page);
  button('blockNetwork').click();
  page = await report('allowed.html');
  check('and can be blocked again', page?.fetched === 'rejected', page);

  button('allowNetwork').click();
  await report('allowed.html');
  document.querySelector('#outTabs .tab.active [data-close-out]').click();
  check('closing the tab removes the page', await until(() => a.activeTab !== 'allowed.html' && !$('#frameHost').src.includes('allowed')), $('#frameHost').src);
  openOutput('allowed.html', 'preview');
  page = await report('allowed.html');
  check('and it is blocked when opened again', page?.fetched === 'rejected', page);
});
