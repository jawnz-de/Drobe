// Gemerkt: im eigenen Profil die Teile und Outfits anderer, die du mit „Merken“ gespeichert hast (Teil der App, Reihenfolge siehe index.html)
// Wie bei Pinterest: oben die Ordner („Alle“ und eigene, frei benannte), darin die gemerkten Teile und Outfits.
// Jedes Gemerkte liegt in höchstens einem Ordner; mit dem Ordner-Knopf auf der Karte schiebst du es woanders hin.
const saved = {
  kind: 'items', token: 0,
  board: null,   // null = Übersicht der Ordner, 'all' = alles Gemerkte, sonst die Nummer eines Ordners
  list: [], urls: {}, boards: [], map: {}, boardsOk: false,
  offline: false, // true: ohne Netz, es zeigt sich der letzte Stand vom Gerät
};
const sEl = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
const savedKey = (rec) => (rec.outfit ? 'o:' : 'i:') + rec.username + '/' + rec.id;
const FOLDER_IC = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M3 7.5A1.5 1.5 0 0 1 4.5 6h4.6l2 2h8.4A1.5 1.5 0 0 1 21 9.5v8a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';

async function loadBoards() {
  const { data, error } = await Cloud.client().rpc('my_boards');
  if (error) throw error;
  saved.boards = (data && data.boards) || [];
  saved.map = (data && data.map) || {};
  saved.boardsOk = true;
}
const boardName = (id) => { const b = saved.boards.find((x) => x.id === id); return b ? b.name : ''; };
const inBoard = (id) => (id === 'all' ? saved.list : saved.list.filter((r) => saved.map[savedKey(r)] === id));

