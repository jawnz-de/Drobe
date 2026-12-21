// Farblexikon, Backup, Rechtliches, Konto löschen, Willkommen, Einstellungen (Teil der App, Reihenfolge siehe index.html)
/* ---------- Farblexikon ---------- */
state.colorCount = 2;
function renderColors() {
  const bar = $('colorFilter');
  bar.innerHTML = '';
  [2, 3].forEach((n) => {
    const b = document.createElement('button');
    b.className = 'chip' + (state.colorCount === n ? ' active' : '');
    b.textContent = n + ' Farben';
    b.onclick = () => { state.colorCount = n; renderColors(); };
    bar.appendChild(b);
  });
  const grid = $('colorGrid');
  grid.innerHTML = '';
  COLOR_COMBOS[state.colorCount].forEach((c) => {
    const el = document.createElement('div');
    el.className = 'combo';
    const pal = document.createElement('div');
    pal.className = 'palette';
    c.colors.forEach(([name, hex]) => {
      const s = document.createElement('div');
      const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
      s.style.background = hex;
      s.style.color = (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#111' : '#fff'; // lesbare Schriftfarbe
      s.textContent = name;
      s.title = hex;
      pal.appendChild(s);
    });
    el.appendChild(pal);
    el.insertAdjacentHTML('beforeend', '<b></b><p></p>');
    el.querySelector('b').textContent = c.colors.map((x) => x[0]).join(' + ');
    el.querySelector('p').textContent = c.tip;
    grid.appendChild(el);
  });
}
renderColors();
$('colorsBtn').onclick = () => $('colorsDialog').showModal();
$('colorsClose').onclick = () => $('colorsDialog').close();

/* ---------- Backup ---------- */
const blobToDataUrl = (blob) => new Promise((resolve, reject) => {
  const r = new FileReader();
  r.onload = () => resolve(r.result);
  r.onerror = () => reject(r.error);
  r.readAsDataURL(blob);
});
const dataUrlToBlob = async (url) => (await fetch(url)).blob();

const backupDlg = $('backupDialog');
const settingsDlg = $('settingsDialog');
// Schließen mit kurzer Ausblend-Bewegung nach oben (auch beim Tipp daneben und mit Esc)
{
  const nativeClose = settingsDlg.close.bind(settingsDlg);
  settingsDlg.close = (v) => {
    if (!settingsDlg.open || settingsDlg.classList.contains('closing') || matchMedia('(prefers-reduced-motion: reduce), (max-width: 700px)').matches) return nativeClose(v); // am Handy schiebt start.js das Fenster nach unten weg
    settingsDlg.classList.add('closing');
    settingsDlg.addEventListener('animationend', (e) => { if (e.target !== settingsDlg) return; settingsDlg.classList.remove('closing'); nativeClose(v); }, { once: true });
  };
  settingsDlg.addEventListener('cancel', (e) => { e.preventDefault(); settingsDlg.close(); });
}
// Einstellungen: erst eine grobe Liste, ein Klick öffnet den jeweiligen Bereich im selben Fenster
function showSetPanel(name) {
  document.querySelectorAll('.set-panel').forEach((p) => { p.hidden = p.dataset.panel !== name; });
  const panel = document.querySelector(`.set-panel[data-panel="${name}"]`);
  $('setTitle').textContent = name === 'main' ? 'Einstellungen' : panel.dataset.title;
  $('setBack').hidden = name === 'main';
}
document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => showSetPanel(b.dataset.open); });
$('setBack').onclick = () => showSetPanel('main');
// Hilfetexte stehen nur einmal in hilfe.html; hier wird der passende Abschnitt ins Fenster geholt
function helpSection(html, id) {
  const sec = new DOMParser().parseFromString(html, 'text/html').getElementById(id);
  if (!sec) return null;
  const title = sec.querySelector('h2').textContent;
  sec.querySelector('h2').remove();
  // Verweise auf Rechtstexte öffnen das Fenster in der App statt einer anderen Seite
  const LEGAL = { 'agb.html': 'nutzung', 'impressum.html': 'impressum', 'datenschutz.html': 'datenschutz' };
  sec.querySelectorAll('a').forEach((a) => { const page = LEGAL[a.getAttribute('href')]; if (page) { a.dataset.legal = page; a.setAttribute('href', '#'); } });
  return { title, nodes: [...sec.childNodes] };
}
async function openHelp(id, label) {
  const box = $('helpBody');
  document.querySelector('.set-panel[data-panel=help]').dataset.title = label;
  box.textContent = '…';
  showSetPanel('help');
  try {
    const res = await fetch('hilfe.html');
    const part = res.ok && helpSection(await res.text(), id);
    if (!part) throw new Error('Hilfe');
    box.replaceChildren(...part.nodes);
  } catch (e) {
    box.textContent = 'Die Hilfe konnte nicht geladen werden. Prüfe deine Verbindung und versuche es noch einmal.';
  }
}
document.querySelectorAll('[data-help]').forEach((b) => { b.onclick = () => openHelp(b.dataset.help, b.textContent.trim()); });
document.querySelector('[data-open=push]').addEventListener('click', () => Push.openPanel());
// Computer: Knopf oben rechts in der Kopfzeile; Handy: neben „Bearbeiten“
{
  const mq = matchMedia('(min-width: 701px)');
  const place = () => (mq.matches ? document.querySelector('header.top') : document.querySelector('.me-head')).append($('bellBtn'), $('menuBtn'));
  place(); mq.addEventListener('change', place);
}
$('menuBtn').onclick = () => { showSetPanel('main'); settingsDlg.showModal(); };
$('settingsClose').onclick = () => settingsDlg.close();
$('backupOpen').onclick = () => {
  settingsDlg.close();
  $('backupInfo').textContent = `Aktuell gespeichert: ${items.length} Teile, ${outfits.length} Outfits.`;
  backupDlg.showModal();
};

/* ---------- Rechtliches ---------- */
const legalDlg = $('legalDialog');
function showLegal(page) {
  document.querySelectorAll('[data-legal-page]').forEach((p) => { p.hidden = p.dataset.legalPage !== page; });
  document.querySelectorAll('#legalTabs .chip').forEach((c) => c.classList.toggle('active', c.dataset.legalTab === page));
  $('legalBody').scrollTop = 0;
  if (!legalDlg.open) legalDlg.showModal();
}
document.addEventListener('click', (e) => {
  const a = e.target.closest('[data-legal]');
  if (!a) return;
  e.preventDefault();
  showLegal(a.dataset.legal);
});
document.querySelectorAll('#legalTabs .chip').forEach((c) => { c.onclick = () => showLegal(c.dataset.legalTab); });
$('legalClose').onclick = () => legalDlg.close();

