// Kommentare unter einem Teil (Server: Migration 0065). Fehlt sie oder ist man offline, bleibt der Bereich einfach weg.
const COMMENTS_SHOWN = 3;
// „gerade eben“, „5 Min.“, „3 Std.“, danach das Datum
function commentTime(t, now = Date.now()) {
  const min = Math.floor((now - new Date(t).getTime()) / 60000);
  if (min < 1) return 'gerade eben';
  if (min < 60) return min + ' Min.';
  if (min < 24 * 60) return Math.floor(min / 60) + ' Std.';
  const d = new Date(t);
  return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === new Date(now).getFullYear() ? {} : { year: '2-digit' }) });
}
// Adresse zum Weiterschicken: in der iPhone-App läuft die Seite unter einer internen Adresse, dort zählt jawnz.de
function shareBase(loc = location, app = !!window.Capacitor) {
  return !app && /^https?:$/.test(loc.protocol) ? loc.origin + loc.pathname : 'https://jawnz.de/';
}
// Link zum Teilen: auf jawnz.de die kurze Adresse (damit WhatsApp & Co. eine Vorschau mit Bild zeigen), sonst die Adresse mit #
function shareUrl(kind, name, id, base = shareBase()) {
  const clean = /^https:\/\/(www\.)?jawnz\.de\//.test(base) ? 'https://jawnz.de' : null;
  if (kind === 'u') return clean ? clean + '/@' + name + '?v=2' : base + '#/u/' + name; // „?v=2“: neue (kleine) Vorschau
  // „?v=2“ bei Outfits: WhatsApp merkt sich die Vorschau je Link, so holt es für früher geteilte Outfits die neue
  return clean ? clean + (kind === 'i' ? '/items/' : '/outfits/') + name + '/' + id + (kind === 'o' ? '?v=2' : '') : base + '#/' + kind + '/' + name + '/' + id;
}
async function shareLink(url) {
  if (navigator.share) {
    try { await navigator.share({ url }); return; } catch (e) { if (e.name === 'AbortError') return; /* sonst kopieren */ }
  }
  try { await navigator.clipboard.writeText(url); toast('Link kopiert'); }
  catch (e) { askConfirm(url, 'OK', true); } // Kopieren gesperrt: Link zum Abschreiben zeigen
}
// Fenster hinter den drei Punkten: nur die Knöpfe, für die es eine Aktion gibt
function openCommentMenu(actions) {
  const d = $('commentMenu');
  for (const [btn, fn] of [['cmShare', actions.share], ['cmReport', actions.report], ['cmDelete', actions.remove]]) {
    $(btn).hidden = !fn;
    $(btn).onclick = fn ? () => { d.close(); fn(); } : null;
  }
  $('cmCancel').onclick = () => d.close();
  d.showModal();
}
// focus: Nummer eines Kommentars aus einem geteilten Link, er wird gezeigt und hervorgehoben
function commentsBox(owner, id, focus) {
  const make = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // immer textContent: Texte anderer sind nie HTML
    return e;
  };
  const button = (cls, text, onclick) => { const b = make('button', cls, text); b.type = 'button'; b.onclick = onclick; return b; };
  const raw = (node) => { node.setAttribute('data-no-i18n', ''); return node; }; // Namen und Texte von Leuten nie übersetzen
  const box = make('div', 'comments');
  box.hidden = true;
  const sb = Cloud.client();
  if (!sb || !navigator.onLine) return box;

  const head = make('h3', null, 'Kommentare');
  const count = make('span', 'com-count muted');
  head.append(count);
  const more = button('linkish com-all', '', () => { all = true; paint(); });
  const list = make('ul', 'com-list');
  const empty = make('p', 'com-empty muted small', 'Noch keine Kommentare.');

  const form = make('div', 'com-form'); // kein <form>: das Fenster „Teil“ ist selbst schon eines
  const input = make('input');
  input.type = 'text'; input.maxLength = 500; input.autocomplete = 'off'; input.enterKeyHint = 'send';
  input.placeholder = 'Kommentar schreiben …'; input.setAttribute('aria-label', 'Kommentar schreiben …');
  const send = button('btn primary com-send', 'Senden', () => submit());
  send.disabled = true;
  form.append(input, send);
  const login = button('btn full com-login', 'Anmelden, um zu kommentieren', () => { box.closest('dialog')?.close(); Cloud.showAuth(false); });
  box.append(head, more, list, empty, form, login);

  let data = null, all = false, busy = false;
  const hidden = new Set(); // gerade gemeldete Kommentare sieht man nicht mehr
  const fail = (e) => { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); };
  const open = (name) => { box.closest('dialog')?.close(); location.hash = '#/u/' + name; };

  function row(c) {
    const li = make('li', 'com');
    li.dataset.id = c.id;
    const face = button('com-face', null, () => open(c.user));
    face.setAttribute('aria-label', c.user); face.setAttribute('data-no-i18n', '');
    face.append(Profile.avatarFor(c.user));
    const main = make('div', 'com-main');
    const text = make('p', 'com-text');
    text.append(raw(button('com-user', c.user, () => open(c.user))), ' ', raw(make('span', null, c.body)));
    const meta = make('div', 'com-meta');
    meta.append(make('span', 'muted', commentTime(c.at)));
    const me = Cloud.user();
    if (!c.mine && data.open) {
      meta.append(button('com-action', 'Antworten', () => {
        if (!Cloud.user()) return Cloud.showAuth(false);
        input.value = '@' + c.user + ' ' + input.value.replace(/^\s*(@\S+\s*)?/, '');
        send.disabled = false;
        input.focus();
      }));
    }
    const actions = {
      share: data.open ? () => shareLink(shareBase() + '#/i/' + owner + '/' + id + '/k/' + c.id) : null,
      report: me && !c.mine ? () => Profile.reportComment(c.user, { id: c.id, body: c.body, done: () => { hidden.add(c.id); paint(); } }) : null,
      remove: c.can_delete ? () => remove(c) : null,
    };
    if (actions.share || actions.report || actions.remove) {
      const dots = button('com-more', '•••', () => openCommentMenu(actions));
      dots.setAttribute('aria-label', 'Mehr');
      meta.append(dots);
    }
    main.append(text, meta);
    li.append(face, main);
    return li;
  }
  function paint() {
    const shown = data.list.filter((c) => !hidden.has(c.id));
    const total = Math.max(0, data.total - hidden.size);
    box.hidden = !data.open && !shown.length; // privates Teil ohne Kommentare: nichts zeigen
    count.textContent = total ? ' · ' + total : '';
    more.hidden = all || shown.length <= COMMENTS_SHOWN;
    more.textContent = 'Alle ' + total + ' Kommentare ansehen';
    list.replaceChildren(...(all ? shown : shown.slice(-COMMENTS_SHOWN)).map(row));
    empty.hidden = shown.length > 0;
    form.hidden = !data.open || !Cloud.user();
    login.hidden = !data.open || !!Cloud.user();
  }
  async function load() {
    const r = await sb.rpc('item_comments', { p_username: owner, p_id: id });
    if (r.error) throw r.error;
    if (!r.data || !Array.isArray(r.data.list)) { box.hidden = true; return; }
    data = r.data;
    paint();
    if (focus) { showFocus(focus); focus = null; }
  }
  function showFocus(cid) {
    if (!data.list.some((c) => c.id === cid)) return toast('Diesen Kommentar gibt es nicht mehr.');
    all = true;
    paint();
    const li = [...list.children].find((x) => x.dataset.id === cid);
    li.classList.add('com-focus');
    setTimeout(() => li.scrollIntoView({ block: 'center' }), 400); // erst wenn die Seite steht
  }
  async function remove(c) {
    if (!(await askConfirm('Kommentar löschen?'))) return;
    try {
      const r = await sb.rpc('delete_item_comment', { p_comment: c.id });
      if (r.error) throw r.error;
      await load();
    } catch (e) { fail(e); }
  }
  input.oninput = () => { send.disabled = busy || !input.value.trim(); };
  input.onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); submit(); } };
  async function submit() {
    const text = input.value.trim();
    if (!text || busy) return;
    busy = true; send.disabled = true;
    try {
      const r = await sb.rpc('add_item_comment', { p_username: owner, p_id: id, p_body: text });
      if (r.error) throw r.error;
      input.value = '';
      if (r.data && Array.isArray(r.data.list)) { data = r.data; paint(); }
      input.blur(); // Tastatur zu, damit man den Kommentar sieht
    } catch (err) { fail(err); }
    busy = false; input.oninput();
  }

  load().catch((e) => console.warn('Kommentare nicht geladen', e));
  return box;
}