/* ---------- Offline: letzter Stand von „Gemerkt“ samt Vorschaubildern bleibt auf dem Gerät ---------- */
// Die Liste steht im localStorage, die Bilder in einer eigenen kleinen Datenbank („jawnz-saved“). Beim Abmelden wird beides gelöscht.
const SavedStore = (() => {
  const KEY = 'jawnz-saved-offline';
  let dbp = null, shown = [];
  const open = () => dbp || (dbp = new Promise((resolve, reject) => {
    const r = indexedDB.open('jawnz-saved', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('pics');
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => { dbp = null; reject(r.error); };
  }));
  const run = async (mode, fn) => {
    const d = await open();
    return new Promise((resolve, reject) => {
      const t = d.transaction('pics', mode), q = fn(t.objectStore('pics'));
      t.oncomplete = () => resolve(q && q.result);
      t.onerror = t.onabort = () => reject(t.error);
    });
  };
  const me = () => (Cloud.user() && Cloud.user().id) || '';
  let busy = null;
  function save(list, boards, map, boardsOk, urls) {
    if (!me()) return;
    try { localStorage.setItem(KEY, JSON.stringify({ me: me(), list, boards, map, boardsOk, at: Date.now() })); } catch (e) { console.error(e); }
    if (!busy) busy = keepPics(list.map((r) => r.path), urls).catch((e) => console.error(e)).finally(() => { busy = null; });
    return busy;
  }
  // Fehlende Vorschaubilder holen, nicht mehr gemerkte löschen; nur Bilder, die sich wirklich öffnen lassen
  async function keepPics(paths, urls) {
    const want = new Set(paths), have = new Set(await run('readonly', (s) => s.getAllKeys()));
    for (const k of have) if (!want.has(k)) await run('readwrite', (s) => s.delete(k));
    for (const p of want) {
      if (have.has(p) || !urls[p] || !/^https?:/.test(urls[p])) continue;
      try {
        const r = await fetch(urls[p]);
        if (!r.ok) continue;
        const b = await r.blob();
        if (await imgDecodes(b)) await run('readwrite', (s) => s.put(b, p));
      } catch (e) { /* nächstes Mal */ }
    }
  }
  async function load() {
    let snap = null;
    try { snap = JSON.parse(localStorage.getItem(KEY)); } catch (e) { /* kein Stand */ }
    if (!snap || !snap.me || snap.me !== me() || !Array.isArray(snap.list)) return null;
    shown.forEach((u) => URL.revokeObjectURL(u));
    shown = [];
    const urls = {};
    try {
      for (const r of snap.list) {
        const b = await run('readonly', (s) => s.get(r.path));
        if (b) { urls[r.path] = URL.createObjectURL(b); shown.push(urls[r.path]); }
      }
    } catch (e) { console.error(e); }
    return { ...snap, urls };
  }
  async function clear() {
    try { localStorage.removeItem(KEY); } catch (e) { /* egal */ }
    try { await run('readwrite', (s) => s.clear()); } catch (e) { /* egal */ }
  }
  return { save, load, clear, wait: () => busy };
})();

// Lädt alles neu (fresh) oder zeichnet nur mit dem letzten Stand neu, etwa nach dem Verschieben
async function renderSaved(fresh = true) {
  if (state.view !== 'saved') return; // wird nur beim Öffnen des Reiters geladen
  const grid = $('savedGrid'), empty = $('savedEmpty'), boards = $('savedBoards');
  // Computer: schon einmal geladen, dann sofort den letzten Stand zeigen und still nachsehen. Sonst springt die Seite bei jedem Klick.
  const me = (Cloud.user() || {}).id;
  const quiet = fresh && !!me && saved.owner === me && matchMedia('(min-width: 701px)').matches;
  if (quiet) renderSaved(false);
  const token = ++saved.token;
  if (!quiet) empty.classList.remove('show');
  if (fresh) {
    if (!quiet) { grid.replaceChildren(); boards.replaceChildren(); }
    const done = quiet ? () => {} : skeletons(saved.board ? grid : boards, saved.board ? 6 : 4);
    const stamp = () => JSON.stringify([saved.list, saved.boards, saved.map, saved.boardsOk, saved.offline]);
    const before = quiet ? stamp() : '';
    try {
      const [all] = await Promise.all([Profile.feed('saved'), loadBoards().catch((e) => { console.error(e); saved.boardsOk = false; })]);
      if (token !== saved.token) return;
      saved.list = all;
      saved.offline = false;
      // Nichts geändert und die Bildlinks gelten noch: nicht neu zeichnen
      if (quiet && stamp() === before && Date.now() - saved.at < 50 * 60 * 1000) return;
      saved.urls = all.length ? await Profile.thumbUrls(Cloud.client(), all.map((r) => r.path)) : {}; // Links gelten eine Stunde: jedes Mal neu
      if (token !== saved.token) return;
      saved.owner = me;
      saved.at = Date.now();
      SavedStore.save(all, saved.boardsOk ? saved.boards : [], saved.boardsOk ? saved.map : {}, saved.boardsOk, saved.urls);
    } catch (e) {
      if (token !== saved.token) return;
      console.error(e);
      const snap = await SavedStore.load(); // ohne Netz: letzter Stand vom Gerät
      if (token !== saved.token) return;
      done();
      if (snap) {
        Object.assign(saved, { list: snap.list, boards: snap.boards || [], map: snap.map || {}, boardsOk: !!snap.boardsOk, urls: snap.urls, offline: true });
        return renderSaved(false);
      }
      showSavedParts(false);
      empty.classList.add('show');
      setEmpty(empty, navigator.onLine
        ? { ic: 'search', title: 'Gemerktes ist gerade nicht verfügbar', text: 'Bitte versuche es gleich noch einmal.' }
        : { ic: 'wifi', title: 'Keine Verbindung', text: 'Für Gemerktes brauchst du eine Internetverbindung.' });
      return;
    }
    done();
  }
  if (!saved.boardsOk && saved.board === null) saved.board = 'all'; // Ordner gibt es (noch) nicht: wie früher alles zeigen
  if (saved.board && saved.board !== 'all' && !saved.boards.some((b) => b.id === saved.board)) saved.board = null; // Ordner gelöscht
  $('savedOffline').hidden = !saved.offline;
  if (saved.board === null) return paintBoards();
  await paintBoard(token);
}

function showSavedParts(board) {
  $('savedBoards').hidden = board;
  $('savedBoardHead').hidden = !board || !saved.boardsOk;
  $('savedSwitch').hidden = !board;
  $('savedGrid').hidden = !board;
}

// Kachel eines Ordners: großes Bild links, zwei kleine rechts
function boardTile(name, list, onClick, opts = {}) {
  const b = sEl('button', 'board-tile' + (opts.cls ? ' ' + opts.cls : ''));
  b.type = 'button';
  const cover = sEl('div', 'board-cover');
  for (let i = 0; i < 3; i++) {
    const cell = sEl('span', 'bc bc' + i), rec = list[i], url = rec && saved.urls[rec.path];
    if (url) {
      const img = sEl('img'); img.alt = ''; img.decoding = 'async'; img.loading = 'lazy';
      img.onerror = () => img.remove(); // nie ein kaputtes Bild zeigen, dann bleibt die graue Fläche
      img.src = url; cell.append(img);
    }
    cover.append(cell);
  }
  const nm = sEl('b', 'board-name', name);
  if (opts.own) nm.setAttribute('data-no-i18n', '');
  b.append(cover, nm, sEl('span', 'board-n muted small', list.length ? list.length + ' gemerkt' : 'Leer'));
  b.onclick = onClick;
  return b;
}

function paintBoards() {
  showSavedParts(false);
  const box = $('savedBoards');
  const open = (id) => () => { saved.board = id; saved.kind = 'items'; renderSaved(false); window.scrollTo(0, 0); };
  const tiles = [boardTile('Alle', saved.list, open('all'))];
  for (const b of saved.boards) tiles.push(boardTile(b.name, inBoard(b.id), open(b.id), { own: true }));
  const add = sEl('button', 'board-tile board-add');
  add.type = 'button';
  add.innerHTML = '<div class="board-cover"><span aria-hidden="true">+</span></div>';
  add.append(sEl('b', 'board-name', 'Neuer Ordner'), sEl('span', 'board-n muted small', 'Teile sortieren'));
  add.onclick = async () => { const id = await askBoardName(); if (id) renderSaved(false); };
  if (!saved.offline) tiles.push(add);
  box.replaceChildren(...tiles);
}

async function paintBoard(token) {
  showSavedParts(true);
  const grid = $('savedGrid'), empty = $('savedEmpty');
  const list = inBoard(saved.board), own = saved.board !== 'all';
  $('boardTitle').textContent = own ? boardName(saved.board) : 'Alle';
  if (own) $('boardTitle').setAttribute('data-no-i18n', ''); else $('boardTitle').removeAttribute('data-no-i18n');
  $('boardCount').textContent = list.length ? list.length + ' gemerkt' : 'Leer';
  $('boardTools').hidden = !own || saved.offline;
  // Nur Outfits im Ordner: gleich die Outfits zeigen
  if (saved.kind === 'items' && list.length && !list.some((r) => !r.outfit)) saved.kind = 'outfits';
  document.querySelectorAll('#savedSwitch .chip').forEach((x) => x.classList.toggle('active', x.dataset.kind === saved.kind));
  const shown = list.filter((r) => !!r.outfit === (saved.kind === 'outfits'));
  grid.replaceChildren();
  await Profile.showFeed(shown, grid, saved.kind, saved.urls);
  if (token !== saved.token) return;
  // Ordner-Knopf oben links auf jedem Bild: dieses Gemerkte in einen anderen Ordner schieben
  if (saved.boardsOk && !saved.offline) {
    [...grid.children].forEach((card, i) => {
      const rec = shown[i], wrap = card.querySelector('.img-wrap') || card.querySelector('.img');
      if (!rec || !wrap) return;
      const fb = sEl('button', 'board-btn');
      fb.type = 'button';
      fb.innerHTML = FOLDER_IC;
      fb.setAttribute('aria-label', 'In Ordner verschieben');
      fb.onclick = (e) => { e.stopPropagation(); pickBoard(rec.outfit ? 'outfit' : 'item', rec.username, rec.id); };
      wrap.append(fb);
    });
  }
  empty.classList.toggle('show', shown.length === 0);
  if (!shown.length) {
    setEmpty(empty, own && !list.length
      ? { ic: 'heart', title: 'Dieser Ordner ist noch leer', text: 'Tippe bei einem gemerkten Teil auf das Ordner-Zeichen, um es hierher zu schieben.' }
      : saved.kind === 'outfits'
        ? { ic: 'outfit', title: 'Noch keine Outfits gemerkt', text: 'Auf der Seite eines Outfits kannst du es mit „Merken“ speichern.' }
        : { ic: 'heart', title: 'Noch keine Teile gemerkt', text: 'Auf der Seite eines Teils kannst du es mit „Merken“ speichern.' });
  }
}

document.querySelectorAll('#savedSwitch .chip').forEach((c) => {
  c.onclick = () => { saved.kind = c.dataset.kind; renderSaved(false); };
});
$('boardBack').onclick = () => { saved.board = null; renderSaved(false); window.scrollTo(0, 0); };
$('boardRename').onclick = async () => { if (await askBoardName(saved.board)) renderSaved(false); };
$('boardDelete').onclick = async () => {
  const id = saved.board, name = boardName(id);
  if (!(await askConfirm('Ordner „' + name + '“ löschen? Die Teile darin bleiben unter „Alle“ gemerkt.', 'Löschen'))) return;
  try {
    const { error } = await Cloud.client().rpc('board_delete', { p_id: id });
    if (error) throw error;
    saved.boards = saved.boards.filter((b) => b.id !== id);
    for (const k of Object.keys(saved.map)) if (saved.map[k] === id) delete saved.map[k];
    saved.board = null;
    toast('Ordner gelöscht');
    renderSaved(false);
  } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); }
};

