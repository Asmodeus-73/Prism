// Prism desktop bridge. Loaded before the app: it stands in for the claude.ai
// runtime (window.claude) with native equivalents where the desktop app has one.
//   downloads      -> the system save dialog
//   db, assets,    -> a sync folder the person picks (Fichier > Dossier de
//   user              synchronisation), kept in sync between computers by
//                     Syncthing, iCloud Drive or Dropbox
(() => {
  const T = window.__TAURI__;
  if (!T) return;
  const invoke = T.core.invoke;

  // Stored sync files are served by the app at this address (the web version
  // reads them from /_blob/; scripts/prepare.mjs points those reads here).
  window.PRISM_BLOB = T.core.convertFileSrc('', 'prismsync');

  // AI model files are not in the app: they are fetched the first time they are
  // needed and kept (src-tauri/src/models.rs). Their addresses carry the expected hash.
  const MODELS = window.PRISM_MODELS || {};
  window.PRISM_ASSET = (p) => {
    const h = MODELS[String(p).replace(/^\.\//, '')];
    return h ? T.core.convertFileSrc(`${h}/${String(p).replace(/^\.\//, '')}`, 'prismmodel') : null;
  };

  const toBytes = async (data) =>
    data instanceof Blob ? new Uint8Array(await data.arrayBuffer())
    : data instanceof Uint8Array ? data
    : data instanceof ArrayBuffer ? new Uint8Array(data)
    : new TextEncoder().encode(String(data));

  const fail = (message, code) => Object.assign(new Error(message), { code });

  // Same shape as the claude.ai "downloads" capability: save({filename, data}),
  // rejects with code "declined" when the person cancels the dialog.
  const downloads = {
    async save({ filename, data }) {
      const path = await invoke('save_file', await toBytes(data), {
        headers: { 'x-filename': encodeURIComponent(filename || 'photo') },
      });
      if (path == null) throw fail('Enregistrement annulé', 'declined');
      return { path };
    },
  };

  // ---- folder-backed document database (the subset of the claude.ai "db" API Prism uses) ----
  const docSnap = (id, data) => ({
    id,
    exists: data != null,
    data: () => (data == null ? undefined : structuredClone(data)),
  });

  const collections = new Map();
  function collection(path) {
    if (collections.has(path)) return collections.get(path);
    // Shared reviews only make sense on claude.ai: on the desktop the list stays empty.
    const readOnly = path === 'reviews';
    const cache = new Map(); // id -> {mtime, size, data}
    const subs = new Set();
    let timer = null;
    let running = Promise.resolve();

    const snapshot = () => {
      const docs = [...cache.entries()].map(([id, e]) => docSnap(id, e.data));
      return { docs, size: docs.length, empty: !docs.length };
    };
    // Reads only the documents whose file changed since the last look.
    const refresh = async () => {
      if (readOnly) return false;
      const list = await invoke('db_scan', { col: path });
      const seen = new Set();
      let changed = false;
      for (const s of list) {
        seen.add(s.id);
        const c = cache.get(s.id);
        if (c && c.mtime === s.mtime && c.size === s.size) continue;
        const text = await invoke('db_get', { col: path, id: s.id });
        let data;
        try { data = text == null ? null : JSON.parse(text); } catch (e) { continue; } // still syncing
        if (data == null) continue;
        cache.set(s.id, { mtime: s.mtime, size: s.size, data });
        changed = true;
      }
      for (const id of [...cache.keys()]) if (!seen.has(id)) { cache.delete(id); changed = true; }
      return changed;
    };
    const tick = () => (running = running.then(async () => {
      try {
        if (await refresh()) {
          const s = snapshot();
          subs.forEach((sub) => { try { sub.next(s); } catch (e) { console.error(e); } });
        }
      } catch (e) {
        subs.forEach((sub) => sub.error && sub.error(e));
      }
    }));

    const col = {
      doc(id) {
        return {
          id,
          async get() {
            if (readOnly) return docSnap(id, null);
            const text = await invoke('db_get', { col: path, id });
            return docSnap(id, text == null ? null : JSON.parse(text));
          },
          async set(data) {
            if (readOnly) throw fail('Indisponible dans l’application de bureau', 'unavailable');
            await invoke('db_set', { col: path, id, json: JSON.stringify(data) });
            await tick();
          },
          async update(part) {
            const cur = await this.get();
            await this.set({ ...(cur.exists ? cur.data() : {}), ...part });
          },
          async delete() {
            if (readOnly) return;
            await invoke('db_delete', { col: path, id });
            await tick();
          },
        };
      },
      onSnapshot(next, error) {
        const sub = { next, error };
        subs.add(sub);
        running = running.then(async () => {
          try { await refresh(); } catch (e) { error && error(e); }
          if (subs.has(sub)) next(snapshot());
        });
        // Another computer's changes arrive as files: look for them regularly.
        if (!timer && !readOnly) timer = setInterval(tick, 4000);
        return () => {
          subs.delete(sub);
          if (!subs.size && timer) { clearInterval(timer); timer = null; }
        };
      },
    };
    collections.set(path, col);
    return col;
  }
  const db = { collection };

  const assets = {
    async upload(data, opts = {}) {
      const type = opts.type || (data && data.type) || '';
      const id = await invoke('asset_put', await toBytes(data), { headers: { 'x-type': type } });
      return { id };
    },
    async delete(id) { await invoke('asset_delete', { id }); },
    async list() {
      const bytes = await invoke('asset_usage');
      return { usage: { bytes, maxBytes: Math.max(bytes * 2, 1e12) }, assets: [] };
    },
  };

  // The same id on every computer, so they all read the same projects.
  const user = {
    id: async () => 'desktop',
    isOwner: async () => false,
  };

  const syncFolder = invoke('sync_folder').catch(() => null);
  const caps = { downloads };
  const synced = { db, assets, user };

  window.claude = {
    use: async (name) => {
      if (caps[name]) return caps[name];
      if (synced[name] && (await syncFolder)) return synced[name];
      throw fail('Indisponible dans l’application de bureau', 'unavailable');
    },
  };

  // ---- Fichier > Dossier de synchronisation… ----
  async function syncDialog() {
    const folder = await invoke('sync_folder').catch(() => null);
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const body = folder
      ? `<p>Vos projets synchronisés sont enregistrés dans :</p><p><b>${esc(folder)}</b></p>
         <p class="muted">Pour les retrouver sur votre autre ordinateur, synchronisez ce dossier (Syncthing, iCloud Drive ou Dropbox) et choisissez-le aussi dans Prism sur l’autre ordinateur.</p>`
      : `<p>Choisissez un dossier que vous synchronisez entre vos ordinateurs (avec Syncthing, iCloud Drive ou Dropbox).</p>
         <p class="muted">Prism y enregistrera vos projets avec leurs calques. Choisissez le même dossier dans Prism sur l’autre ordinateur. Si un projet est ouvert sur les deux à la fois, Prism vous prévient, et ne remplace jamais une version par une autre.</p>`;
    const choose = async () => {
      const chosen = await invoke('sync_choose').catch((e) => { toast('Dossier impossible à utiliser : ' + e, 6000); return null; });
      if (chosen) location.reload();
    };
    const stop = async () => { await invoke('sync_stop'); location.reload(); };
    dialog({
      title: 'Dossier de synchronisation',
      body,
      // "Fermer" first: clicking outside the dialog runs the first button.
      buttons: [
        { label: 'Fermer' },
        ...(folder ? [{ label: 'Arrêter la synchronisation', onClick: () => { stop(); } }] : []),
        { label: folder ? 'Changer de dossier…' : 'Choisir un dossier…', primary: true, onClick: () => { choose(); } },
      ],
    });
  }

  // ---- Fichier > Prise de vue connectée… : photos opened as the camera app writes them ----
  const tether = { keep: true, queue: Promise.resolve() };
  T.event.listen('tether-photo', ({ payload }) => {
    tether.queue = tether.queue.then(async () => {
      try {
        // the look of the photo shown when the new one arrives carries over, as in a studio session
        const look = tether.keep && S.doc ? captureLook(false) : null;
        const bytes = new Uint8Array(await invoke('tether_read', { path: payload.path }));
        await openBlob(new File([bytes], payload.name));
        if (look && look.layers.length && S.doc && S.doc.name === payload.name) pasteLook(look);
        toast('Nouvelle photo : ' + payload.name);
      } catch (e) {
        toast('Photo reçue mais impossible à ouvrir (' + payload.name + ') : ' + (e.message || e), 6000);
      }
    });
  });
  async function tetherDialog() {
    const folder = await invoke('tether_folder').catch(() => null);
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const body = `${folder ? `<p>Prism ouvre chaque nouvelle photo qui arrive dans :</p><p><b>${esc(folder)}</b></p>` : `<p>Branchez l’appareil et lancez le logiciel de prise de vue de sa marque (EOS Utility, Nikon NX Tether, Imaging Edge, X Acquire…), réglé pour enregistrer sur l’ordinateur.</p><p>Choisissez ensuite le dossier où il enregistre : Prism ouvrira chaque photo dès qu’elle arrive.</p>`}
      <label class="row" style="gap:8px;display:flex;align-items:center;margin-top:8px"><input type="checkbox" id="tetherKeep" ${tether.keep ? 'checked' : ''}> Appliquer aux nouvelles photos les réglages de la photo affichée</label>`;
    const keep = () => { const c = document.getElementById('tetherKeep'); if (c) tether.keep = c.checked; };
    dialog({
      title: 'Prise de vue connectée',
      body,
      buttons: [
        { label: 'Fermer', onClick: keep },
        ...(folder ? [{ label: 'Arrêter', onClick: () => { keep(); invoke('tether_stop'); toast('Prise de vue connectée arrêtée'); } }] : []),
        { label: folder ? 'Changer de dossier…' : 'Choisir le dossier…', primary: true, onClick: () => {
          keep();
          invoke('tether_start').then((d) => { if (d) toast('En attente des photos dans ' + d, 5000); }, (e) => toast('Dossier impossible à surveiller : ' + e, 6000));
        } },
      ],
    });
  }

  addEventListener('DOMContentLoaded', () => {
    try {
      const items = MENU2.file.items;
      MENU2.file.items = () => {
        const a = items();
        a.push(SEP, MI('Prise de vue connectée…', { icon: 'open', fn: tetherDialog }), MI('Dossier de synchronisation…', { icon: 'cloud', fn: syncDialog }));
        return a;
      };
    } catch (e) {
      console.warn('menu', e);
    }
  });

  // ---- automatic updates: offered a few seconds after launch, like a game launcher ----
  async function checkUpdate(manual) {
    let found = null;
    try { found = await invoke('update_check'); } catch (e) {
      // The private beta (Prism Beta) has no update address: it is replaced by hand.
      if (manual) toast(/beta/.test(window.PRISM_VERSION || '') ? 'La bêta ne se met pas à jour toute seule : installe la suivante à la main.' : 'Impossible de vérifier les mises à jour : ' + e, 6000);
      return;
    }
    if (!found) { if (manual) toast('Prism est à jour.'); return; }
    const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    // The release notes are download instructions for the website, not a changelog: not shown here.
    const notes = '';
    const install = async () => {
      try { if (typeof flushSave === 'function') await flushSave(); } catch (e) {}
      busy(true, 'Installation de la mise à jour…', null);
      try { await invoke('update_install'); } catch (e) { busy(false); toast(String(e), 6000); }
    };
    dialog({
      title: found.version === found.current ? 'Mise à jour disponible' : 'Nouvelle version disponible',
      body: `<p>${found.version === found.current ? `Une version corrigée de Prism ${esc(found.version)} est disponible.` : `Prism ${esc(found.version)} est disponible (vous avez la ${esc(found.current)}).`}</p>${notes}
             <p class="muted">Votre travail est enregistré avant l’installation, puis Prism se relance tout seul.</p>`,
      buttons: [
        { label: 'Plus tard' },
        { label: 'Installer et relancer', primary: true, onClick: () => { install(); } },
      ],
    });
  }
  addEventListener('load', () => setTimeout(() => checkUpdate(false), 5000));

  addEventListener('DOMContentLoaded', () => {
    try {
      const items = MENU2.help.items;
      MENU2.help.items = () => {
        const a = items();
        a.push(SEP, MI('Rechercher une mise à jour…', { fn: () => checkUpdate(true) }));
        return a;
      };
    } catch (e) {
      console.warn('menu', e);
    }
  });

  // ---- space left on the memory card a photo was picked from (src-tauri/src/carte.rs) ----
  // Shown once when photos are picked or dropped from a card, then kept in the status bar
  // and read again every 20 s, until the card is ejected.
  const carte = { mount: null, timer: 0, asked: 0 };
  const en = () => document.documentElement.lang === 'en';
  const size = (b) => {
    const go = b >= 1e9;
    const n = new Intl.NumberFormat(en() ? 'en' : 'fr-FR', { maximumFractionDigits: go && b < 1e11 ? 1 : 0 }).format(b / (go ? 1e9 : 1e6));
    return n + (en() ? (go ? ' GB' : ' MB') : (go ? ' Go' : ' Mo'));
  };
  const carteLong = (v) => en() ? `Free space on “${v.name}”: ${size(v.free)} of ${size(v.total)}` : `Espace libre sur « ${v.name} » : ${size(v.free)} sur ${size(v.total)}`;
  function carteShow(v) {
    let el = document.getElementById('stCarte');
    if (!v) { if (el) el.remove(); return; }
    if (!el) {
      const doc = document.getElementById('stDoc');
      if (!doc) return;
      el = document.createElement('div');
      el.id = 'stCarte';
      el.className = 'st-doc';
      doc.after(el);
    }
    el.textContent = `${v.name} · ${size(v.free)} ${en() ? 'free' : 'libres'}`;
    el.dataset.tip = carteLong(v);
    // under 10 % left: the text turns to the warning colour
    el.style.color = v.free < v.total / 10 ? 'var(--warn)' : '';
  }
  function carteWatch(v) {
    clearInterval(carte.timer);
    carte.mount = v ? v.mount : null;
    carteShow(v);
    if (!v) return;
    carte.timer = setInterval(async () => {
      const now = await invoke('carte_volume', { mount: carte.mount }).catch(() => null);
      if (!now) carteWatch(null);
      else carteShow(now);
    }, 20000);
  }
  async function cartePicked(list) {
    const files = [...(list || [])].slice(0, 5).map((f) => ({ name: f.name, size: f.size, modified: f.lastModified || null }));
    if (!files.length) return;
    const ask = ++carte.asked;
    const v = await invoke('carte_espace', { files }).catch(() => null);
    if (ask !== carte.asked) return; // a newer pick answered first
    if (!v) return; // not on a card: the last card stays shown while it is plugged in
    noteToasts();
    carte.note = { text: carteLong(v), until: Date.now() + 6000 };
    toast(carte.note.text, 5000);
    carteWatch(v);
  }
  // Opening or importing shows its own message ("Photo ouverte", photos added...): during the
  // next seconds, the space of the card is added under it instead of being replaced.
  function noteToasts() {
    if (carte.wrapped || typeof window.toast !== 'function') return;
    carte.wrapped = true;
    const show = window.toast;
    window.toast = function (msg, ms) {
      const n = carte.note;
      const add = n && Date.now() < n.until && msg !== n.text;
      const r = show.call(this, msg, add ? Math.max(ms || 0, 5000) : ms);
      const t = document.getElementById('toast');
      if (add && t) {
        const line = document.createElement('div');
        line.style.cssText = 'opacity:.8;font-size:.92em;margin-top:2px';
        line.textContent = n.text;
        t.appendChild(line);
      }
      return r;
    };
  }
  // Many pickers are inputs made on the fly and never added to the page: their change event
  // does not reach the document, so each file input is watched when it opens.
  // Capture phase: the files are read before the page's own handler empties the input.
  const watched = new WeakSet(), done = new WeakSet();
  const onChange = (e) => {
    const t = e.target;
    if (done.has(e) || !(t instanceof HTMLInputElement) || t.type !== 'file' || !t.files || !t.files.length) return;
    done.add(e);
    cartePicked(t.files);
  };
  document.addEventListener('change', onChange, true);
  const watch = (t) => {
    if (watched.has(t)) return;
    watched.add(t);
    t.addEventListener('change', onChange, true);
  };
  const click = HTMLInputElement.prototype.click;
  HTMLInputElement.prototype.click = function () {
    if (this.type === 'file') watch(this);
    return click.apply(this, arguments);
  };
  document.addEventListener('click', (e) => { if (e.target instanceof HTMLInputElement && e.target.type === 'file') watch(e.target); }, true);
  document.addEventListener('drop', (e) => { if (e.dataTransfer && e.dataTransfer.files.length) cartePicked(e.dataTransfer.files); }, true);

  window.PRISM_DESKTOP = { invoke, syncDialog, checkUpdate };
})();