/* ---------- Konto löschen ---------- */
$('delName').oninput = () => { $('delGo').disabled = $('delName').value.trim().toLowerCase() !== ((Cloud.user() || {}).name || '\0'); };
document.querySelector('[data-open=delete]').addEventListener('click', () => { $('delName').value = ''; $('delGo').disabled = true; $('delMsg').textContent = ''; });
$('delGo').onclick = async () => {
  const msg = $('delMsg');
  msg.className = 'pw-msg err';
  msg.textContent = '';
  $('delGo').disabled = true;
  try {
    await Cloud.deleteAccount();
  } catch (e) {
    console.error(e);
    msg.textContent = (e && e.message) || 'Das hat nicht geklappt. Dein Konto ist unverändert.';
    $('delGo').disabled = false;
  }
};

/* ---------- Willkommen (nur beim ersten Start ohne Inhalte) ---------- */
function maybeWelcome() {
  try {
    if (localStorage.getItem('jawnz-welcomed') || items.length || outfits.length) return;
    $('welcomeDialog').showModal();
  } catch (e) { /* ohne Speicher: kein Willkommen */ }
}
/* Egal wie geschlossen (Los geht's, X, Esc): nicht nochmal zeigen, im Feed bleiben */
$('welcomeDialog').addEventListener('close', () => {
  try { localStorage.setItem('jawnz-welcomed', '1'); } catch (e) { /* dann erscheint es nochmal */ }
});
$('welcomeGo').onclick = () => $('welcomeDialog').close();
$('welcomeX').onclick = () => $('welcomeDialog').close();

/* ---------- Erscheinungsbild ---------- */
function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === 'light' || mode === 'dark') root.dataset.theme = mode; else delete root.dataset.theme;
  document.querySelectorAll('#themeChips .chip').forEach((c) => c.classList.toggle('active', c.dataset.theme === (mode === 'light' || mode === 'dark' ? mode : 'system')));
  const dark = mode === 'dark' || (mode !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.querySelector('meta[name=theme-color]').content = dark ? '#121212' : '#ffffff';
  // iOS-App: Uhrzeit und Akku müssen zur Farbe der App passen, nicht zum Dunkelmodus des iPhones (sonst legt iOS oben einen dunklen Verlauf darüber)
  try { window.webkit.messageHandlers.jawnzPush.postMessage({ cmd: 'theme', mode: root.dataset.theme || '' }); } catch (e) { /* nur in der iOS-App */ }
}
let themeMode = 'system';
try { themeMode = localStorage.getItem('jawnz-theme') || 'system'; } catch (e) { /* ohne Speicher: automatisch */ }
applyTheme(themeMode);
document.querySelectorAll('#themeChips .chip').forEach((c) => {
  c.onclick = () => {
    themeMode = c.dataset.theme;
    try { localStorage.setItem('jawnz-theme', themeMode); } catch (e) { /* gilt dann nur bis zum Neuladen */ }
    applyTheme(themeMode);
  };
});
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => applyTheme(themeMode));

/* ---------- Sprache (Liste und Umschalter stehen in i18n.js) ---------- */
document.querySelectorAll('#langChips .chip').forEach((c) => {
  c.classList.toggle('active', c.dataset.lang === LANG);
  c.onclick = () => { if (c.dataset.lang !== LANG) setLang(c.dataset.lang); };
});
// Nur im Browser sitzt die Sprachwahl auch oben in der Kopfzeile, nicht in der iPhone-App und nicht in der installierten Web-App
const inApp = (w = window) => !!w.Capacitor || w.navigator.standalone === true || w.matchMedia('(display-mode: standalone)').matches;
{
  const sel = $('webLangSelect');
  for (const [code, name] of Object.entries(LANGS)) sel.append(new Option(name, code));
  sel.value = LANG;
  $('webLangCode').textContent = LANG.toUpperCase();
  sel.addEventListener('change', () => { if (sel.value !== LANG) setLang(sel.value); });
  $('webLang').hidden = inApp();
}
$('backupClose').onclick = () => backupDlg.close();