// Name für einen neuen Ordner (id leer) oder zum Umbenennen; gibt die Nummer des Ordners zurück, sonst null
function askBoardName(id) {
  const d = $('boardNameDialog'), input = $('boardName'), yes = $('boardNameYes');
  $('boardNameTitle').textContent = id ? 'Ordner umbenennen' : 'Neuer Ordner';
  yes.textContent = id ? 'Speichern' : 'Erstellen';
  input.value = id ? boardName(id) : '';
  return new Promise((resolve) => {
    let result = null;
    const finish = () => { yes.onclick = $('boardNameNo').onclick = input.onkeydown = d.onclose = null; resolve(result); };
    const save = async () => {
      const name = input.value.trim();
      if (!name) { input.focus(); return; }
      yes.disabled = true;
      try {
        result = await saveBoard(name, id);
        d.close();
      } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); }
      yes.disabled = false;
    };
    yes.onclick = save;
    input.onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); save(); } };
    $('boardNameNo').onclick = () => d.close();
    d.onclose = finish;
    d.showModal();
    setTimeout(() => input.focus(), 60);
  });
}
async function saveBoard(name, id) {
  const { data, error } = await Cloud.client().rpc('board_save', { p_name: name, p_id: id || null });
  if (error) throw error;
  const b = saved.boards.find((x) => x.id === data);
  if (b) b.name = name.trim(); else saved.boards.unshift({ id: data, name: name.trim() });
  return data;
}

