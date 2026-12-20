/* UI helpers: modal dialogs, toasts, form fields, file picking. */
(function (App) {
  const u = App.util;
  let toastTimer;

  const ui = {
    toast(msg) {
      const el = document.getElementById('toast');
      el.textContent = msg;
      el.classList.add('show');
      clearTimeout(toastTimer);
      toastTimer = setTimeout(() => el.classList.remove('show'), 3600);
    },

    /**
     * Open a form dialog. onSubmit(formData, form) may return false to keep it open.
     * extra: [{ label, cls, onClick(form) }] buttons on the left of the footer.
     */
    modal({ title, body, submitLabel = 'Save', onSubmit, extra = [], wide = false, onOpen }) {
      const dlg = document.getElementById('modal');
      dlg.className = wide ? 'wide' : '';
      dlg.innerHTML = `<form class="modal-form" novalidate>
        <header><h2>${u.esc(title)}</h2><button type="button" class="icon-btn" data-close aria-label="Close">&times;</button></header>
        <div class="modal-body">${body}</div>
        <footer>${extra.map((b, i) => `<button type="button" class="btn ${b.cls || ''}" data-extra="${i}">${u.esc(b.label)}</button>`).join('')}
          <span class="spacer"></span>
          <button type="button" class="btn" data-close>Cancel</button>
          ${onSubmit ? `<button type="submit" class="btn primary">${u.esc(submitLabel)}</button>` : ''}
        </footer></form>`;
      const form = dlg.querySelector('form');
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        try {
          const r = await onSubmit(new FormData(form), form);
          if (r !== false) dlg.close();
        } catch (err) {
          console.error(err);
          ui.toast(err.message || 'Something went wrong');
        }
      });
      dlg.querySelectorAll('[data-close]').forEach((b) => b.addEventListener('click', () => dlg.close()));
      dlg.querySelectorAll('[data-extra]').forEach((b) => b.addEventListener('click', async () => {
        const r = await extra[Number(b.dataset.extra)].onClick(form);
        if (r !== false) dlg.close();
      }));
      dlg.showModal();
      const firstInput = form.querySelector('.modal-body input, .modal-body select, .modal-body textarea');
      if (firstInput) firstInput.focus();
      if (onOpen) onOpen(form);
      return form;
    },

    confirm: (msg) => window.confirm(msg),

    field(label, inputHtml, cls = '') {
      return `<label class="field ${cls}"><span>${u.esc(label)}</span>${inputHtml}</label>`;
    },

    shoeOptions(selectedId, { includeRetired = false } = {}) {
      const shoes = App.state.shoes.filter((s) => includeRetired || !s.retired || s.id === selectedId);
      return `<option value="">No shoe</option>` + shoes.map((s) =>
        `<option value="${s.id}" ${s.id === selectedId ? 'selected' : ''}>${u.esc(App.shoes.label(s))}${s.retired ? ' (retired)' : ''}</option>`).join('');
    },

    pickFiles(accept, multiple = true) {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.accept = accept;
        input.multiple = multiple;
        input.addEventListener('change', () => resolve(Array.from(input.files || [])));
        input.click();
      });
    },

    /** Pick a whole folder (and its subfolders). Works in Chrome, Edge, Firefox and Safari. */
    pickFolder() {
      return new Promise((resolve) => {
        const input = document.createElement('input');
        input.type = 'file';
        input.webkitdirectory = true;
        input.multiple = true;
        input.addEventListener('change', () => resolve(Array.from(input.files || [])));
        input.click();
      });
    },

    /** Import files with progress messages, then refresh the page. */
    async importBatch(files) {
      const usable = files.filter((f) => App.importers.isImportable(f.name));
      if (!usable.length) {
        if (files.length) ui.toast('No .fit, .tcx, .gpx or .zip files found there');
        return;
      }
      ui.toast(`Importing ${usable.length} file${usable.length > 1 ? 's' : ''}…`);
      await App.importers.importFiles(usable, {
        onProgress: (done, total) => ui.toast(`Importing… ${done} of ${total} files`),
      });
      App.refresh();
    },

    /** "Import runs" chooser: a whole folder, or one or more files. */
    importDialog() {
      ui.modal({
        title: 'Import runs',
        body: `<div class="list">
            <div class="list-item only-desktop"><div class="li-main"><div class="li-title">A whole folder</div>
              <div class="li-sub">Imports every .fit, .tcx, .gpx and .zip file in a folder and its subfolders, like your <b>coros-exports</b> folder.</div></div>
              <button type="button" class="btn primary" data-pick="folder">Choose folder…</button></div>
            <div class="list-item"><div class="li-main"><div class="li-title">Files</div>
              <div class="li-sub"><span class="only-desktop">One or more files. In the file window, press <span class="kbd">Ctrl</span>+<span class="kbd">A</span> to select them all, or hold <span class="kbd">Ctrl</span> and click.</span><span class="only-touch">One or more .fit, .tcx, .gpx or .zip files, for example from the Files app or a download.</span></div></div>
              <button type="button" class="btn" data-pick="files">Choose files…</button></div>
          </div>
          <p class="hint mt-12 only-desktop">You can also drag files, a .zip, or a whole folder anywhere onto Running HQ. Runs already in your log are skipped.</p>`,
        onOpen(form) {
          form.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', async () => {
            const pick = b.dataset.pick === 'folder' ? ui.pickFolder() : ui.pickFiles(App.pwa.importAccept());
            document.getElementById('modal').close();
            const files = await pick;
            if (files.length) await ui.importBatch(files);
          }));
        },
      });
    },

    /**
     * Save text to a file the user picks (folder and name) in Chrome/Edge.
     * Other browsers fall back to a normal download. Returns the saved file name,
     * or null if the user cancelled.
     */
    async saveFile(suggestedName, text, { description = 'File', mime = 'application/json', ext = '.json', id = 'running-hq-save' } = {}) {
      if ('showSaveFilePicker' in window) {
        let handle;
        try {
          handle = await window.showSaveFilePicker({ id, suggestedName, startIn: 'documents', types: [{ description, accept: { [mime]: [ext] } }] });
        } catch (e) {
          if (e.name === 'AbortError') return null;
          throw e;
        }
        const w = await handle.createWritable();
        await w.write(text);
        await w.close();
        return handle.name;
      }
      ui.download(suggestedName, text, mime);
      return suggestedName;
    },

    download(filename, text, type = 'application/json') {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(new Blob([text], { type }));
      a.download = filename;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    },

    typeTag(type, label) {
      const t = App.plan.TYPES[type] || App.plan.TYPES.easy;
      return `<span class="tag t-${type}">${u.esc(label || t.label)}</span>`;
    },

    progress(pct, cls = '') {
      return `<div class="progress ${cls}"><div style="width:${u.clamp(pct, 0, 100).toFixed(1)}%"></div></div>`;
    },
  };

  App.ui = ui;
})(window.App);