/* ---------- Likes und Aufrufe (Server: Migration 0068) ----------
   Likes: Zahl der Merker eines öffentlichen Teils, sieht jeder (nie wer). Aufrufe: sieht nur der Besitzer an seinem Teil.
   Fehlt die Migration oder ist man offline, bleibt die Zahl einfach weg. */
const likeLabel = (n) => (n === 1 ? '1 Person hat es gemerkt' : n.toLocaleString('de-DE') + ' Personen haben es gemerkt');
const viewLabel = (n) => (n === 1 ? '1 Aufruf' : n.toLocaleString('de-DE') + ' Aufrufe');
// Likes vieler Teile in einer Anfrage (Feed-Karten): keys = „benutzername/teil-id“, Antwort {key: Zahl}
async function fetchLikes(keys) {
  const sb = Cloud.client();
  if (!sb || !keys.length || !navigator.onLine) return null;
  try {
    const { data, error } = await sb.rpc('item_like_counts', { p_keys: keys.slice(0, 80) });
    return error || !data || typeof data !== 'object' ? null : data; // null: nicht erreichbar, dann keine Zahl zeigen
  } catch (e) { return null; }
}
// Sammelt Wünsche der Karten und fragt sie gemeinsam ab; show(n) wird nur bei n > 0 gerufen
const likeQueue = [];
function likesFor(key, show) {
  likeQueue.push([key, show]);
  if (likeQueue.length > 1) return;
  setTimeout(async () => {
    const batch = likeQueue.splice(0);
    const got = await fetchLikes([...new Set(batch.map(([k]) => k))]);
    for (const [k, fn] of batch) if (got && got[k] > 0) fn(got[k]);
  }, 40);
}
// Kleine Zeile mit Herz und Zahl für eine Feed-Karte
function likeBadge(n) {
  const b = document.createElement('span');
  b.className = 'feed-likes';
  b.textContent = '♥ ' + n.toLocaleString('de-DE');
  b.title = likeLabel(n);
  b.setAttribute('data-no-i18n', '');
  return b;
}
// Block auf der Teil-Seite: Likes für alle, Aufrufe nur wenn `own` (eigenes öffentliches Teil). box.bump(±1) passt die Likes nach „Merken“ an.
// Zahlen zu eigenen Teilen (Likes, Aufrufe, Legit-Check) vom letzten Mal: sie stehen sofort da, nichts schiebt sich nachträglich rein
const itemNumbers = {
  get(id) { try { return JSON.parse(localStorage.getItem('jawnz-zahlen'))[id] || {}; } catch (e) { return {}; } },
  set(id, patch) {
    try {
      const all = JSON.parse(localStorage.getItem('jawnz-zahlen')) || {};
      all[id] = { ...all[id], ...patch };
      localStorage.setItem('jawnz-zahlen', JSON.stringify(all));
    } catch (e) { /* dann beim nächsten Mal wieder mit 0 */ }
  },
};
// sofort (Fenster des eigenen Teils): beide Zeilen stehen gleich mit den Zahlen vom letzten Mal da
function itemStatsBox(owner, id, own, sofort) {
  const box = document.createElement('div');
  box.className = 'item-stats';
  box.hidden = true;
  const likes = document.createElement('p'), views = document.createElement('p');
  likes.className = 'item-likes'; views.className = 'item-views';
  likes.hidden = views.hidden = true;
  box.append(likes, views);
  // Zeichen und Text getrennt, damit der Text für sich übersetzt werden kann
  const SVG = {
    heart: '<path d="M12 6.7 10.4 4.9C9.5 4 8.4 3.5 7.15 3.5 4.6 3.5 2.5 5.6 2.5 8.15c0 1.15.45 2.25 1.2 3.05L12 20.3l8.3-9.1c.75-.8 1.2-1.9 1.2-3.05 0-2.55-2.1-4.65-4.65-4.65-1.25 0-2.35.5-3.25 1.4z" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/>',
    eye: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="1.8"/>',
  };
  // Kleines Zeichen wie das Herz auf den Karten (gleiche Form, rot bei Likes)
  const icon = (name) => { const s = document.createElement('span'); s.className = 'stat-ic ' + name; s.setAttribute('aria-hidden', 'true'); s.innerHTML = '<svg viewBox="0 0 24 24" width="18" height="18">' + SVG[name] + '</svg>'; return s; };
  const label = (t) => { const s = document.createElement('span'); s.textContent = t; return s; };
  let n = 0, loaded = false;
  const paint = () => {
    likes.hidden = n < 1 && !own; // der Besitzer sieht auch „0 Personen“, andere nur echte Likes
    likes.replaceChildren(...(likes.hidden ? [] : [icon('heart'), label(likeLabel(n))]));
    box.hidden = likes.hidden && views.hidden;
  };
  box.bump = (d) => { if (loaded) { n = Math.max(0, n + d); paint(); } };
  const showViews = (v) => {
    views.replaceChildren(icon('eye'), label(viewLabel(v)));
    views.hidden = false;
    box.hidden = false;
  };
  if (own && sofort) { const last = itemNumbers.get(id); n = last.likes || 0; paint(); showViews(last.views || 0); }
  fetchLikes([owner + '/' + id]).then((got) => { if (!got) return; n = got[owner.toLowerCase() + '/' + id] || got[owner + '/' + id] || 0; loaded = true; paint(); if (own) itemNumbers.set(id, { likes: n }); });
  if (own && Cloud.client() && navigator.onLine) {
    Cloud.client().rpc('item_views', { p_id: id }).then((r) => {
      if (r.error || r.data == null) return;
      showViews(Number(r.data));
      itemNumbers.set(id, { views: Number(r.data) });
    }, () => {});
  }
  return box;
}