// Fenster „In Ordner speichern“: Ordner antippen schiebt das Gemerkte hinein, unten ein neuer Ordner
async function pickBoard(kind, username, id) {
  const d = $('boardDialog'), box = $('boardList'), key = (kind === 'outfit' ? 'o:' : 'i:') + username + '/' + id;
  if (!Cloud.client() || !navigator.onLine) return toast('Dafür brauchst du eine Internetverbindung.');
  $('boardNew').value = '';
  $('boardClose').onclick = () => d.close();
  if (!d.open) d.showModal();
  if (!saved.boardsOk) {
    box.replaceChildren(sEl('p', 'muted', 'Lade …'));
    try { await loadBoards(); } catch (e) { console.error(e); return box.replaceChildren(sEl('p', 'muted', 'Ordner sind gerade nicht verfügbar.')); }
  }
  const move = async (board) => {
    try {
      const { error } = await Cloud.client().rpc('save_to_board', { p_kind: kind, p_username: username, p_id: id, p_board: board });
      if (error) throw error;
      if (board) saved.map[key] = board; else delete saved.map[key];
      haptic('select');
      d.close();
      toast(board ? 'In „' + boardName(board) + '“ gespeichert' : 'Aus dem Ordner genommen');
      if (state.view === 'saved') renderSaved(false);
    } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); }
  };
  const paint = () => {
    const cur = saved.map[key] || null, rows = [];
    const row = (name, board, own) => {
      const r = sEl('button', 'board-row' + (cur === board ? ' on' : ''));
      r.type = 'button';
      const th = sEl('span', 'board-thumb'), first = board ? inBoard(board)[0] : null, url = first && saved.urls[first.path];
      if (url) { const img = sEl('img'); img.alt = ''; img.onerror = () => img.remove(); img.src = url; th.append(img); } else th.innerHTML = FOLDER_IC;
      const nm = sEl('span', 'board-row-name', name);
      if (own) nm.setAttribute('data-no-i18n', '');
      r.append(th, nm);
      if (cur === board) r.append(sEl('span', 'board-check', '✓'));
      r.setAttribute('aria-pressed', cur === board ? 'true' : 'false');
      r.onclick = () => (cur === board ? d.close() : move(board));
      rows.push(r);
    };
    row('Kein Ordner (nur unter „Alle“)', null, false);
    for (const b of saved.boards) row(b.name, b.id, true);
    box.replaceChildren(...rows);
  };
  paint();
  const create = async () => {
    const name = $('boardNew').value.trim();
    if (!name) return $('boardNew').focus();
    $('boardCreate').disabled = true;
    try { const nid = await saveBoard(name, null); await move(nid); } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); }
    $('boardCreate').disabled = false;
  };
  $('boardCreate').onclick = create;
  $('boardNew').onkeydown = (e) => { if (e.key === 'Enter') { e.preventDefault(); create(); } };
}

// Nach dem Merken (Herz oder Knopf): kurzer Hinweis mit „Ordner wählen“, wie bei Pinterest
function offerBoard(kind, username, id) { toast('Gemerkt', { label: 'In Ordner', run: () => pickBoard(kind, username, id) }); }