$('backupExport').onclick = async () => {
  if (!items.length && !outfits.length) return toast('Es gibt noch nichts zu sichern');
  const btn = $('backupExport');
  btn.disabled = true;
  try {
    const data = {
      app: 'kleiderschrank', version: 2, exported: new Date().toISOString(),
      items: await Promise.all(items.map(async (i) => ({
        id: i.id, name: i.name, category: i.category, created: i.created, scale: i.scale, note: i.note, image: await blobToDataUrl(i.blob),
        ...cleanDetails(i, 'items'),
        source: i.source ? await blobToDataUrl(i.source) : undefined, srcBox: i.source ? i.srcBox : undefined,
        extras: i.extras && i.extras.length ? await Promise.all(i.extras.map(blobToDataUrl)) : undefined,
      }))),
      outfits: await Promise.all(outfits.map(async (o) => ({
        id: o.id, name: o.name, layers: o.layers, bg: o.bg || '#ffffff', created: o.created, thumb: await blobToDataUrl(o.thumb),
        ...cleanDetails(o, 'outfits'),
      }))),
    };
    const file = new Blob([JSON.stringify(data)], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(file);
    a.download = `kleiderschrank-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    toast('Backup gespeichert');
  } catch (e) {
    console.error(e);
    toast('Backup fehlgeschlagen');
  } finally {
    btn.disabled = false;
  }
};

const num = (v) => typeof v === 'number' && Number.isFinite(v);
async function importBackup(file) {
  let data;
  try {
    data = JSON.parse(await file.text());
    if (data.app !== 'kleiderschrank' || !Array.isArray(data.items) || !Array.isArray(data.outfits)) throw new Error('format');
  } catch (e) {
    return toast('Das ist keine gültige Backup-Datei');
  }
  const haveItems = new Set(items.map((i) => i.id));
  const haveOutfits = new Set(outfits.map((o) => o.id));
  let addedItems = 0, addedOutfits = 0;
  for (const i of data.items) {
    if (typeof i.id !== 'string' || haveItems.has(i.id) || typeof i.image !== 'string' || !i.image.startsWith('data:image/')) continue;
    const category = CATEGORIES.includes(i.category) ? i.category : (LEGACY[i.category] || 'Shirts');
    const rec = {
      id: i.id, name: String(i.name || 'Neues Teil').slice(0, 60), category,
      blob: await dataUrlToBlob(i.image), created: num(i.created) ? i.created : Date.now(),
    };
    if (num(i.scale) && i.scale >= 0.3 && i.scale <= 3 && i.scale !== 1) rec.scale = i.scale;
    if (typeof i.note === 'string' && i.note.trim()) rec.note = i.note.trim().slice(0, 120);
    Object.assign(rec, cleanDetails(i, 'items'));
    if (typeof i.source === 'string' && i.source.startsWith('data:image/') && i.srcBox && num(i.srcBox.x) && num(i.srcBox.y)) {
      rec.source = await dataUrlToBlob(i.source);
      rec.srcBox = { x: i.srcBox.x, y: i.srcBox.y };
    }
    if (Array.isArray(i.extras)) {
      const more = i.extras.filter((x) => typeof x === 'string' && x.startsWith('data:image/')).slice(0, MAX_EXTRAS);
      if (more.length) rec.extras = await Promise.all(more.map(dataUrlToBlob));
    }
    await dbPut('items', rec);
    items.push(rec);
    addedItems++;
  }
  for (const o of data.outfits) {
    if (typeof o.id !== 'string' || haveOutfits.has(o.id) || typeof o.thumb !== 'string' || !o.thumb.startsWith('data:image/')) continue;
    const layers = (Array.isArray(o.layers) ? o.layers : [])
      .filter((l) => typeof l.itemId === 'string' && num(l.x) && num(l.y) && num(l.w))
      .map(({ itemId, x, y, w, rot, g }) => ({ itemId, x, y, w, rot: num(rot) ? rot : 0, ...(g && typeof g.path === 'string' ? { g } : {}) }));
    const rec = {
      id: o.id, name: String(o.name || 'Outfit').slice(0, 60), layers,
      bg: /^#[0-9a-f]{6}$/i.test(o.bg) ? o.bg : '#ffffff',
      thumb: await dataUrlToBlob(o.thumb), created: num(o.created) ? o.created : Date.now(),
      ...cleanDetails(o, 'outfits'),
    };
    await dbPut('outfits', rec);
    outfits.push(rec);
    addedOutfits++;
  }
  items.sort((a, b) => a.created - b.created);
  renderCloset(); renderOutfits(); renderPicker();
  $('backupInfo').textContent = `Aktuell gespeichert: ${items.length} Teile, ${outfits.length} Outfits.`;
  toast(addedItems || addedOutfits
    ? `${addedItems} Teile und ${addedOutfits} Outfits hinzugefügt`
    : 'Alles aus dem Backup war schon vorhanden');
}
$('backupFile').addEventListener('change', (e) => { if (e.target.files[0]) importBackup(e.target.files[0]); e.target.value = ''; });
const drop = $('backupDrop');
['dragenter', 'dragover'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove('over'); }));
drop.addEventListener('drop', (e) => { if (e.dataTransfer.files[0]) importBackup(e.dataTransfer.files[0]); });

/* ---------- Mitteilungen (Push) ----------
   Die iOS-Hülle (ios-app/…/AppDelegate.swift) liefert die Geräte-Kennung und den Stand der Erlaubnis über window.JawnzPush;
   die Kennung geht an die Datenbank (push_register), von dort schickt die Edge Function push-send die Mitteilungen über Apple. */
const Push = (() => {
  const bridge = () => window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.jawnzPush;
  const post = (cmd, extra) => { const b = bridge(); if (b) { try { b.postMessage(Object.assign({ cmd }, extra || {})); } catch (e) { /* egal */ } } };
  const KEY = 'jawnz-push-token', ASKED = 'jawnz-push-asked';
  let status = 'unknown', token = null, env = 'production';
  const store = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* egal */ } };
  const load = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  async function register() {
    const sb = Cloud.client();
    if (!token || !sb || !Cloud.user()) return;
    try { await sb.rpc('push_register', { p_token: token, p_env: env }); } catch (e) { /* beim nächsten Start wieder */ }
  }
  function paintState() {
    const box = $('pushState'), text = $('pushStateText'), btn = $('pushEnable');
    if (!bridge()) { box.hidden = true; $('pushWebHint').hidden = false; return; }
    $('pushWebHint').hidden = true;
    box.hidden = false;
    btn.hidden = status !== 'notDetermined' && status !== 'denied';
    if (status === 'authorized') text.textContent = 'Mitteilungen sind auf diesem iPhone an.';
    else if (status === 'denied') { text.textContent = 'Mitteilungen sind für JAWNZ ausgeschaltet. Du kannst sie in den iPhone-Einstellungen unter Mitteilungen → JAWNZ wieder erlauben.'; btn.hidden = true; }
    else if (status === 'notDetermined') text.textContent = 'Erlaube Mitteilungen, damit du nichts verpasst.';
    else text.textContent = '';
  }
  let pushSaved = {}; // zuletzt gespeicherter Stand je Art
  async function loadPrefs() {
    const sb = Cloud.client();
    document.querySelectorAll('[data-push]').forEach((c) => { c.disabled = true; });
    if (!sb || !Cloud.user()) return;
    try {
      const { data, error } = await sb.rpc('push_prefs_get');
      if (error) throw error;
      pushSaved = {};
      document.querySelectorAll('[data-push]').forEach((c) => { c.checked = pushSaved[c.dataset.push] = data[c.dataset.push] !== false; c.disabled = false; });
      $('pushMsg').textContent = '';
    } catch (e) { $('pushMsg').textContent = 'Die Einstellungen konnten nicht geladen werden.'; }
  }
  // Schalter ändern erst nur die Anzeige; erst „Speichern“ schickt die Änderungen ab, „Abbrechen“ verwirft sie
  document.querySelectorAll('[data-push]').forEach((c) => { c.onchange = () => { $('pushMsg').textContent = ''; }; });
  $('pushCancel').onclick = () => {
    document.querySelectorAll('[data-push]').forEach((c) => { if (c.dataset.push in pushSaved) c.checked = pushSaved[c.dataset.push]; });
    $('pushMsg').textContent = '';
    showSetPanel('main');
  };
  $('pushSave').onclick = async () => {
    const sb = Cloud.client();
    const msg = $('pushMsg');
    if (!sb || !Cloud.user()) { msg.textContent = 'Dafür musst du angemeldet sein.'; return; }
    $('pushSave').disabled = true;
    let failed = false;
    for (const c of document.querySelectorAll('[data-push]')) {
      const kind = c.dataset.push;
      if (!(kind in pushSaved) || pushSaved[kind] === c.checked) continue;
      try {
        const { error } = await sb.rpc('push_prefs_set', { p_kind: kind, p_on: c.checked });
        if (error) throw error;
        pushSaved[kind] = c.checked;
      } catch (e) { c.checked = pushSaved[kind]; failed = true; }
    }
    $('pushSave').disabled = false;
    if (failed) { msg.textContent = 'Das hat nicht geklappt.'; return; }
    msg.textContent = '';
    toast('Gespeichert');
    showSetPanel('main');
  };
  $('pushEnable').onclick = () => { store(ASKED, '1'); post('enable'); };
  // Antworten der App-Hülle
  window.JawnzPush = {
    onToken(t, e) { token = t; env = e || 'production'; store(KEY, t); register(); },
    onStatus(s) { status = s; paintState(); },
    onError() { /* z. B. im Simulator ohne Zertifikat: still ignorieren */ },
    onOpen(link) {
      link = String(link || 'messages');
      if (link.startsWith('#/')) location.hash = link;
      else if (typeof showView === 'function') showView('messages');
    },
  };
  return {
    // Nach der Anmeldung: Stand abfragen, Kennung melden; beim allerersten Mal einmal um Erlaubnis bitten
    start() {
      if (!bridge()) return;
      post('ready');
      post('register');
      if (!load(ASKED)) setTimeout(() => { if (status === 'notDetermined') { store(ASKED, '1'); post('enable'); } }, 4000);
    },
    openPanel() { paintState(); post('status'); loadPrefs(); },
    // Beim Abmelden: dieses Gerät von diesem Konto lösen, damit keine fremden Mitteilungen ankommen
    async unregister() {
      const sb = Cloud.client(), t = token || load(KEY);
      if (!sb || !t) return;
      try { await Promise.race([sb.rpc('push_unregister', { p_token: t }), new Promise((r) => setTimeout(r, 2500))]); } catch (e) { /* egal */ }
    },
    setBadge(n) { post('badge', { count: n }); },
  };
})();

/* ---------- Auszahlungen (Bezahlen mit Stripe, Etappe 1) ----------
   Alles bleibt in der App: Stripes eingebettete Bausteine (Connect embedded components) erscheinen direkt in diesem Fenster.
   Noch nicht fertig eingerichtet → Einrichtung (Name, Geburtsdatum, Adresse, IBAN). Fertig → Hinweise und Kontoangaben
   (z. B. IBAN ändern). Guthaben und Auszahlen werden eine eigene JAWNZ-Seite wie bei Vinted (Etappe 2). Die Edge Function stripe-connect legt das Konto an und liefert die Sitzung dafür.
   Solange Bezahlen getestet wird, sieht den Bereich nur, wem die Datenbank ihn freigibt (stripe_konto_status → sichtbar). */
const Payout = (() => {
  const SRC = 'https://connect-js.stripe.com/v1.0/connect.js';
  let connect = null, mounted = '', loading = null;
  async function call(action, extra) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user()) throw new Error('offline');
    const { data, error } = await sb.functions.invoke('stripe-connect', { body: { action, ...extra } });
    if (error) {
      // Bei 4xx steckt der Grund im Inhalt der Antwort (z. B. „Geburtsdatum stimmt nicht“)
      let grund = null;
      try { grund = (await error.context.json()).error; } catch (e) { /* kein JSON */ }
      throw grund ? new Error(grund) : error;
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  function loadScript() {
    if (window.StripeConnect && window.StripeConnect.init) return Promise.resolve();
    return loading || (loading = new Promise((ok, fail) => {
      const el = document.createElement('script');
      el.src = SRC; el.async = true;
      el.onload = () => (window.StripeConnect && window.StripeConnect.init ? ok() : fail(new Error('connect.js')));
      el.onerror = () => { loading = null; el.remove(); fail(new Error('connect.js')); };
      document.head.appendChild(el);
    }));
  }
  // Farben und Schrift wie JAWNZ, damit die Bausteine nicht wie eine fremde Seite wirken
  function appearance() {
    const css = getComputedStyle(document.documentElement), v = (n, d) => (css.getPropertyValue(n) || '').trim() || d;
    return { overlays: 'dialog', variables: {
      fontFamily: getComputedStyle(document.body).fontFamily,
      colorPrimary: v('--red', '#ed1c24'), colorText: v('--text', '#111111'), colorBackground: v('--bg', '#ffffff'),
      borderRadius: '12px', buttonBorderRadius: '999px',
    } };
  }
  async function instance(angaben) {
    if (connect) return connect;
    await loadScript();
    const first = await call('session', angaben ? { angaben } : undefined);
    let fresh = first;
    connect = window.StripeConnect.init({
      publishableKey: first.publishable_key,
      // Stripe fragt bei Bedarf eine neue Sitzung an; die erste ist schon da
      fetchClientSecret: async () => { const s = fresh || (await call('session')); fresh = null; return s.client_secret; },
      appearance: appearance(),
      locale: (document.documentElement.lang || 'de') === 'en' ? 'en' : 'de-DE',
    });
    return connect;
  }
  function text(s) {
    if (!s || !s.konto) return 'Damit Käufer bei dir sicher bezahlen können, brauchen wir einmal ein paar Angaben von dir. Danach kommt nur noch dein Bankkonto.';
    if (!s.details_submitted) return 'Gib einmal deine Angaben und dein Bankkonto ein, damit Käufer bei dir sicher bezahlen können. Du brauchst deinen Namen, dein Geburtsdatum, deine Adresse und deine IBAN.';
    if (s.charges_enabled && s.payouts_enabled) return 'Fertig eingerichtet. Käufer können bei dir sicher bezahlen.';
    if (s.faellig > 0) return 'Stripe braucht noch Angaben von dir.';
    return 'Stripe prüft deine Angaben. Das dauert meist nur ein paar Minuten.';
  }
  // Je nach Stand die passenden Bausteine einsetzen (nur neu aufbauen, wenn sich die Art ändert)
  // Beträge kommen in Cent; ohne Konto oder ohne Verkäufe stehen dort 0,00 €
  const euro = (cent) => (Number(cent) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  let stand = null; // letzter Stand von Stripe, für das Auszahlen-Fenster
  function guthaben(s) {
    const g = s && s.guthaben;
    if (!g) return;
    $('poVerfuegbar').textContent = euro(g.verfuegbar || 0);
    $('poAusstehend').textContent = euro(g.ausstehend || 0);
    // Wie bei Vinted immer sichtbar; tippbar erst ab 1 € und wenn Stripe Auszahlungen erlaubt
    $('poAuszahlen').disabled = !(s.konto && s.payouts_enabled && (g.verfuegbar || 0) >= 100);
  }
  // Auszahlen: Fenster mit Bankkonto und Betrag (vorausgefüllt mit allem Verfügbaren)
  let schluessel = '';
  const centAus = (t) => { const m = /^(\d{1,7})(?:[.,](\d{1,2}))?$/.exec(String(t).trim().replace(/\s|€/g, '')); return m ? +m[1] * 100 + +(m[2] || '0').padEnd(2, '0') : NaN; };
  function auszahlenOeffnen() {
    const frei = (stand && stand.guthaben && stand.guthaben.verfuegbar) || 0;
    const bank = stand && stand.angaben && stand.angaben.bank;
    $('azBank').textContent = bank ? [bank.name, '•••• ' + bank.last4].filter(Boolean).join(' ') : 'Dein Bankkonto';
    $('azBetrag').value = (frei / 100).toFixed(2).replace('.', ',');
    $('azHinweis').textContent = 'Verfügbar: ' + euro(frei) + '. Das Geld ist meist in 1 bis 3 Werktagen auf deinem Konto.';
    $('azFehler').textContent = '';
    schluessel = crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random().toString(36).slice(2, 12);
    $('auszahlenDialog').showModal();
  }
  async function auszahlenSenden() {
    const frei = (stand && stand.guthaben && stand.guthaben.verfuegbar) || 0;
    const betrag = centAus($('azBetrag').value), err = $('azFehler'), btn = $('azSenden');
    if (!(betrag >= 100)) { err.textContent = 'Bitte gib mindestens 1 € ein.'; return; }
    if (betrag > frei) { err.textContent = 'Du kannst höchstens ' + euro(frei) + ' auszahlen.'; return; }
    err.textContent = '';
    btn.disabled = true; btn.textContent = 'Wird ausgezahlt …';
    try {
      const r = await call('auszahlen', { betrag, schluessel });
      $('auszahlenDialog').close();
      $('payoutMsg').textContent = euro(r.betrag) + ' sind unterwegs auf dein Bankkonto.';
      refresh();
    } catch (e) {
      const m = e && e.message;
      err.textContent = m === 'Mehr als verfügbar' ? 'Du kannst höchstens ' + euro(frei) + ' auszahlen.' : m === 'Mindestens 1 €' ? 'Bitte gib mindestens 1 € ein.' : 'Das hat nicht geklappt. Versuch es gleich nochmal.';
    } finally {
      btn.disabled = false; btn.textContent = 'Auszahlung';
    }
  }
  $('poAuszahlen').addEventListener('click', auszahlenOeffnen);
  $('poInfo').addEventListener('click', () => $('festDialog').showModal());
  $('festOk').addEventListener('click', () => $('festDialog').close());
  $('azSenden').addEventListener('click', auszahlenSenden);
  $('azBetrag').addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); auszahlenSenden(); } });
  // Kurze JAWNZ-Übersicht statt Stripes Abschnitten (Name, Bank mit den letzten 4 Ziffern)
  function uebersicht(s) {
    const fertig = !!(s && s.konto && s.details_submitted);
    $('poKarte').hidden = !fertig;
    $('payoutInfo').hidden = fertig; // der Erklärtext ist nur für alle, die noch nichts eingerichtet haben
    if (!fertig) { $('payoutVerwalten').hidden = true; $('payoutVerwalten').replaceChildren(); return; }
    const a = s.angaben || {};
    $('poName').textContent = a.name || '';
    $('poNameZeile').hidden = !a.name;
    $('poBank').textContent = a.bank ? [a.bank.name, '•••• ' + a.bank.last4].filter(Boolean).join(' ') : '';
    $('poBankZeile').hidden = !a.bank;
  }
  async function verwalten() {
    const box = $('payoutVerwalten'), btn = $('poVerwalten');
    const auf = box.hidden;
    box.hidden = !auf;
    btn.setAttribute('aria-expanded', String(auf));
    btn.textContent = auf ? 'Schließen' : 'Angaben oder Bankkonto ändern';
    if (!auf || box.childElementCount) return;
    try { box.append((await instance()).create('account-management')); }
    catch (e) { box.hidden = true; btn.textContent = 'Angaben oder Bankkonto ändern'; $('payoutMsg').textContent = 'Das hat nicht geklappt. Versuch es gleich nochmal.'; }
  }
  $('poVerwalten').addEventListener('click', verwalten);
  async function show(s, angaben) {
    $('payoutText').textContent = text(s);
    if (s && !angaben) stand = s;
    if (s) guthaben(s);
    uebersicht(s);
    // Noch kein Konto: zuerst das eigene JAWNZ-Formular (wie bei Vinted), Stripe kommt erst danach für den Rest
    const want = !angaben && !(s && s.konto) ? 'formular' : s && s.konto && s.details_submitted ? 'fertig' : 'einrichten';
    $('payoutForm').hidden = want !== 'formular';
    if (mounted === want) return;
    const box = $('payoutStripe');
    $('payoutMsg').textContent = '';
    if (want === 'formular') { box.replaceChildren(); mounted = want; return; }
    try {
      const c = await instance(angaben);
      box.replaceChildren();
      if (want === 'einrichten') {
        const el = c.create('account-onboarding');
        // Wie bei Vinted nur fragen, was jetzt nötig ist; Weiteres (z. B. Ausweis) erst, wenn Stripe es wirklich braucht
        el.setCollectionOptions({ fields: 'currently_due', futureRequirements: 'omit' });
        el.setOnExit(() => refresh());
        box.append(el);
      } else {
        // Stripes Hinweise (nur sichtbar, wenn Stripe etwas braucht). Die Verwaltung mit allen Stripe-Abschnitten bleibt
        // eingeklappt hinter „Angaben oder Bankkonto ändern“; Stripe verlangt, dass sie erreichbar ist.
        box.append(c.create('notification-banner'));
      }
      mounted = want;
    } catch (e) {
      if (angaben) { $('payoutForm').hidden = false; throw e; }
      $('payoutMsg').textContent = 'Das hat nicht geklappt. Versuch es gleich nochmal.';
    }
  }
  // Eigenes Formular prüfen und abschicken. Stripe prüft danach nochmal selbst; hier nur, was man sofort sehen kann.
  const FEHLER = {
    'Name fehlt': 'Bitte gib deinen Vor- und Nachnamen ein.',
    'Geburtsdatum stimmt nicht': 'Bitte prüf dein Geburtsdatum.',
    'Adresse unvollständig': 'Bitte gib deine vollständige Adresse ein.',
    'Handynummer stimmt nicht': 'Bitte prüf deine Handynummer.',
  };
  function formular() {
    const v = (id) => $(id).value.trim();
    const a = { vorname: v('poVorname'), nachname: v('poNachname'), geburtsdatum: v('poGeburt'), strasse: v('poStrasse'), plz: v('poPlz'), ort: v('poOrt'), telefon: v('poTelefon') };
    const heute = new Date().toISOString().slice(0, 10);
    if (!a.vorname || !a.nachname) return { fehler: 'Name fehlt', feld: a.vorname ? 'poNachname' : 'poVorname' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(a.geburtsdatum) || a.geburtsdatum >= heute || a.geburtsdatum < '1900-01-01') return { fehler: 'Geburtsdatum stimmt nicht', feld: 'poGeburt' };
    if (!a.strasse || !/^\d{5}$/.test(a.plz) || !a.ort) return { fehler: 'Adresse unvollständig', feld: !a.strasse ? 'poStrasse' : !/^\d{5}$/.test(a.plz) ? 'poPlz' : 'poOrt' };
    if ((a.telefon.match(/\d/g) || []).length < 8) return { fehler: 'Handynummer stimmt nicht', feld: 'poTelefon' };
    return { angaben: a };
  }
  async function absenden() {
    const btn = $('poWeiter'), msg = $('poMsg');
    const f = formular();
    if (f.fehler) { msg.textContent = FEHLER[f.fehler]; $(f.feld).focus(); return; }
    msg.textContent = '';
    btn.disabled = true; btn.textContent = 'Wird gespeichert …';
    try {
      await show({ konto: true, details_submitted: false }, f.angaben);
    } catch (e) {
      const m = e && e.message;
      msg.textContent = FEHLER[m] || 'Das hat nicht geklappt. Versuch es gleich nochmal.';
    } finally {
      btn.disabled = false; btn.textContent = 'Weiter';
    }
  }
  $('poWeiter').addEventListener('click', absenden);
  async function refresh() {
    if (connect) connect.update({ appearance: appearance() }); // hell/dunkel kann sich geändert haben
    let s = null;
    try { s = await call('status'); } catch (e) { $('payoutMsg').textContent = 'Der Stand konnte nicht geladen werden.'; return; }
    await show(s);
  }
  return {
    // Nach dem Start: Bereich nur zeigen, wenn freigegeben
    async start() {
      $('payoutRow').hidden = true;
      const sb = Cloud.client();
      if (!sb || !Cloud.user()) return;
      let st = null;
      try { const { data, error } = await sb.rpc('stripe_konto_status'); if (!error) st = data; } catch (e) { /* offline oder noch ohne Migration 0082 */ }
      if (!st || !st.sichtbar) return;
      $('payoutRow').hidden = false;
      $('payoutText').textContent = text(st);
    },
    openPanel() { refresh(); },
  };
})();
// Auszahlungen sind eine eigene Seite (wie Vinteds Guthaben), kein Fenster: Stripes eigene Fenster (Bearbeiten, Ausweis)
// liegen sonst hinter dem Einstellungsfenster bzw. lassen sich nicht schließen
$('payoutRow').addEventListener('click', () => { settingsDlg.close(); showView('payout'); Payout.openPanel(); });

// Kasse: Checkout wie bei Vinted (Etappe 2). Bezahlt wird mit Stripes Zahlungsfeld direkt in der App, als Direct Charge
// auf dem Stripe-Konto des Verkäufers (Funktion „kauf“). Das Geld bleibt dort, bis es freigegeben wird.
const Kasse = (() => {
  let ctx = null, stripe = null, elements = null, express = null, adressFeld = null, loading = null;
  const euro = (cent) => (Number(cent) / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  async function call(action, extra) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user()) throw new Error('offline');
    const { data, error } = await sb.functions.invoke('kauf', { body: { action, ...extra, offer: (extra && extra.offer) || ctx.offer } });
    if (error) {
      let grund = null;
      try { grund = (await error.context.json()).error; } catch (e) { /* kein JSON */ }
      throw grund ? new Error(grund) : error;
    }
    if (data && data.error) throw new Error(data.error);
    return data;
  }
  function loadStripe() {
    if (window.Stripe) return Promise.resolve();
    return loading || (loading = new Promise((ok, fail) => {
      const s = document.createElement('script');
      s.src = 'https://js.stripe.com/v3/'; s.async = true;
      s.onload = () => (window.Stripe ? ok() : fail(new Error('stripe.js')));
      s.onerror = () => { loading = null; s.remove(); fail(new Error('stripe.js')); };
      document.head.appendChild(s);
    }));
  }
  function appearance() {
    const css = getComputedStyle(document.documentElement), v = (n, d) => (css.getPropertyValue(n) || '').trim() || d;
    return { theme: 'stripe', variables: { fontFamily: getComputedStyle(document.body).fontFamily, colorPrimary: v('--red', '#ed1c24'),
      colorText: v('--text', '#111111'), colorBackground: v('--bg', '#ffffff'), borderRadius: '12px' } };
  }
  const FEHLER = {
    'Name fehlt': 'Bitte gib deinen Vor- und Nachnamen ein.',
    'Adresse unvollständig': 'Bitte gib deine vollständige Adresse ein.',
    'Schon bezahlt': 'Dieses Teil ist schon bezahlt.',
    'Das Teil ist nicht mehr verfügbar': 'Das Teil ist leider nicht mehr verfügbar.',
    'Der Verkäufer kann noch keine Zahlungen annehmen': 'Der Verkäufer kann gerade noch keine Zahlungen annehmen.',
    'Das Angebot ist nicht angenommen': 'Das Angebot ist nicht mehr angenommen.',
    'AGB fehlen': 'Bitte akzeptiere die AGB und die Widerrufsbelehrung.',
    'PayPal geht hier nicht': 'PayPal geht nur bis 100 €. Bitte zahl mit Karte.',
    'Die Zahlung wird noch geprüft': 'Die Zahlung wird noch geprüft. Du siehst den Stand gleich im Chat.',
  };
  // PayPal nur, wenn der Server es anbietet, bis zum Höchstbetrag und nur im Browser (die iPhone-App kann nicht zurückgeleitet werden)
  const mitPaypal = () => $('ksArt').querySelector('[value=paypal]').checked;
  function zahlart() {
    const d = ctx && ctx.daten, v = variante();
    const geht = !!(d && v && d.paypal_bis && v.gesamt <= d.paypal_bis && /^https?:$/.test(location.protocol));
    if (!geht) $('ksArt').querySelector('[value=card]').checked = true;
    $('ksArt').hidden = !geht;
    $('ksPaypalHinweis').hidden = !mitPaypal();
    $('ksZahlung').hidden = mitPaypal();
  }
  // Zurück von PayPal (oder der Bank): nachfragen, ob bezahlt ist, und die Angaben aus der Adresszeile nehmen
  async function rueckkehr() {
    const q = new URLSearchParams(location.search), offer = q.get('kauf');
    if (!offer) return;
    const fehlgeschlagen = q.get('redirect_status') === 'failed';
    try {
      const r = await call('bestaetigen', { offer });
      for (const k of ['kauf', 'payment_intent', 'payment_intent_client_secret', 'redirect_status']) q.delete(k);
      history.replaceState(null, '', location.pathname + (q.toString() ? '?' + q : '') + location.hash);
      toast(r.status === 'bezahlt' ? 'Bezahlt. Der Verkäufer verschickt jetzt dein Teil.' : r.status === 'erstattet' ? 'Leider war jemand schneller. Du bekommst dein Geld automatisch zurück.'
        : fehlgeschlagen ? 'Die Zahlung hat nicht geklappt.' : 'Die Zahlung wird noch geprüft. Du siehst den Stand gleich im Chat.');
    } catch (e) { console.error(e); } // bleibt in der Adresszeile: beim nächsten Laden nochmal
  }
  // Preisübersicht passend zum Käuferschutz-Haken: Beträge kommen vom Server (mit und ohne Schutz), hier wird nur umgeschaltet
  const variante = () => (ctx && ctx.daten ? ctx.daten[$('ksSchutzJa').checked ? 'mit' : 'ohne'] : null);
  function preise() {
    const d = ctx && ctx.daten, v = variante();
    if (!d || !v) return;
    $('ksArtikel').textContent = euro(d.preis);
    $('ksVersand').textContent = d.versand > 0 ? euro(d.versand) : t('Kostenlos');
    $('ksPlattform').textContent = euro(v.plattform);
    $('ksSchutzZeile').hidden = !v.schutz;
    $('ksSchutz').textContent = euro(v.schutz);
    $('ksSumme').textContent = euro(v.gesamt);
    $('ksGesamt').textContent = euro(v.gesamt);
    $('ksSchutzText').textContent = 'Ich möchte den Käuferschutz für ' + euro(d.mit.schutz) + ' buchen';
    if (elements) elements.update({ amount: v.gesamt }); // Stripes Zahlungsfeld kennt immer den aktuellen Betrag
    if (express) express.update({ amount: v.gesamt });
    zahlart();
  }
  const fehler = (t) => { $('ksFehler').textContent = t || ''; if (t) $('ksFehler').scrollIntoView({ block: 'center', behavior: 'smooth' }); };
  function zurueck() {
    const t = ctx && ctx.thread;
    showView('messages');
    if (t && t.id) Profile.openThread(t.row || t);
  }
  async function open(offer, thread) {
    ctx = { offer, thread, daten: null };
    showView('kasse');
    fehler('');
    $('ksZahlen').disabled = true;
    $('ksSchutzJa').checked = false; // Käuferschutz ist freiwillig und nie vorangehakt
    $('ksAgb').checked = false;
    $('ksArt').hidden = true; $('ksPaypalHinweis').hidden = true; $('ksZahlung').hidden = false;
    $('ksArt').querySelector('[value=card]').checked = true;
    elements = null; express = null; adressFeld = null;
    $('ksExpress').replaceChildren(); $('ksOder').hidden = true;
    $('ksAdresse').replaceChildren();
    $('ksName').textContent = 'Wird geladen …'; $('ksInfo').textContent = ''; $('ksTeilPreis').textContent = ''; $('ksBild').hidden = true;
    $('ksZahlung').replaceChildren();
    let d;
    try { d = await call('vorschau'); } catch (e) { fehler(FEHLER[e.message] || 'Der Checkout konnte nicht geladen werden.'); $('ksName').textContent = ''; return; }
    if (!ctx || ctx.offer !== offer) return;
    ctx.daten = d;
    $('ksName').textContent = d.teil.name;
    $('ksInfo').textContent = [d.teil.brand, d.teil.size, d.verkaeufer ? 'von ' + d.verkaeufer : ''].filter(Boolean).join(' · ');
    $('ksTeilPreis').textContent = euro(d.preis);
    if (d.teil.bild) { $('ksBild').src = d.teil.bild; $('ksBild').hidden = false; $('ksBild').onerror = () => { $('ksBild').hidden = true; }; }
    preise();
    try {
      await loadStripe();
      stripe = window.Stripe(d.publishable_key, { locale: (document.documentElement.lang || 'de') === 'en' ? 'en' : 'de' });
      elements = stripe.elements({ mode: 'payment', amount: variante().gesamt, currency: 'eur', paymentMethodTypes: ['card'], onBehalfOf: d.konto, appearance: appearance() });
      // Adressfeld mit Vorschlägen beim Tippen (Google, mit dem Schlüssel von Stripe: nur zusammen mit dem Zahlungsfeld).
      // Modus „billing“: Die Lieferadresse an der Zahlung setzt schon die Funktion „kauf“, das Feld darf sie nicht nochmal schicken.
      // Zuerst die Adresse aus dem Konto (Einstellungen → Konto), sonst die vom letzten Kauf
      const m = await Cloud.address();
      const a = m && (m.strasse || m.plz || m.ort || m.name) ? { name: [m.vorname, m.name].filter(Boolean).join(' '), strasse: m.strasse, plz: m.plz, ort: m.ort } : d.adresse;
      adressFeld = elements.create('address', { mode: 'billing', allowedCountries: ['DE'],
        defaultValues: a ? { name: a.name, address: { line1: a.strasse, postal_code: a.plz, city: a.ort, country: 'DE' } } : { address: { country: 'DE' } } });
      adressFeld.mount('#ksAdresse');
      // Apple Pay und Google Pay stehen als eigene Knöpfe oben, deshalb nicht nochmal im Zahlungsfeld
      elements.create('payment', { layout: 'tabs', fields: { billingDetails: { address: 'auto' } }, wallets: { applePay: 'never', googlePay: 'never', link: 'never' } }).mount('#ksZahlung');
      expressKnoepfe(d);
      $('ksZahlen').disabled = false;
    } catch (e) { fehler('Das Zahlungsfeld konnte nicht geladen werden. Prüf deine Verbindung.'); }
  }
  // Apple Pay / Google Pay: eigene Elements-Gruppe, damit das leere Kartenfeld dabei nicht geprüft wird.
  // Stripe zeigt die Knöpfe nur, wenn Gerät und Browser es können (und die Domain bei Stripe angemeldet ist).
  function expressKnoepfe(d) {
    express = stripe.elements({ mode: 'payment', amount: variante().gesamt, currency: 'eur', paymentMethodTypes: ['card'], onBehalfOf: d.konto, appearance: appearance() });
    const knopf = express.create('expressCheckout', { buttonHeight: 48, paymentMethods: { link: 'never', paypal: 'never', amazonPay: 'never', klarna: 'never' } });
    knopf.on('ready', (e) => { $('ksOder').hidden = !e.availablePaymentMethods; });
    // Ohne resolve() öffnet sich das Bezahlfenster nicht: erst die Pflicht-Haken
    knopf.on('click', (e) => {
      if (!$('ksAgb').checked) { fehler(FEHLER['AGB fehlen']); return; }
      fehler('');
      e.resolve();
    });
    knopf.on('confirm', zahlenExpress);
    knopf.mount('#ksExpress');
  }
  // Lieferadresse aus dem Feld in der Kasse; null, solange sie nicht vollständig ist
  async function lieferadresse() {
    const { complete, value } = await adressFeld.getValue();
    const ad = value.address || {};
    return complete ? { name: (value.name || '').trim(), strasse: [ad.line1, ad.line2].filter(Boolean).join(', '), plz: (ad.postal_code || '').trim(), ort: (ad.city || '').trim() } : null;
  }
  // Zahlung bei Stripe bestätigen und nachfragen, ob sie durch ist
  async function abschliessen(gruppe, clientSecret) {
    const { error } = await stripe.confirmPayment({ elements: gruppe, clientSecret, redirect: 'if_required',
      confirmParams: { return_url: location.origin + location.pathname + '?kauf=' + ctx.offer } });
    if (error) { fehler(error.message || 'Die Zahlung hat nicht geklappt.'); return; }
    // Stripe meldet „bezahlt“ manchmal einen Moment später: kurz nachfragen
    let r = null;
    for (let i = 0; i < 5; i++) { r = await call('bestaetigen'); if (r.status !== 'offen') break; await new Promise((ok) => setTimeout(ok, 1500)); }
    if (r && r.status === 'bezahlt') { toast('Bezahlt. Der Verkäufer verschickt jetzt dein Teil.'); zurueck(); }
    else if (r && r.status === 'erstattet') { toast('Leider war jemand schneller. Du bekommst dein Geld automatisch zurück.'); zurueck(); }
    else fehler('Die Zahlung wird noch geprüft. Du siehst den Stand gleich im Chat.');
  }
  // Erstellt die Zahlung auf dem Server; null, wenn sich der Preis inzwischen geändert hat
  async function anlegen(adresse, zahlart) {
    const z = await call('zahlen', { adresse, schutz: $('ksSchutzJa').checked, agb: true, zahlart });
    if (z.gesamt === variante().gesamt) return z;
    fehler('Der Preis hat sich geändert. Bitte prüf die Übersicht und tipp nochmal auf Zahlen.');
    return null;
  }
  async function zahlenExpress(e) {
    const abbrechen = () => e.paymentFailed({ reason: 'fail' }); // schließt das Apple-/Google-Pay-Fenster
    try {
      const { error: feld } = await express.submit();
      if (feld) { abbrechen(); fehler(feld.message); return; }
      const adresse = await lieferadresse();
      if (!adresse) { abbrechen(); fehler(FEHLER['Adresse unvollständig']); return; }
      const z = await anlegen(adresse, 'card');
      if (!z) { abbrechen(); return; }
      await abschliessen(express, z.client_secret);
    } catch (err) {
      abbrechen();
      fehler(FEHLER[err && err.message] || 'Das hat nicht geklappt. Versuch es gleich nochmal.');
    }
  }
  async function zahlen() {
    if (!ctx || !ctx.daten || !elements || !adressFeld) return;
    // Pflicht: AGB und Widerrufsbelehrung. Der Käuferschutz ist freiwillig (ohne Haken: kein Schutz, kein Geld-zurück-Verfahren)
    if (!$('ksAgb').checked) { fehler(FEHLER['AGB fehlen']); return; }
    fehler('');
    const btn = $('ksZahlen');
    btn.disabled = true; btn.textContent = 'Wird bezahlt …';
    try {
      const paypal = mitPaypal();
      if (!paypal) { // bei PayPal ist das Kartenfeld ausgeblendet und wird nicht geprüft
        const { error: feld } = await elements.submit();
        if (feld) { fehler(feld.message); return; }
      }
      const adresse = await lieferadresse();
      if (!adresse) { fehler(FEHLER['Adresse unvollständig']); return; }
      const z = await anlegen(adresse, paypal ? 'paypal' : 'card');
      if (!z) return;
      if (paypal) { // verlässt die Seite; weiter geht es in rueckkehr()
        const { error } = await stripe.confirmPayPalPayment(z.client_secret, { return_url: location.origin + location.pathname + '?kauf=' + ctx.offer });
        if (error) fehler(error.message || 'Die Zahlung hat nicht geklappt.');
        return;
      }
      await abschliessen(elements, z.client_secret);
    } catch (e) {
      fehler(FEHLER[e && e.message] || 'Das hat nicht geklappt. Versuch es gleich nochmal.');
    } finally {
      btn.disabled = false; btn.textContent = 'Zahlen';
    }
  }
  $('ksZahlen').addEventListener('click', zahlen);
  $('ksZurueck').addEventListener('click', zurueck);
  $('ksSchutzJa').addEventListener('change', () => { fehler(''); preise(); });
  $('ksArt').addEventListener('change', () => { fehler(''); zahlart(); });
  $('ksAgb').addEventListener('change', () => fehler(''));
  $('ksSchutzInfo').addEventListener('click', () => askConfirm('Der Käuferschutz ist freiwillig. Mit ihm bekommst du dein Geld zurück, wenn das Teil nicht ankommt, '
    + 'beim Versand beschädigt wurde oder deutlich von der Beschreibung abweicht (zum Beispiel eine Fälschung). Dafür stellst du in der App einen Antrag, '
    + 'bevor das Geld an den Verkäufer geht. Ohne Käuferschutz gibt es kein Geld-zurück-Verfahren über JAWNZ. '
    + 'Er kostet 1,5 % vom Artikelpreis, mindestens 1 €.', 'Verstanden', true));
  $('ksPlattformInfo').addEventListener('click', () => askConfirm('Die Plattformgebühr fällt bei jedem Kauf in der App an, egal wie du bezahlst. '
    + 'Damit bezahlen wir die sichere Zahlungsabwicklung und den Betrieb von JAWNZ. Sie beträgt 2 % vom Artikelpreis + 0,25 €, mindestens 1 €. '
    + 'Der Verkäufer zahlt keine Gebühren.', 'Verstanden', true));
  return { open, rueckkehr };
})();

/* ---------- Benachrichtigungen (Glocke neben den Einstellungen; Server: Migration 0103) ----------
   Neue Follower und Verkäufe. Fehlt die Migration oder ist man offline, bleibt die Glocke einfach weg bzw. wie sie war. */
function setBellCount(n) {
  const b = $('bellN');
  b.hidden = n < 1;
  b.textContent = n > 99 ? '99+' : String(n);
  $('bellBtn').setAttribute('aria-label', n > 0 ? 'Benachrichtigungen, ' + n + ' neu' : 'Benachrichtigungen');
}
async function refreshBell() {
  const btn = $('bellBtn');
  if (!Cloud.user()) { btn.hidden = true; setBellCount(0); return; }
  const sb = Cloud.client();
  if (!sb || !navigator.onLine) return;
  try {
    const { data, error } = await sb.rpc('my_notification_unread');
    if (error) { btn.hidden = true; return; } // Migration 0103 fehlt noch: keine Glocke
    btn.hidden = false;
    setBellCount(Number(data) || 0);
  } catch (e) { /* kein Netz */ }
}
function notifGo(link) {
  if (!link) return;
  if (link.charAt(0) === '#') location.hash = link; else if (typeof showView === 'function') showView(link);
}
async function openNotifs() {
  const dlg = $('notifDialog'), list = $('notifList');
  list.replaceChildren();
  const msg = (t) => { const p = document.createElement('p'); p.className = 'muted'; p.textContent = t; list.append(p); };
  if (!dlg.open) dlg.showModal();
  const sb = Cloud.client();
  if (!sb || !navigator.onLine) return msg('Zum Ansehen brauchst du eine Internetverbindung.');
  let rows;
  try {
    const { data, error } = await sb.rpc('my_notifications');
    if (error || !Array.isArray(data)) throw error || new Error('Antwort fehlt');
    rows = data;
  } catch (e) { console.error(e); return msg('Die Benachrichtigungen konnten nicht geladen werden.'); }
  if (!rows.length) return msg('Noch keine Benachrichtigungen.');
  for (const n of rows) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'notif-item' + (n.unread ? ' unread' : '');
    const t = document.createElement('b'); t.textContent = n.title;
    const x = document.createElement('span'); x.textContent = n.body; x.setAttribute('data-no-i18n', '');
    const d = document.createElement('small'); d.className = 'muted'; d.textContent = commentTime(n.created_at);
    b.append(t, d, x);
    b.onclick = () => { dlg.close(); notifGo(n.link); };
    list.append(b);
  }
  if (rows.some((n) => n.unread)) { // Zahl an der Glocke verschwindet, die Einträge bleiben in dieser Ansicht noch hervorgehoben
    setBellCount(0);
    sb.rpc('mark_notifications_read').then(() => {}, () => {});
  }
}
$('bellBtn').onclick = openNotifs;
$('notifClose').onclick = () => $('notifDialog').close();
document.addEventListener('visibilitychange', () => { if (!document.hidden) refreshBell(); });
setInterval(() => { if (!document.hidden) refreshBell(); }, 120000);
