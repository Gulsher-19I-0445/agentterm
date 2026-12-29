'use strict';
/* HTML pages in the output panel. A page reaches the network only if the user allowed it for that page. */

const htmlPreview = (() => {
  let shown = null; // which page, and whether it may use the network

  // A new frame, because the old page must not run on while another one gets the network.
  function clear() {
    const frame = $('#frameHost').cloneNode();
    frame.removeAttribute('src');
    $('#frameHost').replaceWith(frame);
  }

  async function open(fileUrl, network) {
    const page = `${network} ${fileUrl}`;
    if (shown !== page) clear();
    shown = page;
    await api.setNetwork(network);
    if (shown === page) $('#frameHost').src = `${fileUrl}?t=${Date.now()}`;
  }

  function close() {
    if (!shown) return;
    shown = null;
    clear();
    api.setNetwork(false);
  }

  return { open, close };
})();
