/* App shell: routing, navigation, global drag-and-drop import. */
(function (App) {
  const routes = [
    [/^\/?$/, 'dashboard', 'dashboard'],
    [/^\/week$/, 'week', 'week'],
    [/^\/week\/(\d{4}-\d{2}-\d{2})$/, 'week', 'week'],
    [/^\/runs$/, 'runs', 'runs'],
    [/^\/runs\/([\w-]+)$/, 'run', 'runs'],
    [/^\/mileage$/, 'mileage', 'mileage'],
    [/^\/performance$/, 'performance', 'performance'],
    [/^\/plan$/, 'plan', 'plan'],
    [/^\/plan\/([\w-]+)$/, 'plan', 'plan'],
    [/^\/races$/, 'races', 'races'],
    [/^\/shoes$/, 'shoes', 'shoes'],
    [/^\/shoes\/([\w-]+)$/, 'shoe', 'shoes'],
    [/^\/settings$/, 'settings', 'settings'],
  ];
  let lastPath = null;

  async function render() {
    const path = location.hash.replace(/^#/, '') || '/';
    if (!path.startsWith('/')) return; // in-page anchors
    let view = 'dashboard', nav = 'dashboard', params = [];
    for (const [re, v, n] of routes) {
      const m = path.match(re);
      if (m) { view = v; nav = n; params = m.slice(1); break; }
    }
    document.querySelectorAll('[data-route]').forEach((a) => a.classList.toggle('active', a.dataset.route === nav));
    const more = document.getElementById('more-btn');
    if (more) more.classList.toggle('active', !!document.querySelector(`#more-sheet [data-route="${nav}"]`));
    const root = document.getElementById('view');
    const scroll = path === lastPath ? window.scrollY : 0;
    try {
      await App.views[view](root, ...params);
    } catch (e) {
      console.error(e);
      root.innerHTML = `<div class="card"><h2>Something went wrong</h2><p class="muted mt-8">${App.util.esc(e.message)}</p></div>`;
    }
    if (App.backup) App.backup.updateBanner();
    if (App.cloud) App.cloud.updateBanner();
    window.scrollTo(0, scroll);
    lastPath = path;
  }
  App.refresh = render;

  /* drag & drop import anywhere on the page */
  function setupDrop() {
    const zone = document.getElementById('dropzone');
    let depth = 0;
    const hasFiles = (e) => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
    window.addEventListener('dragenter', (e) => { if (!hasFiles(e)) return; depth++; zone.classList.add('show'); });
    window.addEventListener('dragleave', () => { depth = Math.max(0, depth - 1); if (!depth) zone.classList.remove('show'); });
    window.addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
    window.addEventListener('drop', async (e) => {
      if (!hasFiles(e)) return;
      e.preventDefault();
      depth = 0; zone.classList.remove('show');
      const pending = App.importers.droppedFiles(e.dataTransfer); // read folders before the event ends
      try {
        await App.ui.importBatch(await pending);
      } catch (err) {
        console.error(err);
        App.ui.toast("Couldn't read what was dropped. Try Import runs → Choose folder.");
      }
    });
  }

  async function start() {
    try {
      await App.store.init();
    } catch (e) {
      document.getElementById('view').innerHTML = `<div class="card"><h2>Couldn't open local storage</h2><p class="muted mt-8">${App.util.esc(e.message)}. Private/incognito windows may block it.</p></div>`;
      return;
    }
    setupDrop();
    window.addEventListener('hashchange', render);
    await App.backup.init();
    await App.cloud.init();
    await render();
    App.importers.autoSync();
    document.addEventListener('visibilitychange', () => { if (!document.hidden) App.importers.autoSync(); });
  }
  start();
})(window.App);
