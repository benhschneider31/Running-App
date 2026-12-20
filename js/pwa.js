/* Installable app: offline support (service worker), the install button,
   and the phone tab bar's "More" menu. */
(function (App) {
  const ua = navigator.userAgent;
  const isIOS = /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isAndroid = /Android/.test(ua);
  const isStandalone = () => window.matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  let installEvent = null;

  /* ---------- offline ---------- */
  const canOffline = 'serviceWorker' in navigator && (location.protocol === 'https:' || ['localhost', '127.0.0.1'].includes(location.hostname));
  if (canOffline) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch((e) => console.warn('Offline support unavailable:', e));
    });
  }

  /* ---------- install ---------- */
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault(); // show our own button in Settings instead of the browser's mini bar
    installEvent = e;
    if (location.hash === '#/settings') App.refresh?.();
  });
  window.addEventListener('appinstalled', () => {
    installEvent = null;
    App.ui?.toast('Running HQ is installed');
    if (location.hash === '#/settings') App.refresh?.();
  });

  async function promptInstall() {
    if (!installEvent) return false;
    installEvent.prompt();
    const { outcome } = await installEvent.userChoice;
    installEvent = null;
    return outcome === 'accepted';
  }

  /* ---------- "More" menu in the phone tab bar ---------- */
  function setupMore() {
    const btn = document.getElementById('more-btn');
    const sheet = document.getElementById('more-sheet');
    if (!btn || !sheet) return;
    const set = (open) => { sheet.hidden = !open; btn.setAttribute('aria-expanded', String(open)); };
    btn.addEventListener('click', () => set(sheet.hidden));
    sheet.addEventListener('click', (e) => { if (e.target.closest('[data-close], a')) set(false); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') set(false); });
    window.addEventListener('hashchange', () => set(false));
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', setupMore);
  else setupMore();

  App.pwa = {
    isIOS, isAndroid, isStandalone, canOffline,
    canPrompt: () => !!installEvent,
    promptInstall,
    /** Phone file pickers grey out files they don't recognise (like .fit), so don't filter there. */
    importAccept: () => (isIOS || isAndroid ? '' : App.importers.ACCEPT),
  };
})(window.App);
