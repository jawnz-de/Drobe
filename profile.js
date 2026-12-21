// Öffentliche Profile: Ansicht für Gäste und Besucher (#/u/<name>), Vorschau des eigenen Profils.
// Besucher bekommen Daten nur über die Funktion `public_profile` auf dem Server (siehe supabase-phase3.sql):
// Was nicht öffentlich ist, wird dort gar nicht erst ausgeliefert. Dieser Code zeigt nur an, was zurückkommt.
const Profile = (() => {
  const parseHash = () => { const m = /^#\/u\/([a-z0-9._-]{3,20})$/i.exec(location.hash); return m ? m[1].toLowerCase() : null; };
  const parseItemHash = () => { const m = /^#\/i\/([a-z0-9._-]{3,20})\/([A-Za-z0-9_-]{1,40})(?:\/k\/([A-Za-z0-9-]{1,40}))?$/.exec(location.hash); return m ? { name: m[1].toLowerCase(), id: m[2], comment: m[3] } : null; }; // „/k/…“: Link auf einen Kommentar
  const parseOutfitHash = () => { const m = /^#\/o\/([a-z0-9._-]{3,20})\/([A-Za-z0-9_-]{1,40})$/.exec(location.hash); return m ? { name: m[1].toLowerCase(), id: m[2] } : null; };
  const parseBrandHash = () => { const m = /^#\/m\/([^/]{1,200})$/.exec(location.hash); try { return m ? decodeURIComponent(m[1]).trim().slice(0, 40) || null : null; } catch (e) { return null; } };
  const parseMineHash = () => { const m = /^#\/t\/([A-Za-z0-9_-]{1,40})$/.exec(location.hash); return m ? m[1] : null; }; // eigenes Teil (nur Handy)
  const brandLink = (name) => '#/m/' + encodeURIComponent(name);
  const outfitLink = (name, id) => '#/o/' + name + '/' + id;
  const itemLink = (name, id) => '#/i/' + name + '/' + id;
  const profileLink = (name) => shareUrl('u', name);
  // Eigenes Outfit teilen (Karte unter Profil → Outfits und Drei Punkte): Link mit Vorschau, nur wenn „Öffentlich“
  const shareOwnOutfit = (o) => {
    const u = Cloud.user();
    if (!u) return toast('Zum Teilen musst du angemeldet sein.');
    return visOf(o) === 'public' ? shareLink(shareUrl('o', u.name, o.id)) : toast('Nur öffentliche Outfits lassen sich teilen. Stelle es zuerst auf „Öffentlich“.');
  };
  // Drei Punkte oben rechts: kleines Fenster in der Ecke mit den Aktionen (Teilen, Melden …)
  const amAdmin = () => { const u = Cloud.user(); return !!(u && adminSet.has(u.name)); };
  // Nur für Admins: alle Fotos des Teils (bzw. das Outfit-Bild) als Dateien laden (Mac: Downloads, iPhone: Teilen-Blatt mit „Bilder sichern“)
  const downloadImage = async (photo, name) => {
    const srcs = Array.isArray(photo) ? photo // eigene Teile: Adressen der gespeicherten Fotos
      : [...(photo.closest('.gallery') || photo).querySelectorAll('img')].map((i) => i.src).filter(Boolean); // mit Galerie: Titelbild und alle weiteren
    if (!srcs.length) return toast('Kein Bild zum Herunterladen.');
    try {
      const base = String(name || 'jawnz').replace(/[^\wäöüÄÖÜß-]+/g, '_') || 'jawnz';
      const files = await Promise.all(srcs.map(async (src, n) => {
        const blob = await (await fetch(src)).blob();
        const ext = (blob.type.split('/')[1] || 'jpg').replace('jpeg', 'jpg').replace(/[^a-z0-9]/g, '');
        return new File([blob], base + (n ? '-' + (n + 1) : '') + '.' + ext, { type: blob.type });
      }));
      if (/iPhone|iPad/.test(navigator.userAgent) && navigator.canShare && navigator.canShare({ files })) { await navigator.share({ files }); return; }
      for (const file of files) {
        const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
        document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
        await new Promise((r) => setTimeout(r, 300)); // direkt hintereinander verschluckt der Browser einzelne Dateien
      }
    } catch (e) { if (e && e.name !== 'AbortError') toast('Das Bild ließ sich nicht herunterladen.'); }
  };
  const moreMenu = (box, entries) => {
    const wrap = document.createElement('div');
    wrap.className = 'dots';
    const btn = document.createElement('button');
    btn.type = 'button'; btn.className = 'dots-btn'; btn.setAttribute('aria-label', 'Mehr'); btn.setAttribute('aria-haspopup', 'menu'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><circle cx="5" cy="12" r="2" fill="currentColor"/><circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>';
    const pop = document.createElement('div');
    pop.className = 'dots-pop'; pop.setAttribute('role', 'menu'); pop.hidden = true;
    const close = () => { pop.hidden = true; btn.setAttribute('aria-expanded', 'false'); document.removeEventListener('pointerdown', away, true); document.removeEventListener('keydown', esc, true); };
    const away = (e) => { if (!wrap.contains(e.target)) close(); };
    const esc = (e) => { if (e.key === 'Escape') { close(); btn.focus(); } };
    const labels = [];
    const gated = [];
    for (const [label, fn, show] of entries) {
      const b = document.createElement('button');
      if (show) { gated.push([b, show]); b.hidden = true; }
      b.type = 'button'; b.className = 'dots-item'; b.setAttribute('role', 'menuitem'); b.textContent = typeof label === 'function' ? label() : label;
      if (typeof label === 'function') labels.push([b, label]);
      b.onclick = () => { close(); fn(); };
      pop.append(b);
    }
    btn.onclick = () => {
      if (!pop.hidden) return close();
      for (const [b, f] of gated) b.hidden = !f();
      for (const [b, f] of labels) b.textContent = f(); // z. B. „Sperren“ / „Entsperren“ je nach Stand
      pop.hidden = false; btn.setAttribute('aria-expanded', 'true');
      document.addEventListener('pointerdown', away, true); document.addEventListener('keydown', esc, true);
    };
    wrap.append(btn, pop);
    box.append(wrap);
    return wrap;
  };
  const el = (tag, cls, text) => {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text != null) e.textContent = text; // immer textContent: Inhalte anderer Nutzer sind nie HTML
    return e;
  };
  const body = document.body;
  let viewing = false;
  let started = false;

  /* ---------- Öffentliche Ansicht ---------- */
  // Bild-Links 50 Minuten merken (sie gelten 60): beim gleichen Link nimmt der Browser das Foto aus seinem Speicher
  const LINKS = 'jawnz-links', LINK_MS = 50 * 60 * 1000;
  let links = null; // { uid, map: { pfad: [link, bis] } }, je Konto getrennt
  async function signPaths(sb, paths) {
    const uid = (Cloud.user() || {}).id || '', now = Date.now();
    if (!links) { try { links = JSON.parse(localStorage.getItem(LINKS)); } catch (e) { /* neu anfangen */ } }
    if (!links || links.uid !== uid) links = { uid, map: {} };
    const map = links.map, out = {}, ask = [];
    for (const p of paths) { if (map[p] && map[p][1] > now) out[p] = map[p][0]; else ask.push(p); }
    if (!ask.length) return out;
    const { data } = await sb.storage.from('images').createSignedUrls(ask, 3600);
    for (const r of data || []) if (r.signedUrl && r.path) { out[r.path] = r.signedUrl; map[r.path] = [r.signedUrl, now + LINK_MS]; }
    const keep = Object.entries(map).filter(([, v]) => v[1] > now).slice(-1000);
    links.map = Object.fromEntries(keep);
    try { localStorage.setItem(LINKS, JSON.stringify(links)); } catch (e) { /* Speicher voll: dann nur für diesen Besuch */ }
    return out;
  }
  const forgetLinks = () => { links = null; try { localStorage.removeItem(LINKS); } catch (e) { /* egal */ } };
  async function signedUrls(sb, paths) {
    const out = {};
    for (let attempt = 0; attempt < 3; attempt++) { // fehlende Links (kurzer Netzfehler) werden noch zweimal angefragt
      const todo = [...new Set(paths)].filter((x) => x && !out[x]);
      if (!todo.length) break;
      if (attempt) await new Promise((r) => setTimeout(r, 600 * attempt));
      for (let i = 0; i < todo.length; i += 200) {
        try {
          Object.assign(out, await signPaths(sb, todo.slice(i, i + 200)));
        } catch (e) { /* nächster Versuch */ }
      }
    }
    for (const p of paths) if (p && !out[p]) out[p] = emptyLink('images', p); // die Bild-Absicherung holt ihn später
    return out;
  }
  // Raster und Feed laden die kleine Vorschau (…-t); gibt es sie noch nicht, kommt das große Bild
  async function thumbUrls(sb, paths) {
    const out = {};
    const uniq = [...new Set(paths)].filter(Boolean);
    for (let i = 0; i < uniq.length; i += 200) {
      try {
        const part = uniq.slice(i, i + 200);
        const got = await signPaths(sb, part.map((x) => x + '-t'));
        for (const [path, url] of Object.entries(got)) out[path.slice(0, -2)] = url;
      } catch (e) { /* dann das große Bild */ }
    }
    const rest = uniq.filter((x) => !out[x]);
    if (rest.length) Object.assign(out, await signedUrls(sb, rest));
    return out;
  }
  // Weitere Fotos eines Teils („…-p1“ bis „…-p7“): es zeigt sich nur, wofür der Speicher einen Link ausstellt, also was es gibt und was man sehen darf
  async function extraUrls(sb, path) {
    try {
      const paths = Array.from({ length: MAX_EXTRAS }, (_, i) => `${path}-p${i + 1}`);
      const { data } = await sb.storage.from('images').createSignedUrls(paths, 3600);
      const by = new Map((data || []).filter((r) => r.signedUrl).map((r) => [r.path, r.signedUrl]));
      const out = [];
      for (const p of paths) { if (!by.has(p)) break; out.push(by.get(p)); }
      return out;
    } catch (e) { return []; }
  }
  const money = (n) => Number(n).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
  const raw = (node) => { node.setAttribute('data-no-i18n', ''); return node; }; // Namen und Texte von Leuten nie übersetzen

  // Kompakte Karte für „Teile in diesem Outfit“ (am Handy als Zeile); überall sonst steht die Feed-Karte
  function card(rec, urls, open) {
    const c = el('div', 'card');
    const img = el('button', 'img');
    img.type = 'button';
    img.onclick = open;
    img.setAttribute('aria-label', (rec.name || 'Teil') + ' ansehen');
    if (urls[rec.path]) { const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.dataset.cat = rec.category || ''; i.src = urls[rec.path]; img.append(i); }
    const meta = el('div', 'meta');
    meta.append(raw(el('b', null, rec.name || '')));
    const sub = [rec.brand, rec.size].filter(Boolean).join(' · ');
    if (sub) meta.append(el('span', null, sub));
    if (rec.vis === 'sale' && rec.price != null) meta.append(el('b', 'feed-price', money(rec.price)));
    if (rec.by) { // Teil von jemand anderem (Outfit mit gemerkten Teilen): Person nennen
      const by = el('span', 'card-by');
      by.append(el('span', null, 'von'), ' ', nameTag(raw(el('b', null, rec.by)), rec.by));
      meta.append(by);
    }
    c.append(img, meta);
    return c;
  }
  function section(title, cards, cls) {
    const s = el('div', 'pub-section');
    s.append(el('h3', null, title));
    const g = el('div', 'grid' + (cls ? ' ' + cls : ''));
    g.append(...cards);
    s.append(g);
    return s;
  }

  // Hinweis in der öffentlichen Ansicht: Ladeanzeige, Fehler mit „Nochmal versuchen“ oder schlichter Text
  function message(box, text, opts = {}) {
    box.querySelector('.pub-msg')?.remove();
    if (opts.loading && !opts.skel) { const l = el('div', 'loading pub-msg'); l.setAttribute('role', 'status'); l.append(el('span', 'spinner'), el('span', null, text)); return box.append(l); }
    if (opts.loading) { const l = el('div', 'pub-skel pub-msg'); l.setAttribute('role', 'status'); l.setAttribute('aria-label', text); l.innerHTML = '<div class="skeleton sk-head"></div><div class="skeleton line"></div><div class="skeleton line short"></div><div class="sk-grid"><div class="skeleton"></div><div class="skeleton"></div><div class="skeleton"></div></div>'; return box.append(l); }
    if (opts.retry) { const n = el('div', 'notice error pub-msg'); n.setAttribute('role', 'alert'); n.append(el('p', null, text)); const b = el('button', 'btn', 'Nochmal versuchen'); b.type = 'button'; b.onclick = opts.retry; n.append(b); return box.append(n); }
    box.append(el('p', 'muted pub-msg', text));
  }

  async function render(name) {
    const box = $('publicView');
    box.replaceChildren();
    const fromAdmin = new URLSearchParams(location.search).get('verwaltung') === name; // aus admin.html geöffnet: Zurück führt dorthin
    const back = el('button', 'btn pub-back back-btn', fromAdmin ? 'Zurück zur Verwaltung' : Cloud.user() ? 'Zurück' : 'Zur Startseite');
    back.type = 'button';
    back.onclick = fromAdmin ? () => { location.href = 'admin.html'; } : leave;
    box.append(back);
    message(box, 'Lade …', { loading: true, skel: true });
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return message(box, 'Zum Ansehen von Profilen brauchst du eine Internetverbindung.', { retry: () => render(name) });
    let data, urls = {};
    try {
      const res = await sb.rpc('public_profile', { p_username: name });
      if (res.error) throw res.error;
      data = res.data;
      if (data && Cloud.user()) await loadBlocks(sb);
      if (data) urls = await thumbUrls(sb, [...data.items, ...data.outfits].map((r) => r.path));
    } catch (e) {
      console.error(e);
      if (name === parseHash()) message(box, 'Das Profil konnte nicht geladen werden.', { retry: () => render(name) });
      return;
    }
    if (name !== parseHash()) return; // inzwischen woanders hin gewechselt
    box.querySelector('.pub-msg')?.remove();
    if (!data) return message(box, 'Dieses Profil gibt es nicht.');

    const me = Cloud.user();
    const own = !!me && me.name === data.username;
    const cnt = (k, one, many) => k + ' ' + (k === 1 ? one : many);
    const head = el('div', 'me-head');
    const av = el('span', 'avatar');
    paintAvatar(av, own ? ownAvatar : null, data.username, true);
    const info = el('div', 'me-info');
    info.append(nameTag(el('strong', null, data.username), data.username));
    { const counts = el('span', 'muted small me-counts'); counts.append(el('span', null, cnt(data.items.length, 'Teil', 'Teile')), el('span', null, cnt(data.outfits.length, 'Outfit', 'Outfits'))); info.append(counts); }
    const social = el('span', 'muted small me-social');
    const fBtn = el('button', 'linkish', data.followers + ' Follower'), gBtn = el('button', 'linkish', 'Folge ich');
    fBtn.type = gBtn.type = 'button';
    social.append(fBtn, gBtn);
    info.append(social);
    let people = null;
    fBtn.onclick = () => openPeople('followers', data.username, people);
    gBtn.onclick = () => openPeople('following', data.username, people);
    fetchPeople(data.username).then((pp) => { if (!pp) return; people = pp; fBtn.textContent = pp.followers.length + ' Follower'; gBtn.textContent = pp.following.length + ' Folge ich'; });
    if (data.bio) info.append(raw(el('span', 'small pub-bio', data.bio)));
    const rvBtn = el('button', 'linkish', '0 Bewertungen');
    rvBtn.type = 'button';
    rvBtn.onclick = () => openReviews(data.username);
    social.append(rvBtn);
    fetchReviews(data.username).then((r) => { if (r && r.count) rvBtn.textContent = ratingText(r); });
    head.append(av, info);
    box.append(head);
    const toggleBlock = async () => {
      const on = !blocked.has(data.username);
      if (on && !(await askConfirm(data.username + ' sperren? Die Person kann dir dann nichts mehr schicken.', 'Sperren'))) return;
      try {
        const { error } = await Cloud.client().rpc('set_block', { p_username: data.username, p_block: on });
        if (error) throw error;
        on ? blocked.add(data.username) : blocked.delete(data.username);
        toast(on ? 'Gesperrt' : 'Entsperrt');
      } catch (e) { console.error(e); toast('Das hat nicht geklappt.'); }
    };
    moreMenu(box, [['Teilen', () => shareLink(profileLink(data.username))],
      ...(own ? [] : [['Melden', me ? () => askReport(data.username, null) : () => Cloud.showAuth(false)]]),
      ...(me && !own ? [[() => (blocked.has(data.username) ? 'Entsperren' : 'Sperren'), toggleBlock]] : [])]);
    if (!own) avatarOf(data.username).then((url) => { if (url) paintAvatar(av, url, data.username, true); });
    if (me && !own) {
      const refreshPeople = () => {
        fetchPeople(data.username).then((pp) => {
          if (!pp) return;
          people = pp;
          fBtn.textContent = pp.followers.length + ' Follower';
          gBtn.textContent = pp.following.length + ' Folge ich';
        });
      };
      const fb = toggle(el('button', 'btn follow-btn'), 'toggle_follow', { p_username: data.username }, follows, data.username, ['Folgen', 'Du folgst'], refreshPeople);
      fb.type = 'button';
      const messageBtn = el('button', 'btn message-btn', 'Nachricht');
      messageBtn.type = 'button';
      messageBtn.onclick = () => openUserChat(data.username);
      head.append(fb, messageBtn);
    }

    // Gleicher Aufbau wie das eigene Profil: Reiter Schrank und Outfits; im Schrank Kategorie-Chips
    if (!data.items.length && !data.outfits.length) { box.append(el('p', 'muted', 'Hier ist noch nichts öffentlich.')); return; }
    const tabs = el('div', 'subtabs');
    tabs.setAttribute('role', 'tablist');
    const pane = el('div');
    let tab = data.items.length || !data.outfits.length ? 'closet' : 'outfits';
    const tabDefs = [['closet', 'Schrank'], ['outfits', 'Outfits']];
    const grid = (cards, cls) => { const g = el('div', 'grid' + (cls ? ' ' + cls : '')); g.append(...cards); return g; };
    // Teile und Outfits sehen überall aus wie im Feed; im Profil ohne die Zeile mit dem Namen, der steht schon oben
    const own1 = (rec) => ({ ...rec, username: data.username });
    const itemTile = (it) => feedCard(own1(it), urls, 'items', { owner: false });
    // Kategorien wie im eigenen Schrank (große Kacheln mit Unterkategorien)
    state.profileFilter = 'Alle';
    const catRow = el('div', 'filter-row'), chips = el('div', 'chips'), catList = el('div');
    chips.id = 'pubFilter';
    catRow.append(chips);
    const paintCats = () => {
      renderChips(chips, 'profileFilter', paintCats);
      const list = byCategory(data.items.filter((i) => matchesFilter(i, state.profileFilter)));
      catList.replaceChildren(list.length ? grid(list.map(itemTile)) : el('p', 'muted', 'Nichts in dieser Kategorie.'));
    };
    // Die Reiter werden nur einmal gebaut, damit der schwarze Strich beim Wechsel gleiten kann (placeIndicator in feed.js)
    const tabBtns = new Map();
    for (const [k, label, count] of tabDefs) {
      const b2 = el('button', 'subtab');
      b2.type = 'button';
      b2.setAttribute('role', 'tab');
      b2.append(label);
      if (count != null) { b2.append(' '); b2.append(el('span', 'badge', String(count))); }
      b2.onclick = () => { tab = k; paint(); };
      tabs.append(b2);
      tabBtns.set(k, b2);
    }
    const paint = () => {
      tabBtns.forEach((b2, k) => b2.classList.toggle('active', k === tab));
      placeIndicator(tabs);
      pane.replaceChildren();
      if (tab === 'closet') {
        pane.append(catRow, catList);
        paintCats();
      } else if (tab === 'outfits') {
        pane.append(data.outfits.length ? grid(data.outfits.map((o) => feedCard(own1(o), urls, 'outfits', { owner: false })), 'outfits') : el('p', 'muted', 'Keine öffentlichen Outfits.'));
      }
    };
    box.append(tabs, pane);
    paint();
  }


  // Kleines Herz unten rechts im Bild: Teil oder Outfit eines anderen merken (Gast: Anmeldung)
  const HEART = (on) => '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><path d="M12 6.7 10.4 4.9C9.5 4 8.4 3.5 7.15 3.5 4.6 3.5 2.5 5.6 2.5 8.15c0 1.15.45 2.25 1.2 3.05L12 20.3l8.3-9.1c.75-.8 1.2-1.9 1.2-3.05 0-2.55-2.1-4.65-4.65-4.65-1.25 0-2.35.5-3.25 1.4z" fill="' + (on ? 'currentColor' : 'none') + '" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>';
  function withHeart(c, kind, username, id) {
    const img = c.querySelector('.img');
    if (!img) return;
    const wrap = el('div', 'img-wrap');
    img.replaceWith(wrap);
    const hb = el('button', 'heart-btn');
    hb.type = 'button';
    hb.setAttribute('aria-label', 'Merken');
    const set = kind === 'outfit' ? savedOutfits : saved, key = username + '/' + id;
    const rpcName = kind === 'outfit' ? 'toggle_outfit_save' : 'toggle_save';
    const args = kind === 'outfit' ? { p_username: username, p_id: id } : { p_username: username, p_item: id };
    let likeN = 0; // Zahl der Merker, steht neben dem Herz
    const paintH = () => { const on = set.has(key); hb.innerHTML = HEART(on) + (likeN > 0 ? '<span class="heart-n">' + likeN.toLocaleString('de-DE') + '</span>' : ''); hb.classList.toggle('has-n', likeN > 0); hb.classList.toggle('on', on); hb.setAttribute('aria-pressed', on ? 'true' : 'false'); };
    paintH();
    hb.onclick = async (e) => {
      e.stopPropagation();
      if (!Cloud.user()) return Cloud.showAuth(false);
      hb.disabled = true;
      try {
        const { data, error } = await Cloud.client().rpc(rpcName, args);
        if (error) throw error;
        data ? set.add(key) : set.delete(key);
        if (data && typeof offerBoard === 'function') offerBoard(kind === 'outfit' ? 'outfit' : 'item', username, id);
        if (kind !== 'outfit' && (likeN > 0 || data)) likeN = Math.max(0, likeN + (data ? 1 : -1));
        showCounts();
        paintH();
      } catch (err) { console.error(err); toast((err && err.message) || 'Das hat nicht geklappt.'); }
      hb.disabled = false;
    };
    wrap.append(img, hb);
    return (n) => { likeN = n; paintH(); };
  }

  // Ansicht eines fremden öffentlichen Inhalts mitschreiben (Grundlage für den Feed); stört nie die Anzeige
  function logView(kind, username, id) {
    const sb = Cloud.client(), me = Cloud.user();
    if (!sb || !me || me.name === username || !navigator.onLine) return;
    sb.rpc('log_view', { p_username: username, p_kind: kind, p_id: id }).then(() => {}, () => {});
  }

  /* ---------- Outfit-Seite (#/o/<name>/<id>): das Outfit und seine öffentlichen Teile ---------- */
  async function renderOutfit(name, id) {
    const box = $('publicView');
    box.replaceChildren();
    const same = () => { const h = parseOutfitHash(); return h && h.name === name && h.id === id; };
    const back = el('button', 'btn pub-back back-btn', 'Zurück');
    back.type = 'button';
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    box.append(back);
    message(box, 'Lade …', { loading: true });
    const meU = Cloud.user();
    const mine = (meU && meU.name === name) || (!meU && name === 'ich');
    const lo = mine ? outfits.find((x) => x.id === id) : null;
    const sb = Cloud.client();
    if (!lo && (!sb || !navigator.onLine)) return message(box, 'Zum Ansehen brauchst du eine Internetverbindung.', { retry: () => renderOutfit(name, id) });
    let data, urls = {};
    try {
      if (lo) { // eigenes Outfit: alle Teile aus dem lokalen Schrank, auch private
        if (hasGuests(lo)) { await loadGuests(lo.layers); if (!same()) return; }
        const seen = new Set(), its = [];
        let miss = 0;
        for (const l of lo.layers) { if (seen.has(l.itemId)) continue; seen.add(l.itemId); const it = itemById(l.itemId); if (it) its.push(it); else miss++; }
        data = { username: meU ? meU.name : 'ich', id: lo.id, name: lo.name, path: '__o', local: lo, total: its.length + miss, items: its.map((it) => ({ ...it, path: '__i' + it.id, vis: it.foreign ? null : visOf(it) })), localItems: its };
        urls = { __o: URL.createObjectURL(lo.thumb) };
        its.forEach((it) => { urls['__i' + it.id] = urlFor(it); });
      } else {
      const res = await sb.rpc('public_outfit', { p_username: name, p_id: id });
      if (res.error) throw res.error;
      data = res.data;
      if (data) urls = await signedUrls(sb, [data.path, ...data.items.map((r) => r.path)]);
      }
    } catch (e) {
      console.error(e);
      if (same()) message(box, 'Das Outfit konnte nicht geladen werden.', { retry: () => renderOutfit(name, id) });
      return;
    }
    if (!same()) return;
    box.querySelector('.pub-msg')?.remove();
    if (!data) return message(box, 'Dieses Outfit ist nicht mehr verfügbar.');
    if (!data.local) logView('outfit', data.username, data.id);

    const page = el('div', 'outfit-page');
    const photo = el('div', 'outfit-photo');
    if (urls[data.path]) { const i = el('img'); i.alt = data.name || 'Outfit'; i.src = urls[data.path]; photo.append(i); }
    const info = el('div', 'outfit-info');
    info.append(data.name ? raw(el('h2', 'item-name', data.name)) : el('h2', 'item-name', 'Outfit'));
    const owner = el('button', 'seller');
    owner.type = 'button';
    const on = el('span', 'seller-name');
    on.append(el('b', null, data.username), el('span', 'muted small', 'Zum Profil'));
    owner.append(avatarFor(data.username), on);
    owner.onclick = () => { location.hash = '#/u/' + data.username; };
    if (data.username !== 'ich') info.append(owner);
    const h = el('h3', 'outfit-sub', 'Teile in diesem Outfit');
    info.append(h);
    if (data.items.length) {
      const grid = el('div', 'grid outfit-items');
      for (const it of data.items) {
        if (data.local) {
          const rec = itemById(it.id);
          grid.append(card({ ...it, vis: null, by: rec.foreign ? rec.owner : null }, urls, () => (rec.foreign ? (location.hash = itemLink(rec.owner, rec.id.split(':')[2])) : showOwnItem(rec))));
          continue;
        }
        grid.append(card({ ...it, by: it.owner }, urls, () => { location.hash = itemLink(it.owner || data.username, it.id); }));
      }
      info.append(grid);
    } else {
      info.append(el('p', 'muted', 'Die Teile dieses Outfits sind nicht öffentlich.'));
    }
    const hidden = data.total - data.items.length;
    if (data.local) {
      if (hidden > 0) info.append(el('p', 'muted small', hidden === 1 ? 'Ein Teil wurde aus dem Schrank gelöscht.' : hidden + ' Teile wurden aus dem Schrank gelöscht.'));
      const eb = el('button', 'btn primary full', 'Bearbeiten');
      eb.type = 'button';
      eb.onclick = () => { leave(); editOutfit(data.local); };
      info.append(eb);
    } else if (hidden > 0 && data.items.length) info.append(el('p', 'muted small', hidden === 1 ? 'Ein weiteres Teil ist privat.' : hidden + ' weitere Teile sind privat.'));
    const me2 = Cloud.user();
    if (!data.local && !(me2 && me2.name === data.username)) { // fremdes Outfit: mit eigenen Teilen nachbauen
      const acts = el('div', 'outfit-actions');
      const sv = el('button', 'btn save-btn');
      sv.type = 'button';
      if (!Cloud.user()) { paintLabel(sv, '♡ Outfit merken'); sv.onclick = () => Cloud.showAuth(false); }
      else toggle(sv, 'toggle_outfit_save', { p_username: data.username, p_id: data.id }, savedOutfits, data.username + '/' + data.id, ['♡ Outfit merken', '♥ Gemerkt']);
      const cp = el('button', 'btn primary', 'Outfit nachbauen');
      cp.type = 'button';
      acts.append(sv, cp);
      cp.onclick = me2 ? () => rebuildOutfit(data) : () => Cloud.showAuth(false);
      const hint = el('p', 'muted small', 'Setzt passende Teile aus deinem Schrank ein. Danach kannst du sie in der Liste austauschen.');
      info.insertBefore(hint, h); info.insertBefore(acts, hint);
    }
    page.append(photo, info);
    box.append(page);
    // Teilen wie bei Teilen (Drei Punkte oben rechts); beim eigenen Outfit nur mit Konto, und der Link gilt nur für „Öffentlich“
    if (!data.local) moreMenu(box, [['Teilen', () => shareLink(shareUrl('o', data.username, data.id))], ['Bild herunterladen', () => downloadImage(photo, data.name || 'outfit'), amAdmin]]);
    else if (Cloud.user()) moreMenu(box, [['Teilen', () => shareOwnOutfit(data.local)], ['Bild herunterladen', () => downloadImage(photo, data.name || 'outfit'), amAdmin]]);

  }

  // Outfit eines anderen als Vorlage: für jedes Teil das passende aus dem eigenen Schrank (gleiche Kategorie, am liebsten gleiche Marke und gleicher Name)
  async function rebuildOutfit(data) {
    if (!items.length) { toast('Dein Schrank ist noch leer. Lade zuerst Teile hoch.'); showView('add'); return; }
    state.outfit = { id: null, name: (data.name || 'Outfit') + ' (nachgebaut)', bg: '#ffffff', layers: [] };
    state.selected = null;
    history.pushState(null, '', location.pathname + location.search);
    await route();
    showView('builder');
    const low = (s) => String(s || '').toLowerCase();
    const used = new Set();
    let placed = 0;
    for (const src of data.items) {
      const cands = items.filter((i) => i.category === src.category && !used.has(i.id));
      if (!cands.length) continue;
      const pick = cands.find((i) => low(i.brand) === low(src.brand) && low(i.name) === low(src.name)) || cands.slice().sort((a, b) => (b.created || 0) - (a.created || 0))[0];
      used.add(pick.id);
      await addLayer(pick);
      placed++;
    }
    const total = data.items.length;
    toast(placed ? placed + ' von ' + total + ' Teilen eingesetzt. Tippe ein Teil in der Liste, um es zu tauschen.' : 'Kein passendes Teil in deinem Schrank gefunden. Wähle Teile aus der Liste.');
  }

  /* ---------- Legit-Check durch die Community ---------- */
  function legitBox(owner, id, own, loggedIn, askLogin, same) {
    const box = el('div', 'legit');
    box.hidden = true;
    const sb = Cloud.client();
    if (!sb) return box;
    const render = (d) => {
      if (!d || !same()) return;
      box.hidden = false;
      box.replaceChildren();
      box.append(el('h3', null, 'Legit-Check'));
      box.append(el('p', 'muted small', 'Die Community entscheidet mit, ob dieses Teil echt ist.'));
      const vote = !own && d.status !== 'cleared'; // eigene oder vom Team geprüfte Teile: nur ansehen
      const counts = el('div', 'legit-counts');
      for (const [v, mark, word] of [['real', '\u2713', 'Echt'], ['fake', '\u2717', 'Fake']]) {
        const b = el('button', 'legit-count legit-' + v + (d.mine === v ? ' on' : ''));
        b.type = 'button';
        b.append(el('span', null, mark + ' ' + word), el('strong', null, String(d[v])));
        if (vote) {
          b.setAttribute('aria-pressed', d.mine === v ? 'true' : 'false');
          b.setAttribute('aria-label', (v === 'real' ? 'Sieht echt aus' : 'Sieht fake aus') + ', ' + d[v] + ' Stimmen');
          b.onclick = async () => { // nochmal antippen nimmt die Stimme zurück
            if (!loggedIn) return askLogin();
            counts.querySelectorAll('button').forEach((x) => { x.disabled = true; });
            try {
              const r = await sb.rpc('legit_vote', { p_username: owner, p_id: id, p_verdict: d.mine === v ? null : v });
              if (r.error) throw r.error;
              haptic('select');
              render(r.data);
              if (r.data && r.data.mine) toast('Danke für deine Stimme');
            } catch (e) {
              console.error(e);
              toast((e && e.message) || 'Das hat nicht geklappt.');
              render(d);
            }
          };
        } else b.onclick = () => (loggedIn ? openVoters(owner, id, v) : askLogin());
        counts.append(b);
      }
      box.append(counts);
      // wer wie gestimmt hat: die Zeile steht immer da, damit beim Abstimmen nichts springt; nur der Text blendet weich um
      const had = box._votes, now = d.real + '/' + d.fake;
      box._votes = now;
      const who = el('p', 'muted small legit-who' + (had !== undefined && had !== now ? ' in' : ''));
      if (d.real + d.fake === 0) who.append(el('span', null, 'Noch keine Stimmen.'));
      else {
        who.append(el('span', null, 'Wer hat abgestimmt?'), ' ');
        for (const [v, word] of [['real', 'Echt'], ['fake', 'Fake']]) {
          if (!d[v]) continue;
          if (who.children.length > 1) who.append(' · ');
          const l = el('button', 'linkish', word + ' (' + d[v] + ')');
          l.type = 'button';
          l.onclick = () => (loggedIn ? openVoters(owner, id, v) : askLogin());
          who.append(l);
        }
      }
      box.append(who);
      if (d.status === 'cleared') box.append(el('p', 'legit-ok', 'Vom JAWNZ-Team geprüft.'));
      if (!vote) return;
      box.append(el('p', 'muted small legit-note', 'Dein Name ist bei deiner Stimme für Mitglieder sichtbar.'));
    };
    if (own) render(itemNumbers.get(id).legit || { real: 0, fake: 0 }); // beim eigenen Teil gleich da, die Antwort ersetzt nur die Zahlen
    if (navigator.onLine) sb.rpc('legit_info', { p_username: owner, p_id: id }).then((r) => {
      if (r.error) return; // Migration 0052 fehlt noch: dann ohne Legit-Check
      render(r.data);
      if (own && r.data) itemNumbers.set(id, { legit: r.data });
    }, () => {});
    return box;
  }

  /* ---------- Detailseite eines Teils (#/i/<name>/<id>) ---------- */
  // Kauf-Knöpfe: am Handy in der festen Leiste unten (#buyBar), am Computer neben dem Foto unter dem Preis
  const phoneWidth = matchMedia('(max-width: 700px)');
  let buyBar = null;
  function placeBuy() {
    if (!buyBar) return;
    if (phoneWidth.matches) $('buyBar').replaceChildren(buyBar.node);
    else { buyBar.slot.append(buyBar.node); $('buyBar').replaceChildren(); }
  }
  phoneWidth.addEventListener('change', placeBuy);
  phoneWidth.addEventListener('change', () => { const brand = parseBrandHash(); if (brand) renderBrand(brand); }); // Handy und Computer sind verschieden aufgebaut
  async function renderItem(name, id, comment) {
    const box = $('publicView');
    box.replaceChildren();
    const same = () => { const h = parseItemHash(); return h && h.name === name && h.id === id; };
    const back = el('button', 'btn pub-back back-btn', 'Zurück');
    back.type = 'button';
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    box.append(back);
    message(box, 'Lade …', { loading: true });
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return message(box, 'Zum Ansehen brauchst du eine Internetverbindung.', { retry: () => renderItem(name, id, comment) });
    let data, urls = {};
    try {
      const res = await sb.rpc('public_profile', { p_username: name });
      if (res.error) throw res.error;
      data = res.data;
      if (data && Cloud.user()) await loadBlocks(sb);
      if (data) urls = await signedUrls(sb, data.items.map((r) => r.path));
    } catch (e) {
      console.error(e);
      if (same()) message(box, 'Das Teil konnte nicht geladen werden.', { retry: () => renderItem(name, id, comment) });
      return;
    }
    if (!same()) return;
    box.querySelector('.pub-msg')?.remove();
    const it = data && data.items.find((x) => x.id === id);
    if (!it) return message(box, 'Dieses Teil ist nicht mehr verfügbar.');

    const me = Cloud.user();
    const own = !!me && me.name === data.username;
    logView('item', data.username, id);
    const askLogin = () => Cloud.showAuth(false);

    const page = el('div', 'item-page');
    const photo = el('div', 'item-photo');
    if (urls[it.path]) { const i = el('img'); i.alt = it.name || ''; i.dataset.cat = it.category || ''; i.src = urls[it.path]; photo.append(i); }
    const info = el('div', 'item-info');
    const pickBadge = el('span', 'pick-badge', 'Staff Pick');
    pickBadge.hidden = true;
    const title = el('div', 'item-title'); // am Computer steht „Staff Pick“ neben dem Namen, am Handy darunter
    title.append(it.name ? raw(el('h2', 'item-name', it.name)) : el('h2', 'item-name', 'Teil'), pickBadge);
    info.append(title);
    const sub = subLine('p', 'item-sub muted', [[it.brand, true], [it.size, true], [it.cond]]);
    if (sub) info.append(sub);
    if (sub && it.brand) { // Marke antippen: alle Teile dieser Marke
      const b = el('button', 'brand-link', it.brand);
      b.type = 'button';
      b.onclick = () => openBrand(it.brand);
      sub.firstChild.replaceChildren(b);
    }
    if (it.vis === 'sale' && it.price != null) info.append(el('p', 'item-price', money(it.price)));
    if (it.vis === 'sale' && it.price != null && it.shipping != null) info.append(el('p', 'muted small item-shipping', it.shipping > 0 ? '+ ' + money(it.shipping) + ' Versand' : 'Kostenloser Versand'));
    const stats = itemStatsBox(data.username, id, own && it.vis !== 'private'); // Likes für alle, Aufrufe nur für den Besitzer
    info.append(stats);
    let goBtn = null;
    buyBar = null;
    if (!own) { // „Merken“ und darunter bzw. daneben: bei Teilen „Zum Verkauf“ die Kaufanfrage, sonst nur eine Nachricht. Am Handy fest am unteren Rand
      const buy = el('div', 'item-buy');
      goBtn = el('button', 'btn primary full', it.vis === 'sale' ? 'Kaufanfrage senden' : 'Nachricht schicken');
      goBtn.type = 'button';
      goBtn.onclick = me ? () => askInterest('interest', data.username, it) : askLogin;
      buy.append(saveBtn(it, data.username, 'full', (on) => stats.bump(on ? 1 : -1)), goBtn);
      // Kaufen zum vollen Preis direkt über die Kasse, wenn in der App bezahlt werden kann (Testphase: nur Admins).
      // Die Kaufanfrage bleibt als „Angebot machen“. Nichts wird reserviert: wer zuerst bezahlt, bekommt das Teil.
      if (me && it.vis === 'sale' && it.price != null && typeof Kasse !== 'undefined') {
        kannInApp(data.username, false, () => {
          if (!same() || !goBtn.isConnected) return;
          goBtn.replaceChildren('Angebot', el('span', 'angebot-rest', ' machen')); // am Handy unten in der Leiste nur „Angebot“
          goBtn.className = 'btn full';
          const kaufen = el('button', 'btn primary full', 'Kaufen');
          kaufen.type = 'button';
          kaufen.onclick = () => (SOFORT_KAUFEN_FERTIG ? sofortKaufen(data.username, id, it, kaufen) : toast('Kaufen ist noch nicht fertig gebaut.'));
          goBtn.before(kaufen);
        });
      }
      const slot = el('div', 'item-buy-slot');
      info.append(slot);
      page.dataset.buy = '1';
      buyBar = { node: buy, slot };
      placeBuy();
    }

    const seller = el('button', 'seller');
    seller.type = 'button';
    const sn = el('span', 'seller-name');
    const rated = el('span', 'muted small seller-rating', 'Zum Profil');
    sn.append(raw(el('b', null, data.username)), rated);
    seller.append(avatarFor(data.username), sn);
    seller.onclick = () => { location.hash = '#/u/' + data.username; };
    info.append(seller);
    fetchReviews(data.username).then((r) => { if (r && same()) rated.textContent = r.count ? ratingText(r) : 'Noch keine Bewertungen'; });

    const facts = el('dl', 'item-facts');
    for (const [k, v] of [['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : '']]) {
      if (!v) continue;
      const row = el('div', 'item-fact');
      row.append(el('dt', null, k), el('dd', null, v));
      if (k === 'Farbe') colorValue(row.lastChild, it);
      facts.append(row);
    }
    if (facts.children.length) info.append(facts);
    if (it.vis !== 'private') { // Notizen sind öffentlich, sobald das Teil öffentlich ist
      const slot = el('div', 'item-note-slot');
      info.append(slot);
      Cloud.client()?.rpc('public_item_note', { p_username: data.username, p_id: id }).then((r) => {
        if (!r.error && r.data && same()) slot.append(noteBlock(r.data));
      }, () => {}); // Migration 0050 fehlt noch: dann eben ohne Notizen
    }

    // Verlauf der Besitzer: öffentlich, wenn das Teil schon einmal den Besitzer gewechselt hat
    if (it.vis !== 'private') {
      const hist = el('div', 'item-history');
      hist.hidden = true;
      info.append(hist);
      Cloud.client()?.rpc('item_history', { p_username: data.username, p_id: id }).then((r) => {
        if (r.error || !same() || !Array.isArray(r.data) || !r.data.length) return;
        hist.append(...historyParts(data.username, ['Aktueller Besitzer'], r.data));
        hist.hidden = false;
      }, () => {}); // Migration 0060 fehlt noch: dann ohne Verlauf
    }

    if (it.vis !== 'private') info.append(legitBox(data.username, id, own, !!me, askLogin, same));

    const pickBox = el('div', 'pick-box'); // Knopf für Admins und Helfer, auch beim eigenen Teil
    pickBox.hidden = true;
    info.append(pickBox);
    moreMenu(box, [['Teilen', () => shareLink(shareUrl('i', data.username, id))], ['Bild herunterladen', () => downloadImage(photo, it.name || 'teil'), amAdmin], ...(own ? [] : [['Melden', me ? () => askReport(data.username, it) : askLogin]])]);
    info.append(commentsBox(data.username, id, comment)); // ganz unten, nach „Melden“ (das gehört zum Teil)
    page.append(photo, info);
    box.append(page);
    // Staff Pick: Kennzeichnung für alle; Admins und Moderatoren können das Teil auswählen oder wieder entfernen
    if (it.vis !== 'private') (async () => {
      const sb = Cloud.client();
      if (!sb) return;
      let st;
      try { const r = await sb.rpc('staff_pick_state', { p_username: data.username, p_id: id }); if (r.error) return; st = r.data; } catch (e) { return; }
      if (!st || !same()) return;
      const pickBox = info.querySelector('.pick-box');
      const paint = () => {
        pickBadge.hidden = !st.picked;
        if (!pickBox || !st.can) return;
        pickBox.hidden = false;
        pickBox.replaceChildren();
        const b = el('button', 'btn full', st.picked ? 'Aus Staff Picks entfernen' : 'Zu Staff Picks hinzufügen');
        b.type = 'button';
        b.onclick = async () => {
          b.disabled = true;
          try {
            const r = await sb.rpc('staff_pick_set', { p_username: data.username, p_id: id, p_on: !st.picked });
            if (r.error) throw r.error;
            st = { ...st, picked: !st.picked };
            document.dispatchEvent(new Event('picks-changed')); // Feed beim nächsten Mal neu laden
          } catch (e) { toast(e.message || 'Das hat nicht geklappt.'); }
          paint();
        };
        pickBox.append(b);
      };
      paint();
    })();
    extraUrls(sb, it.path).then((more) => { if (more.length && same() && photo.isConnected) photoGallery(photo, more, it.name); });

    const more = data.items.filter((x) => x.id !== id).slice(0, 6);
    if (more.length) {
      box.append(section('Mehr von ' + data.username, more.map((x) => feedCard({ ...x, username: data.username }, urls, 'items', { owner: false }))));
    }
  }

  /* ---------- Eigenes Teil am Handy (#/t/<id>): aufgebaut wie die Teil-Seite anderer, unten „Bearbeiten“ ---------- */
  let ownPhotoUrls = []; // Adressen der weiteren Fotos, beim nächsten Aufbau wieder freigeben
  // Antippen eines eigenen Teils: am Handy als Seite, am Computer wie bisher im Fenster
  function showOwnItem(it) {
    if (!phoneWidth.matches) return openItemDialog(it);
    location.hash = '#/t/' + it.id;
  }
  function renderOwnItem(id) {
    const box = $('publicView');
    box.replaceChildren();
    ownPhotoUrls.forEach((u) => URL.revokeObjectURL(u));
    ownPhotoUrls = [];
    const back = el('button', 'btn pub-back back-btn', 'Zurück');
    back.type = 'button';
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    box.append(back);
    buyBar = null;
    const it = itemById(id);
    if (!it) return message(box, 'Dieses Teil ist nicht mehr verfügbar.');

    const page = el('div', 'item-page');
    const photo = el('div', 'item-photo');
    const img = el('img');
    img.alt = it.name || ''; img.dataset.cat = it.category || ''; img.src = urlFor(it);
    photo.append(img);
    const info = el('div', 'item-info');
    info.append(it.name ? raw(el('h2', 'item-name', it.name)) : el('h2', 'item-name', 'Teil'));
    const sub = subLine('p', 'item-sub muted', [[it.brand, true], [it.size, true], [it.cond]]);
    if (sub) info.append(sub);
    if (sub && it.brand) { // Marke antippen: alle Teile dieser Marke
      const b = el('button', 'brand-link', it.brand);
      b.type = 'button';
      b.onclick = () => openBrand(it.brand);
      sub.firstChild.replaceChildren(b);
    }
    if (it.price != null) info.append(el('p', 'item-price', money(it.price)));
    const me0 = Cloud.user();
    if (me0 && visOf(it) !== 'private') info.append(itemStatsBox(me0.name, it.id, true));
    const bar = el('div', 'item-buy');
    const edit = el('button', 'btn primary full', 'Bearbeiten');
    edit.type = 'button';
    edit.onclick = () => { openItemDialog(it); $('itEditStart').click(); };
    bar.append(edit);
    const slot = el('div', 'item-buy-slot');
    info.append(slot);
    page.dataset.buy = '1';
    buyBar = { node: bar, slot };
    placeBuy();

    const facts = el('dl', 'item-facts');
    for (const [k, v, own] of [['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : ''], ['Artikelnummer', it.sku, true], ['Sichtbarkeit', VIS.items[visOf(it)]]]) {
      if (!v) continue;
      const row = el('div', 'item-fact');
      row.append(el('dt', null, k), own ? raw(el('dd', null, v)) : el('dd', null, v));
      if (k === 'Farbe') colorValue(row.lastChild, it);
      facts.append(row);
    }
    info.append(facts);
    if (it.note) info.append(noteBlock(it.note));
    if (Array.isArray(it.history) && it.history.length) info.append(ownHistory(it));
    const me = Cloud.user();
    if (me && visOf(it) !== 'private') info.append(legitBox(me.name, it.id, true, true, () => {}, () => $('publicView').contains(info))); // wie die anderen abgestimmt haben
    if (me) info.append(commentsBox(me.name, it.id)); // ganz unten, wie bei anderen
    page.append(photo, info);
    box.append(page);
    if (it.extras && it.extras.length) {
      ownPhotoUrls = it.extras.map((b) => URL.createObjectURL(b));
      photoGallery(photo, ownPhotoUrls, it.name);
    }
  }
  // Nur für Admins: Titelbild und weitere Fotos eines eigenen Teils
  const downloadOwnItem = async (it) => {
    const list = [it.blob, ...(it.extras || [])].map((b) => URL.createObjectURL(b));
    try { await downloadImage(list, it.name || 'teil'); } finally { list.forEach((u) => URL.revokeObjectURL(u)); }
  };
  // Nach Speichern oder Löschen: offene Seite neu aufbauen; ist das Teil weg, geht es zurück
  function refreshOwnItem() {
    const id = parseMineHash();
    if (!id) return;
    if (itemById(id)) renderOwnItem(id);
    else if (history.length > 1) history.back();
    else leave();
  }

  /* ---------- Bewertungen (nach einem erfolgreichen Kauf) ---------- */
  const stars = (n) => '★'.repeat(n) + '☆'.repeat(5 - n);
  const avgText = (r) => '★ ' + Number(r.avg).toLocaleString('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  const ratingText = (r) => avgText(r) + ' Bewertung (' + r.count + ')'; // Schnitt, dahinter die Anzahl in Klammern
  async function fetchReviews(name) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return null;
    try { const { data, error } = await sb.rpc('user_reviews', { p_username: name }); if (error) throw error; return data; } catch (e) { return null; } // Migration 0039 fehlt noch oder kein Netz
  }
  async function openReviews(name) {
    const d = $('reviewsDialog'), list = $('revList');
    $('revTitle').textContent = 'Bewertungen von ' + name;
    $('revSummary').textContent = '';
    list.replaceChildren(); message(list, 'Lade …', { loading: true });
    if (!d.open) d.showModal();
    const r = await fetchReviews(name);
    list.replaceChildren();
    if (!r) return message(list, 'Die Bewertungen konnten nicht geladen werden.');
    if (!r.count) return list.append(el('p', 'muted', 'Noch keine Bewertungen.'));
    $('revSummary').textContent = ratingText(r);
    for (const x of r.items) list.append(reviewRow(x, d));
  }
  const reviewDate = (x) => new Date(x.at).toLocaleDateString('de-DE');
  // Wie ein Kommentar, mit Profilbild; oben Name und Sterne, darunter der Text und das Datum
  function reviewRow(x, d) {
    const raw = (node) => { node.setAttribute('data-no-i18n', ''); return node; };
    const open = () => { d.close(); location.hash = '#/u/' + x.from; };
    const button = (cls, text) => { const b = el('button', cls, text); b.type = 'button'; b.onclick = open; return b; };
    const row = el('div', 'rev-item com');
    const face = raw(button('com-face'));
    face.setAttribute('aria-label', x.from);
    face.append(avatarFor(x.from));
    const main = el('div', 'com-main');
    const head = el('p', 'com-text');
    const rating = el('span', 'rev-stars', stars(x.rating));
    rating.setAttribute('aria-label', x.rating + ' von 5 Sternen');
    head.append(raw(button('com-user', x.from)), ' ', rating);
    main.append(head);
    if (x.comment) main.append(raw(el('p', 'com-text rev-body', x.comment)));
    const meta = el('div', 'com-meta');
    meta.append(el('span', 'muted', reviewDate(x)));
    main.append(meta);
    row.append(face, main);
    return row;
  }
  // Bewertung abgeben: Sterne wählen, optional ein kurzer Text; löst auf, wenn der Dialog zu ist
  function askReview(offerId, other) {
    const d = $('reviewDialog');
    let rating = null;
    $('rvTitle').textContent = 'Bewertung für ' + other;
    $('rvText').value = ''; $('rvError').textContent = '';
    const zero = document.querySelector('#rvStars .rv-zero');
    const btns = [...document.querySelectorAll('#rvStars button:not(.rv-zero)')];
    const paint = () => {
      btns.forEach((b, i) => { b.textContent = i < rating ? '★' : '☆'; b.setAttribute('aria-pressed', i < rating); });
      zero.setAttribute('aria-pressed', rating === 0);
    };
    zero.onclick = () => { rating = 0; paint(); };
    btns.forEach((b, i) => { b.onclick = () => { rating = i + 1; paint(); }; });
    paint();
    return new Promise((resolve) => {
      const done = () => { d.onclose = null; if (d.open) d.close(); resolve(); };
      $('rvCancel').onclick = done;
      d.onclose = done;
      $('rvSend').onclick = async () => {
        if (rating === null) { $('rvError').textContent = 'Bitte wähle 0 bis 5 Sterne.'; return; }
        $('rvSend').disabled = true;
        try {
          const { error } = await Cloud.client().rpc('leave_review', { p_offer: offerId, p_rating: rating, p_comment: $('rvText').value });
          if (error) throw error;
          toast('Danke für deine Bewertung');
          done();
        } catch (e) { console.error(e); $('rvError').textContent = (e && e.message) || 'Das hat nicht geklappt.'; }
        $('rvSend').disabled = false;
      };
      d.showModal();
    });
  }
  async function loadOwnRating() {
    const u = Cloud.user();
    const b = $('meRating');
    if (!u) return;
    b.onclick = () => openReviews(u.name);
    const r = await fetchReviews(u.name);
    if (r) b.textContent = r.count ? ratingText(r) : '0 Bewertungen';
  }

  /* ---------- Folgen und Merken ---------- */
  const follows = new Set(); // Benutzernamen, denen ich folge
  const saved = new Set();
  const savedOutfits = new Set();   // „benutzername/teil-id“ der gemerkten Teile
  let followerCount = 0;
  function showCounts() {
    $('meFollowers').textContent = followerCount + ' Follower';
    $('meFollowing').textContent = follows.size + ' Folge ich';
  }
  async function loadSocial() {
    const sb = Cloud.client();
    if (!sb || !Cloud.user() || !navigator.onLine) return;
    try {
      const [f, v, fr] = await Promise.all([sb.rpc('my_follows'), sb.rpc('my_save_ids'), sb.rpc('my_followers')]);
      if (!f.error) { follows.clear(); (f.data || []).forEach((n) => follows.add(n)); }
      if (!v.error) { saved.clear(); (v.data || []).forEach((n) => saved.add(n)); }
      sb.rpc('my_outfit_save_ids').then((r) => { if (!r.error) { savedOutfits.clear(); (r.data || []).forEach((n) => savedOutfits.add(n)); } }, () => {});
      if (!fr.error) followerCount = (fr.data || []).length;
      showCounts();
    } catch (e) { console.error(e); /* Funktionen fehlen noch oder kein Netz: dann gilt der letzte Stand */ }
  }
  // Schalter für Folgen oder Merken; `rpcName` liefert den neuen Zustand zurück
  // „♡ …“ und „♥ …“ bekommen dasselbe gezeichnete Herz wie die Karten (leer bzw. ausgefüllt): Die Schriftzeichen
  // haben je nach Gerät verschiedene Formen und Größen
  function paintLabel(btn, label) {
    if (!/^[♡♥] /.test(label)) { btn.textContent = label; return; }
    const ic = el('span', 'btn-heart' + (label[0] === '♥' ? ' on' : ''));
    ic.setAttribute('aria-hidden', 'true');
    ic.innerHTML = HEART(label[0] === '♥');
    btn.replaceChildren(ic, el('span', null, label.slice(2)));
  }
  function toggle(btn, rpcName, args, set, key, labels, afterChange) {
    btn.onclick = async () => {
      btn.disabled = true;
      try {
        const { data, error } = await Cloud.client().rpc(rpcName, args);
        if (error) throw error;
        data ? set.add(key) : set.delete(key);
        showCounts();
        paintLabel(btn, data ? labels[1] : labels[0]);
        btn.classList.toggle('on', !!data);
        if (data && /^toggle_(outfit_)?save$/.test(rpcName) && typeof offerBoard === 'function') offerBoard(rpcName === 'toggle_outfit_save' ? 'outfit' : 'item', args.p_username, args.p_item || args.p_id);
        if (afterChange) afterChange(data);
      } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt.'); }
      btn.disabled = false;
    };
    const on = set.has(key);
    paintLabel(btn, on ? labels[1] : labels[0]);
    btn.classList.toggle('on', on);
    return btn;
  }

  // Merken-Knopf eines fremden Teils; ohne Konto führt er zur Anmeldung
  function saveBtn(it, username, cls, onChange) {
    const b = el('button', 'btn save-btn ' + cls);
    b.type = 'button';
    if (!Cloud.user()) { paintLabel(b, '♡ Merken'); b.onclick = () => Cloud.showAuth(false); return b; }
    return toggle(b, 'toggle_save', { p_username: username, p_item: it.id }, saved, username + '/' + it.id, ['♡ Merken', '♥ Gemerkt'], onChange);
  }

  // Wer beim Legit-Check „echt“ oder „fake“ gestimmt hat
  async function openVoters(owner, id, verdict) {
    const d = $('peopleDialog'), box = $('peopleList'), sb = Cloud.client();
    $('peopleTitle').textContent = verdict === 'real' ? 'Sieht echt aus' : 'Sieht fake aus';
    box.onclick = (e) => { if (e.target.closest('.member')) d.close(); };
    if (!d.open) d.showModal();
    if (!sb || !navigator.onLine) return message(box, 'Dafür brauchst du eine Internetverbindung.', { retry: () => openVoters(owner, id, verdict) });
    message(box, 'Lade …', { loading: true });
    try {
      const { data, error } = await sb.rpc('legit_voters', { p_username: owner, p_id: id, p_verdict: verdict });
      if (error) throw error;
      box.replaceChildren();
      if (!data || !data.length) return message(box, 'Noch keine Stimmen.');
      for (const n of data) {
        const b = el('button', 'member');
        b.type = 'button';
        b.append(avatarFor(n, 'md'), raw(el('span', null, n)));
        b.onclick = () => { location.hash = '#/u/' + n; };
        box.append(b);
      }
    } catch (e) { console.error(e); message(box, 'Die Liste konnte nicht geladen werden.', { retry: () => openVoters(owner, id, verdict) }); }
  }

  // Listen unter „Profil“: wer mir folgt und wem ich folge
  async function loadPeople(which, box) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user() || !navigator.onLine) return message(box, 'Dafür brauchst du eine Internetverbindung.', { retry: () => loadPeople(which, box) });
    message(box, 'Lade …', { loading: true });
    try {
      const { data, error } = await sb.rpc(which === 'followers' ? 'my_followers' : 'my_follows');
      if (error) throw error;
      const names = data || [];
      if (which === 'following') { follows.clear(); names.forEach((n) => follows.add(n)); } else followerCount = names.length;
      showCounts();
      box.replaceChildren();
      if (!names.length) return message(box, which === 'followers' ? 'Dir folgt noch niemand.' : 'Du folgst noch niemandem. Über „Suche“ findest du Mitglieder.');
      for (const n of names) {
        const b = el('button', 'member');
        b.type = 'button';
        b.append(avatarFor(n, 'md'), el('span', null, n));
        b.onclick = () => { location.hash = '#/u/' + n; };
        box.append(b);
      }
    } catch (e) { console.error(e); message(box, 'Die Liste konnte nicht geladen werden.', { retry: () => loadPeople(which, box) }); }
  }

  // Marke und Name eines Teils; steht die Marke schon vorn im Namen, nicht doppelt („Supreme Supreme …“)
  const brandName = (it) => [it.brand && it.name && it.name.toLowerCase().startsWith(it.brand.toLowerCase()) ? '' : it.brand, it.name].filter(Boolean).join(' ');

  // Die alte Anzeige hinter einer Unterhaltung, auch nach Verkauf und Übergabe
  async function showOldItem(it) {
    const d = $('oldItemDialog'), box = $('oldItemBody');
    $('oldItemTitle').textContent = 'Anzeige';
    box.replaceChildren();
    const ph = el('div', 'item-photo');
    box.append(ph);
    box.append(el('h3', 'item-name', brandName(it) || 'Teil'));
    if (it.amount != null) box.append(el('p', 'item-price', money(it.amount)));
    const facts = el('dl', 'item-facts');
    for (const [k, v] of [['Größe', it.size], ['Zustand', it.cond], ['Farbe', it.color], ['Kategorie', it.category], ['Seltenheit', it.rarity && it.rarity !== 'Alltag' ? it.rarity : ''], ['Verkäufer', it.seller ? '@' + it.seller : ''], ['Status', ORDER_STATE_OLD[it.state] || '']]) {
      if (!v) continue;
      const row = el('div', 'item-fact');
      row.append(el('dt', null, k), el('dd', null, v));
      if (k === 'Farbe') colorValue(row.lastChild, it);
      facts.append(row);
    }
    box.append(facts, el('p', 'muted small', 'Diese Anzeige ist nicht mehr öffentlich.'));
    if (!d.open) d.showModal();
    const sb = Cloud.client();
    if (sb && it.path) signedUrls(sb, [it.path]).then((u) => { if (u[it.path] && d.open) { const i = el('img'); i.alt = it.name || ''; i.dataset.cat = it.category || ''; i.src = u[it.path]; ph.append(i); } });
  }
  const ORDER_STATE_OLD = { open: 'Angebot offen', accepted: 'reserviert', declined: 'Angebot abgelehnt', withdrawn: 'Angebot zurückgezogen', sold: 'verkauft, wartet auf Erhalt', done: 'verkauft und übergeben' };

  // Bestellverlauf: meine Käufe und Verkäufe (angenommene Angebote)
  const ORDER_STATE = { reserved: 'reserviert', sold: 'verkauft, wartet auf Erhalt', done: 'abgeschlossen' };
  let orders = null; // zuletzt geladene Bestellungen; die Filter darüber wirken ohne neu zu laden
  const orderFilter = { side: '', state: '' };
  async function loadOrders() {
    const box = $('ordersList'), sb = Cloud.client();
    orders = null;
    box.replaceChildren(); // keine alte Liste stehen lassen, ihre Filter wirken erst wieder mit den neuen Daten
    if (!sb || !navigator.onLine) return message(box, 'Dafür brauchst du eine Internetverbindung.');
    message(box, 'Lade …', { loading: true });
    try {
      const { data, error } = await sb.rpc('my_orders');
      if (error) throw error;
      orders = data || [];
      renderOrders();
    } catch (e) { console.error(e); message(box, 'Der Bestellverlauf konnte nicht geladen werden.', { retry: loadOrders }); }
  }
  function renderOrders() {
    if (!orders) return;
    const box = $('ordersList');
    box.replaceChildren();
    if (!orders.length) return message(box, 'Noch keine Bestellungen.');
    if (!orderFilter.side && matchMedia('(max-width: 700px)').matches) { // am Handy gibt es nur „Käufe“ oder „Verkäufe“
      orderFilter.side = orders.some((o) => o.buyer) ? 'buy' : 'sell';
      for (const c of $('ordersSide').children) c.classList.toggle('active', c.dataset.side === orderFilter.side);
    }
    if (!orderFilter.state && matchMedia('(max-width: 700px)').matches) { // und beim Stand nur „Offen“ oder „Abgeschlossen“
      orderFilter.state = orders.some((o) => (orderFilter.side === 'buy') === !!o.buyer && o.state !== 'done') ? 'open' : 'done';
      for (const c of $('ordersState').children) c.classList.toggle('active', c.dataset.state === orderFilter.state);
    }
    const list = orders.filter((o) => (!orderFilter.side || (orderFilter.side === 'buy') === !!o.buyer)
      && (!orderFilter.state || (orderFilter.state === 'done') === (o.state === 'done')));
    if (!list.length) return message(box, 'Hier ist gerade nichts.');
    // Am Computer stehen die offenen Bestellungen zusammen oben (Reihenfolge und Überschriften per CSS, am Handy unsichtbar)
    for (const [done, title] of [[false, 'Offen'], [true, 'Abgeschlossen']]) {
      const n = list.filter((o) => (o.state === 'done') === done).length;
      if (!n) continue;
      const h = el('h3', 'orders-group' + (done ? ' done' : ''), title);
      h.append(el('span', 'muted', String(n)));
      box.append(h);
    }
    for (const o of list) {
      const b = el('button', 'member order' + (o.state === 'done' ? ' done' : ''));
      b.type = 'button';
      const t = el('span', 'order-text');
      t.append(el('b', null, brandName(o)),
        el('span', 'muted small', (o.buyer ? 'Gekauft von @' : 'Verkauft an @') + o.other + ' · ' + new Date(o.at).toLocaleDateString('de-DE')),
        el('span', 'muted small', ORDER_STATE[o.state] || o.state));
      b.append(t, el('b', 'order-price', money(o.amount)));
      b.onclick = () => openOrderChat(o);
      box.append(b);
    }
  }

  // Die Unterhaltung, in der die Bestellung vereinbart wurde: gleiche Person, gleiche Seite, gleiches Teil.
  // Lässt sie sich nicht eindeutig finden, öffnet sich der Chat mit der Person.
  function orderThread(list, o) {
    const mine = list.filter((m) => m.kind === 'interest' && m.other === o.other && m.mine === !!o.buyer);
    return mine.find((m) => m.record_name === o.name) || (mine.length === 1 ? mine[0] : null);
  }
  async function openOrderChat(o) {
    let m = null;
    try {
      const { data, error } = await Cloud.client().rpc('my_threads');
      if (error) throw error;
      m = orderThread(data || [], o);
    } catch (e) { console.error(e); }
    if (!m) return openUserChat(o.other);
    inboxTab = sideOf(m); // „Zurück“ führt in die passende Liste
    showView('messages');
    openThread(m);
  }

  // Liste im Fenster: eigene Follower/Folge ich (name leer) oder die eines fremden Profils
  async function openPeople(which, name, known) {
    const d = $('peopleDialog'), box = $('peopleList');
    $('peopleTitle').textContent = which === 'followers' ? 'Follower' : 'Folge ich';
    box.replaceChildren();
    box.onclick = (e) => { if (e.target.closest('.member')) d.close(); };
    if (!d.open) d.showModal();
    if (!name) return loadPeople(which, box);
    message(box, 'Lade …', { loading: true });
    const people = known || await fetchPeople(name);
    box.replaceChildren();
    const names = people && people[which];
    if (!names) return message(box, 'Die Liste konnte nicht geladen werden.');
    if (!names.length) return message(box, which === 'followers' ? 'Noch keine Follower.' : 'Folgt noch niemandem.');
    for (const n of names) {
      const b = el('button', 'member');
      b.type = 'button';
      b.append(avatarFor(n, 'md'), el('span', null, n));
      b.onclick = () => { location.hash = '#/u/' + n; };
      box.append(b);
    }
  }
  async function fetchPeople(name) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return null;
    try { const { data, error } = await sb.rpc('profile_people', { p_username: name }); if (error) throw error; return data; } catch (e) { return null; } // Migration 0041 fehlt noch
  }

  /* ---------- Melden und Sperren ---------- */
  const blocked = new Set();
  async function loadBlocks(sb) {
    try {
      const { data, error } = await sb.rpc('my_blocks');
      if (error) throw error;
      blocked.clear();
      (data || []).forEach((n) => blocked.add(n));
    } catch (e) { console.error(e); }
  }
  let repCtx = null;
  function askReport(user, rec, comment) {
    repCtx = { user, id: rec ? rec.id : null, comment };
    $('repWhat').textContent = user + (rec ? ' · ' + (rec.name || '') : '') + (comment ? ' · „' + comment.body + '“' : '');
    $('repReason').value = 'betrug';
    $('repNote').value = '';
    $('repError').textContent = '';
    $('reportDialog').showModal();
  }
  async function sendReport() {
    const c = repCtx, sb = Cloud.client();
    if (!c || !sb) return;
    $('repSend').disabled = true;
    try {
      const reason = $('repReason').value, note = $('repNote').value.trim() || null;
      const { error } = c.comment
        ? await sb.rpc('report_comment', { p_comment: c.comment.id, p_reason: reason, p_note: note })
        : await sb.rpc('report_user', { p_username: c.user, p_reason: reason, p_record_id: c.id, p_note: note });
      if (error) throw error;
      $('reportDialog').close();
      c.comment?.done();
      toast('Danke, wir schauen es uns an');
    } catch (e) {
      console.error(e);
      $('repError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    } finally { $('repSend').disabled = false; }
  }

  // Nur wenn in der App bezahlt werden kann, ändern sich die Texte; sonst (und ohne Migration 0093) bleiben die alten
  async function kannInApp(other, ichVerkaufe, dann) {
    try {
      const { data } = await Cloud.client().rpc('kauf_in_app', { p_other: other, p_ich_verkaufe: ichVerkaufe });
      if (data === true) dann();
    } catch (e) { /* alter Text bleibt */ }
  }

  // „Kaufen“: Angebot zum vollen Preis anlegen (gleich angenommen) und direkt in die Kasse
  const SOFORT_KAUFEN_FERTIG = false; // bis dahin zeigt der Knopf nur einen Hinweis
  async function sofortKaufen(owner, itemId, it, btn) {
    btn.disabled = true;
    try {
      const { data, error } = await Cloud.client().rpc('sofort_kaufen', { p_to: owner, p_item: itemId });
      if (error) throw error;
      Kasse.open(data.offer, { id: data.thread, other: owner, mine: true, kind: 'interest', record_id: itemId,
        record_name: it.name || '', record_brand: it.brand || '', record_path: null });
    } catch (e) {
      console.error(e);
      toast((e && e.message && !/fetch|network/i.test(e.message)) ? e.message : 'Das hat nicht geklappt. Versuch es gleich nochmal.');
    } finally { btn.disabled = false; }
  }

  /* ---------- Interesse / Kaufanfrage ---------- */
  let intCtx = null;
  function askInterest(kind, to, rec) {
    intCtx = { kind, to, rec };
    const buy = rec.vis === 'sale';
    $('intTitle').textContent = buy ? 'Kaufanfrage' : 'Nachricht schicken';
    $('intMsgLbl').textContent = buy ? 'Nachricht (optional)' : 'Nachricht';
    $('intPayHint').hidden = !buy;
    $('intNoPay').hidden = true; // „Bezahlt wird nicht über JAWNZ“ steht schon im Zahlungshinweis darunter
    $('intPayApp').hidden = true;
    if (buy) {
      const ctx = intCtx;
      kannInApp(to, false, () => {
        if (intCtx !== ctx) return;
        $('intPayHint').hidden = true;
        $('intPayApp').hidden = false;
      });
    }
    $('intWhat').textContent = to + ' · ' + (rec.name || '');
    $('intMsg').value = '';
    $('intError').textContent = '';
    $('intMsg').placeholder = buy ? 'z. B. Ist es noch da?' : 'z. B. Wie fällt die Größe aus?';
    const priced = buy && rec.price != null;
    $('intAmtWrap').hidden = !priced;
    if (priced) $('intAmt').value = String(rec.price).replace('.', ',');
    $('interestDialog').showModal();
    intRefresh();
  }
  // Angebotsfeld: zu niedriger (oder zu hoher) Betrag wird sofort rot. „Senden“ ist grau, solange man noch tippt oder der Betrag nicht passt,
  // und wird rot, sobald das Feld verlassen ist (Handy: Tastatur weg, Computer: Klick ins nächste Feld) und der Betrag stimmt.
  function intAmountState() {
    const c = intCtx, f = $('intAmt');
    if (!c || $('intAmtWrap').hidden) return { show: false, ok: true };
    const raw = f.value.trim(), amount = Number(raw.replace(',', '.')), price = Number(c.rec.price), min = Math.ceil(price * 75) / 100;
    const have = raw !== '' && isFinite(amount);
    return { show: true, ok: have && amount >= min && amount <= price, bad: have && (amount < min || amount > price) };
  }
  function intRefresh() {
    const s = intAmountState();
    $('intAmt').classList.toggle('bad', !!s.bad);
    const hint = $('intAmtHint'), price = Number(intCtx && intCtx.rec.price);
    hint.hidden = !s.bad;
    if (s.bad) hint.textContent = Number($('intAmt').value.trim().replace(',', '.')) > price
      ? 'Das Angebot darf nicht über dem Preis liegen.'
      : 'Das Angebot darf höchstens 25 % unter dem Preis liegen. Mindestens ' + money(Math.ceil(price * 75) / 100) + ' müssen geboten werden.';
    $('intSend').classList.toggle('off', s.show && (!s.ok || document.activeElement === $('intAmt')));
  }
  async function sendInterest() {
    const c = intCtx, sb = Cloud.client();
    if (!c || !sb) return;
    if ($('intSend').classList.contains('off')) { // noch grau: Feld verlassen oder Betrag anpassen
      const s = intAmountState();
      if (s.show && document.activeElement === $('intAmt') && s.ok) $('intAmt').blur();
      return;
    }
    const buy = c.rec.vis === 'sale', text = $('intMsg').value.trim();
    if (!buy && !text) { $('intError').textContent = 'Bitte schreib etwas.'; return; }
    let amount = null;
    if (!$('intAmtWrap').hidden) {
      amount = Number($('intAmt').value.trim().replace(',', '.'));
      const price = Number(c.rec.price), min = Math.ceil(price * 75) / 100;
      if (!isFinite(amount) || !$('intAmt').value.trim()) { $('intError').textContent = 'Bitte gib dein Angebot ein.'; return; }
      if (amount > price) { $('intError').textContent = 'Das Angebot darf nicht über dem Preis liegen.'; return; }
      if (amount < min) { $('intError').textContent = 'Dein Angebot darf höchstens 25 % unter dem Preis liegen (mindestens ' + money(min) + ').'; return; }
    }
    $('intSend').disabled = true;
    try {
      // Nur Nachricht: Gibt es zu dem Teil schon eine Unterhaltung, kommt sie dort dazu (send_interest würde die erste überschreiben)
      let old = null;
      if (!buy) {
        const r = await sb.rpc('my_threads');
        if (r.error) throw r.error;
        old = (r.data || []).find((t) => t.kind === 'interest' && t.mine && t.other === c.to && t.record_id === c.rec.id);
        if (!old) { // gelöschte Chats fehlen in der Liste; ohne Migration 0075 gibt es die Funktion nicht
          const h = await sb.rpc('interest_thread', { p_to: c.to, p_record_id: c.rec.id });
          if (!h.error && h.data) old = { id: h.data };
        }
      }
      const { error } = old
        ? await sb.rpc('send_reply', { p_interest: old.id, p_body: text, p_image: null })
        : await sb.rpc('send_interest', {
          p_to: c.to, p_kind: c.kind, p_record_id: c.rec.id,
          p_message: text || null, p_ref_item: null,
          ...(amount != null ? { p_amount: amount } : {}),
        });
      if (error) throw error;
      $('interestDialog').close();
      toast(buy ? 'Anfrage gesendet' : 'Nachricht gesendet');
      history.pushState(null, '', location.pathname + location.search); // weiter zu den Nachrichten, dort läuft die Unterhaltung
      await route();
      showView('messages');
    } catch (e) {
      console.error(e);
      $('intError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    } finally { $('intSend').disabled = false; }
  }

  /* ---------- Mitteilungen ---------- */
  async function loadInbox(markRead, quiet) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user() || !navigator.onLine) return;
    let list;
    const lbox = $('inboxList');
    if (markRead && !lbox.children.length) { const sk = el('div', 'inbox-skel'); sk.setAttribute('role', 'status'); sk.setAttribute('aria-label', 'Lade Nachrichten'); sk.innerHTML = '<div class="skeleton"></div>'.repeat(4); lbox.replaceChildren(sk); }
    try {
      const { data, error } = await sb.rpc('my_threads');
      if (error) throw error;
      list = data || [];
    } catch (e) {
      console.error(e);
      if (markRead) { lbox.replaceChildren(); const n = el('div', 'notice error'); n.append(el('p', null, 'Die Nachrichten konnten nicht geladen werden.')); const b = el('button', 'btn', 'Nochmal versuchen'); b.type = 'button'; b.onclick = () => loadInbox(true); n.append(b); lbox.append(n); }
      return;
    }
    const unread = list.filter((x) => x.unread).length;
    $('inboxBadge').textContent = unread ? String(unread) : '';
    if (typeof Push !== 'undefined') Push.setBadge(unread);
    $('menuBtn').classList.toggle('has-unread', unread > 0 && !markRead);
    if (!markRead) return;
    const sig = JSON.stringify(list);
    if (quiet && sig === inboxSig) return; // nichts Neues beim stillen Nachladen: Liste nicht neu zeichnen
    inboxSig = sig;
    inboxData = list;
    renderInbox();
  }
  let inboxSig = '';
  // Nachrichten-Reiter offen (und kein Chat): neue Kaufanfragen und Antworten erscheinen nach wenigen Sekunden von selbst
  setInterval(() => {
    const v = $('view-messages');
    if (document.hidden || !Cloud.user() || !v || v.hidden || !v.offsetParent || thread) return;
    loadInbox(true, true);
  }, 5000);
  // Kaufen = ich habe angefragt (oder mir bietet jemand etwas zu meinem Wunsch an), Verkaufen = jemand fragt nach meinem Teil (oder ich biete an)
  let inboxData = [], inboxTab = 'buy';
  const sideOf = (m) => (m.kind === 'team' || m.kind === 'direct' ? 'buy' : ((m.kind === 'interest') === m.mine ? 'buy' : 'sell'));
  // „heute“, „gestern“, sonst nur Tag und Monat (Jahr nur, wenn es ein anderes ist)
  function relDay(t) {
    const d = new Date(t), now = new Date();
    const day = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate());
    const ago = Math.round((day(now) - day(d)) / 864e5);
    if (ago <= 0) return 'heute';
    if (ago === 1) return 'gestern';
    return d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', ...(d.getFullYear() === now.getFullYear() ? {} : { year: '2-digit' }) });
  }
  async function renderInbox() {
    const sb = Cloud.client();
    const box = $('inboxList');
    const buyN = inboxData.filter((m) => sideOf(m) === 'buy' && m.unread).length, sellN = inboxData.filter((m) => sideOf(m) === 'sell' && m.unread).length;
    $('msgBuyBadge').textContent = buyN || ''; $('msgSellBadge').textContent = sellN || '';
    document.querySelectorAll('#msgTabs .msg-tab[data-tab]').forEach((t) => { t.classList.toggle('active', t.dataset.tab === inboxTab); t.setAttribute('aria-selected', String(t.dataset.tab === inboxTab)); });
    const list = inboxData.filter((m) => sideOf(m) === inboxTab);
    $('inboxEmpty').classList.toggle('show', !thread && !list.length); // bei offenem Chat nie darüber zeigen
    if (!list.length) setEmpty($('inboxEmpty'), inboxTab === 'buy'
      ? { ic: 'chat', title: 'Keine Kauf-Nachrichten', text: 'Wenn du bei einem Teil nachfragst, erscheint die Unterhaltung hier.' }
      : { ic: 'chat', title: 'Keine Verkaufs-Nachrichten', text: 'Fragt jemand nach einem deiner Teile, erscheint es hier.' });
    box.replaceChildren();
    const rows = [];
    for (const m of list) {
      const row = el('button', 'inbox-item thread-row msg-row' + (m.unread ? ' unread' : ''));
      row.type = 'button';
      const subject = m.kind === 'team' ? 'Nachricht von JAWNZ' : m.kind === 'direct' ? 'Chat mit @' + m.other : m.kind === 'interest'
        ? (m.mine ? 'Interesse an „' : 'Interesse an deinem „') + (m.record_name || 'Teil') + '“'
        : (m.mine ? 'Zu „' : 'Zu deinem Wunsch „') + (m.record_name || 'Wunsch') + '“' + (m.ref_name ? ': ' + m.ref_name : '');
      const team = m.kind === 'team';
      // wie bei Vinted: links die Person, in der Mitte Name, Datum und letzte Nachricht, rechts das Foto vom Teil
      const face = team ? el('span', 'avatar msg-face msg-team', 'J') : avatarFor(m.other, 'msg-face');
      const main = el('span', 'msg-main');
      const top = el('span', 'thread-top');
      top.append(team ? el('b', 'msg-title', 'JAWNZ') : raw(el('b', 'msg-title', m.other)), el('span', 'muted small msg-date', relDay(m.last_at)));
      main.append(top);
      if (m.last_text) main.append(el('span', 'thread-last', (m.last_mine ? 'Du: ' : '') + m.last_text));
      if (!team && m.kind !== 'direct') main.append(raw(el('span', 'small msg-name', m.record_name || m.record_brand || 'Teil')));
      row.append(face, main);
      if (!team && m.kind !== 'direct') {
        const thumb = el('span', 'msg-thumb');
        const own = m.record_id && !m.mine && m.kind === 'interest' && typeof itemById === 'function' ? itemById(m.record_id) : null; // mein eigenes Teil: Foto liegt lokal
        if (own && own.blob) { const i = el('img'); i.alt = ''; i.src = urlFor(own); thumb.append(i); }
        else if (m.record_path) rows.push({ m, thumb });
        row.append(thumb);
      }
      holdForMenu(row, () => chatMenu(m), () => openThread(m, subject));
      box.append(row);
    }
    if (rows.length && sb) { // Fotos der Teile nachladen (nur öffentliche sind abrufbar)
      const urls = await thumbUrls(sb, [...new Set(rows.map((r) => r.m.record_path))]);
      for (const { m, thumb } of rows) if (urls[m.record_path]) { const i = el('img'); i.alt = ''; i.src = urls[m.record_path]; thumb.append(i); }
    }
  }

  // Lange drücken (am Computer: Rechtsklick) öffnet das Menü zum Chat, kurzes Tippen öffnet ihn
  function holdForMenu(row, menu, open) {
    let timer = 0, held = 0, sx = 0, sy = 0;
    const stop = () => { clearTimeout(timer); timer = 0; };
    const fire = () => {
      stop(); held = Date.now();
      haptic('medium'); // iOS-App; Android-Browser über vibrate
      if (navigator.vibrate) try { navigator.vibrate(15); } catch (e) { /* egal */ }
      menu();
    };
    row.addEventListener('pointerdown', (e) => {
      held = 0;
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      sx = e.clientX; sy = e.clientY;
      stop(); timer = setTimeout(fire, 500);
    });
    row.addEventListener('pointermove', (e) => { if (timer && Math.hypot(e.clientX - sx, e.clientY - sy) > 10) stop(); });
    ['pointerup', 'pointercancel', 'pointerleave'].forEach((ev) => row.addEventListener(ev, stop));
    row.addEventListener('contextmenu', (e) => { e.preventDefault(); if (Date.now() - held > 1000) fire(); });
    row.onclick = () => { if (Date.now() - held > 700) open(); }; // der Klick beim Loslassen öffnet nichts
  }
  function chatMenu(m) {
    const d = $('chatMenu');
    if (d.open) return;
    const who = $('chatMenuWho');
    who.textContent = m.kind === 'team' ? 'JAWNZ' : '@' + m.other;
    $('chatMenuDelete').onclick = () => { d.close(); deleteChat(m); };
    $('chatMenuCancel').onclick = () => d.close();
    d.showModal();
  }
  async function deleteChat(m) {
    const sb = Cloud.client();
    if (!sb) return;
    if (!navigator.onLine) { toast('Für Nachrichten brauchst du eine Internetverbindung.'); return; }
    if (!(await askConfirm('Chat wirklich löschen? Er verschwindet nur bei dir. Schreibt jemand neu, taucht er wieder auf.', 'Löschen'))) return;
    try {
      const { error } = await sb.rpc('delete_thread', { p_thread: m.id });
      if (error) throw error;
      inboxData = inboxData.filter((x) => x.id !== m.id);
      renderInbox();
      toast('Chat gelöscht');
      loadInbox(false); // Zahl an „Nachrichten“ neu
    } catch (e) {
      console.error(e);
      toast((e && e.message) || 'Der Chat konnte nicht gelöscht werden.');
    }
  }

  /* ---------- Unterhaltung ---------- */
  let thread = null, threadTimer = 0, threadSig = '';
  function leaveThread() {
    clearInterval(threadTimer);
    thread = null;
    $('threadPane').hidden = true;
    document.body.classList.remove('in-thread');
    $('inboxList').hidden = false;
    $('msgTabs').hidden = false;
    document.querySelector('#view-messages .page-title').hidden = false;
  }
  function closeThread() { leaveThread(); loadInbox(true); }
  // Angebot der Unterhaltung als Karte: Verkäufer nimmt an oder lehnt ab, Käufer zieht zurück, nach der Annahme „verkauft“ oder wieder anbieten
  const OFFER_STATUS = { open: 'offen', accepted: 'angenommen', declined: 'abgelehnt', withdrawn: 'zurückgezogen' };
  function renderOffer(o) {
    const box = $('threadOffer');
    box.replaceChildren();
    $('threadItemAct').replaceChildren();
    box.hidden = !o;
    if (!o) return;
    const price = o.none ? '' : Number(o.amount).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
    const counter = !!o.by_seller; // Gegenangebot: der Verkäufer hat den Preis genannt, der Käufer antwortet
    if (!o.none) box.append(el('b', null, counter ? 'Gegenangebot' : 'Angebot'), el('span', null, price), el('span', 'offer-status', o.listing === 'sold' ? 'verkauft' : OFFER_STATUS[o.status] || o.status));
    const actions = el('div', 'offer-actions');
    const act = (label, cls, fn) => {
      const b = el('button', cls, label); b.type = 'button';
      b.onclick = async () => {
        b.disabled = true;
        try { await fn(); } catch (e) { console.error(e); toast((e && e.message) || 'Das hat nicht geklappt'); }
        refreshThread(true);
      };
      actions.append(b);
    };
    const rpc = async (name, args) => { const { error } = await Cloud.client().rpc(name, args); if (error) throw error; };
    // can_offer kommt vom Server (Migration 0067): der Verkäufer kann einen Preis nennen, solange das Teil frei ist
    const canCounter = !!(o.seller && o.can_offer);
    // can_reply (Migration 0105): der Käufer kann ein Gegenangebot selbst beantworten, wenn darunter noch Platz ist;
    // min ist die Untergrenze vom Server (25 % unter dem Verkaufspreis, ohne Verkaufspreis die Hälfte vom ersten Preis des Verkäufers)
    const canReply = !!(o.buyer && o.can_reply && !(o.min != null && Number(o.amount) <= Number(o.min)));
    if (o.none) {
      // Der Knopf sitzt rechts im grauen Feld mit dem Teil, eine eigene Karte gibt es nicht (Handy: „Verhandeln“, Computer: „Angebot machen“)
      const phone = window.matchMedia('(max-width: 700px)').matches;
      const b = el('button', 'btn primary', phone ? 'Verhandeln' : 'Angebot machen'); b.type = 'button';
      b.onclick = () => askCounter(o);
      $('threadItemAct').append(b);
      box.hidden = true;
      return;
    } else if (o.listing === 'sold') {
      box.append(el('p', 'muted small offer-note', 'Dieses Teil ist verkauft.'));
      // Über die App bezahlt: Sendungsnummer eintragen (Verkäufer) bzw. ansehen, nach einer Erstattung der Hinweis dazu
      if (o.status === 'accepted' || o.status === 'withdrawn') { const ship = el('div', 'offer-ship'); box.append(ship); showShipping(ship, o); }
      if (o.status === 'accepted') {
        if (!o.confirmed) {
          if (o.buyer) {
            box.append(el('p', 'muted small offer-note', 'Hast du das Teil bekommen und passt alles? Dann bestätige den Erhalt: Es landet in deinem Kleiderschrank, danach könnt ihr euch bewerten.'));
            act('Erhalt bestätigen, alles passt', 'btn primary', async () => {
              if (!(await askConfirm('Teil erhalten und alles in Ordnung? Es kommt in deinen Kleiderschrank und verschwindet beim Verkäufer.', 'Alles passt'))) return;
              await rpc('confirm_receipt', { p_offer: o.id });
              toast('Bestätigt, das Teil kommt in deinen Kleiderschrank');
              if (typeof Cloud !== 'undefined') Cloud.sync();
            });
          } else box.append(el('p', 'muted small offer-note', 'Sobald der Käufer den Erhalt bestätigt, wechselt das Teil in seinen Kleiderschrank. Danach könnt ihr euch bewerten.'));
        } else if (o.reviewed) box.append(el('p', 'muted small offer-note', 'Du hast diesen Kauf bewertet.'));
        else act('Bewertung abgeben', 'btn primary', () => askReview(o.id, thread.other));
      }
    } else if (o.status === 'open' && (counter ? o.seller : o.buyer)) { // mein Angebot, die andere Seite ist dran
      box.append(el('p', 'muted small offer-note', counter ? 'Der Käufer hat noch nicht geantwortet.' : 'Der Verkäufer hat noch nicht geantwortet.'));
      act('Zurückziehen', 'btn', () => rpc('answer_offer', { p_offer: o.id, p_action: 'withdraw' }));
    } else if (o.status === 'open') {
      if (counter) box.append(el('p', 'muted small offer-note', 'Der Verkäufer schlägt dir diesen Preis vor.'));
      act('Annehmen', 'btn primary', () => rpc('answer_offer', { p_offer: o.id, p_action: 'accept' }));
      if (canCounter || canReply) act('Gegenangebot', 'btn', () => askCounter(o));
      act('Ablehnen', 'btn', () => rpc('answer_offer', { p_offer: o.id, p_action: 'decline' }));
    } else if (o.status !== 'accepted') { // abgelehnt oder zurückgezogen: der Verkäufer kann trotzdem einen Preis nennen
      if (canCounter) act('Gegenangebot senden', 'btn', () => askCounter(o));
    } else {
      const note = el('p', 'muted small offer-note', 'Die Bezahlung läuft direkt zwischen euch. Empfohlen: PayPal „Waren und Dienstleistungen“, sonst gibt es bei Betrug kein Geld zurück.');
      box.append(note);
      // Bezahlen in der App (Stripe, Etappe 2): solange getestet wird, nur wenn kauf_moeglich es erlaubt (Admins, Verkäufer mit Stripe-Konto)
      // Verkäufer: passender Text, wenn der Käufer in der App bezahlen kann (Migration 0093)
      if (o.seller) kannInApp(thread.other, true, () => {
        note.textContent = 'Der Käufer bezahlt sicher in der App. Verschick das Teil erst, wenn hier „Bezahlt“ steht. Dein Geld wird nach der Zustellung freigegeben.';
      });
      if (typeof Kasse !== 'undefined') {
        const ctx = { ...thread };
        Cloud.client().rpc('kauf_moeglich', { p_offer: o.id }).then(({ data }) => {
          if (!data || !thread || thread.id !== ctx.id) return;
          if (data.kauf && ['bezahlt', 'versendet', 'zugestellt', 'freigegeben'].includes(data.kauf.status)) { note.textContent = 'Bezahlt wurde sicher in der App.'; return; }
          if (!o.buyer || !data.bezahlbar) return;
          note.textContent = 'Bezahle sicher in der App. Auf Wunsch mit Käuferschutz: Dann bekommst du dein Geld zurück, wenn das Teil nicht ankommt oder nicht der Beschreibung entspricht.';
          const b = el('button', 'btn primary', 'Jetzt bezahlen'); b.type = 'button';
          b.onclick = () => Kasse.open(o.id, ctx);
          actions.prepend(b);
          if (!actions.parentNode) box.append(actions);
        }).catch(() => { /* ohne Migration 0083: alter Ablauf */ });
      }
      if (o.seller) {
        act('Als verkauft markieren', 'btn primary', async () => {
          if (!(await askConfirm('Als verkauft markieren? Das Teil wird privat gestellt. Es wechselt in den Kleiderschrank des Käufers, sobald er den Erhalt bestätigt.', 'Verkauft'))) return;
          await rpc('mark_sold', { p_item: o.item_id });
          const it = typeof itemById === 'function' ? itemById(o.item_id) : null;
          if (it) {
            applyVisibility(it, 'private');
            await dbPut('items', it);
            if (typeof renderCloset === 'function') renderCloset();
          }
          toast('Als verkauft markiert');
        });
        act('Wieder anbieten', 'btn', async () => { await rpc('release_listing', { p_item: o.item_id }); toast('Wieder im Angebot'); });
      }
    }
    if (actions.children.length) box.append(actions);
  }
  /* Versand eines in der App bezahlten Teils (Migration 0086). Der Stand wird gemerkt, damit die Karte beim
     Nachladen alle 10 Sekunden nicht flackert. */
  const TRACK_URL = {
    DHL: 'https://www.dhl.de/de/privatkunden/pakete-empfangen/verfolgen.html?piececode=',
    Hermes: 'https://www.myhermes.de/empfangen/sendungsverfolgung/sendungsinformation#',
    DPD: 'https://tracking.dpd.de/status/de_DE/parcel/',
    GLS: 'https://gls-group.com/DE/de/paketverfolgung?match=',
  };
  const kaufSeen = {};
  function showShipping(box, o) {
    const draw = (k) => {
      box.replaceChildren();
      if (!k) return;
      if (k.status === 'erstattet') {
        box.append(el('p', 'muted small offer-note', o.seller ? 'Das JAWNZ-Team hat dem Käufer das Geld zurückgegeben.' : 'Du bekommst dein Geld zurück. Je nach Bank dauert das ein paar Tage.'));
        return;
      }
      if (k.status === 'bezahlt') {
        box.append(el('p', 'muted small offer-note', o.seller ? 'Bezahlt. Verschick das Teil innerhalb von 5 Tagen und trag dann die Sendungsnummer ein.'
          : 'Bezahlt. Der Verkäufer hat 5 Tage Zeit zum Verschicken.'));
      } else if (k.carrier && k.tracking) {
        const p = el('p', 'small offer-note offer-track');
        const a = el('a', null, 'Sendung verfolgen'); a.href = (TRACK_URL[k.carrier] || '') + encodeURIComponent(k.tracking); a.target = '_blank'; a.rel = 'noopener';
        p.append(raw(el('span', null, k.carrier + ' · ' + k.tracking)));
        if (TRACK_URL[k.carrier]) p.append(a);
        box.append(p);
      }
      const offen = ['bezahlt', 'versendet', 'zugestellt'].includes(k.status);
      if (k.problem_at && offen) box.append(el('p', 'muted small offer-note', 'Problem gemeldet. Das Geld bleibt festgehalten, das JAWNZ-Team schaut sich das an.'));
      else if (k.status === 'zugestellt') box.append(el('p', 'muted small offer-note', o.seller ? 'Zugestellt. Das Geld wird freigegeben, wenn der Käufer bestätigt, spätestens 2 Tage nach der Zustellung.'
        : 'Zugestellt. Du hast 2 Tage zum Prüfen, danach wird das Geld freigegeben.'));
      else if (k.status === 'freigegeben') box.append(el('p', 'muted small offer-note', o.seller ? 'Das Geld ist freigegeben. Du kannst es unter „Auszahlungen“ auszahlen.' : 'Das Geld ist für den Verkäufer freigegeben.'));
      // Problem melden: nur der Käufer, nur mit Käuferschutz, solange das Geld nicht freigegeben ist (Migration 0088)
      if (o.buyer && k.schutz && offen && !k.problem_at) {
        const b = el('button', 'btn', 'Problem melden'); b.type = 'button';
        b.onclick = () => askProblem(o.id, k);
        const row = el('div', 'offer-actions'); row.append(b); box.append(row);
      }
      if (o.seller && (k.status === 'bezahlt' || k.status === 'versendet')) {
        const b = el('button', k.status === 'bezahlt' ? 'btn primary' : 'btn', k.status === 'bezahlt' ? 'Sendungsnummer eintragen' : 'Nummer ändern');
        b.type = 'button';
        b.onclick = () => askShipping(o.id, k);
        const row = el('div', 'offer-actions'); row.append(b); box.append(row);
      }
    };
    draw(kaufSeen[o.id]);
    Cloud.client().rpc('kauf_moeglich', { p_offer: o.id }).then(({ data }) => {
      if (!data) return;
      kaufSeen[o.id] = data.kauf;
      draw(data.kauf);
    }).catch(() => { /* ohne Migration 0083: nichts anzeigen */ });
  }
  let shipOffer = null;
  function askShipping(offerId, k) {
    shipOffer = offerId;
    $('shipCarrier').value = 'DHL'; // zunächst nur DHL, Hermes und DPD kommen noch
    $('shipNr').value = k.tracking || '';
    $('shipError').textContent = '';
    $('shipSend').disabled = false;
    $('shipDialog').showModal();
  }
  async function sendShipping() {
    const sb = Cloud.client();
    if (!shipOffer || !sb || $('shipSend').disabled) return;
    const carrier = $('shipCarrier').value, nr = $('shipNr').value.replace(/[\s-]/g, '').toUpperCase();
    if (!carrier) { $('shipError').textContent = 'Bitte wähle das Versandunternehmen.'; return; }
    if (!/^[A-Z0-9]{8,35}$/.test(nr)) { $('shipError').textContent = 'Die Sendungsnummer sieht nicht richtig aus.'; return; }
    $('shipSend').disabled = true;
    try {
      const { error } = await sb.rpc('kauf_versenden', { p_offer: shipOffer, p_carrier: carrier, p_tracking: nr });
      if (error) throw error;
      $('shipDialog').close();
      toast('Sendungsnummer gespeichert');
      refreshThread(true);
    } catch (e) {
      console.error(e);
      $('shipError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    }
    $('shipSend').disabled = false;
  }
  let problemOffer = null, problemKauf = null;
  function askProblem(offerId, k) {
    problemOffer = offerId;
    problemKauf = k.id;
    $('probPhotos').value = '';
    $('probReason').value = '';
    $('probText').value = '';
    $('probError').textContent = '';
    $('probSend').disabled = false;
    $('problemDialog').showModal();
  }
  async function sendProblem() {
    const sb = Cloud.client();
    if (!problemOffer || !sb || $('probSend').disabled) return;
    const grund = $('probReason').value;
    if (!grund) { $('probError').textContent = 'Bitte wähle, was nicht passt.'; return; }
    const fotos = [...$('probPhotos').files];
    if (fotos.length > 3) { $('probError').textContent = 'Höchstens 3 Fotos.'; return; }
    $('probSend').disabled = true;
    try {
      const { error } = await sb.rpc('kauf_problem_melden', { p_offer: problemOffer, p_grund: grund, p_text: $('probText').value });
      if (error) throw error;
      // Erst ist das Geld angehalten, dann die Fotos: eigener Speicher, den nur das JAWNZ-Team liest (nicht der Chat)
      let fehlt = false;
      for (const file of fotos) {
        try {
          const blob = await shrinkPhoto(file);
          const path = problemKauf + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.jpg';
          const up = await sb.storage.from('problem').upload(path, blob, { contentType: 'image/jpeg' });
          if (up.error) throw up.error;
          const r = await sb.rpc('kauf_problem_foto', { p_offer: problemOffer, p_path: path });
          if (r.error) throw r.error;
        } catch (x) { console.error(x); fehlt = true; }
      }
      $('problemDialog').close();
      toast(fehlt ? 'Problem gemeldet, aber ein Foto konnte nicht hochgeladen werden.' : 'Problem gemeldet');
      refreshThread(true);
    } catch (e) {
      console.error(e);
      $('probError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    }
    $('probSend').disabled = false;
  }
  /* Gegenangebot: Verkäufer und Käufer nennen im Chat abwechselnd ihren Preis */
  let cntCtx = null;
  function askCounter(o) {
    if (!thread) return;
    const buyer = !!o.buyer; // der Käufer antwortet auf das Gegenangebot
    cntCtx = { thread: thread.id, price: o.price != null ? Number(o.price) : null, buyer, below: buyer ? Number(o.amount) : null, min: buyer && o.min != null ? Number(o.min) : null };
    $('cntTitle').textContent = o.none ? 'Angebot machen' : 'Gegenangebot';
    $('cntWhat').textContent = thread.other + ' · ' + $('threadItem').textContent;
    $('cntHint').textContent = buyer ? 'Vorgeschlagen wurden ' + money(o.amount) + '. Dein Preis muss darunter liegen' + (o.min == null ? '.' : ' (mindestens ' + money(o.min) + ').')
      : o.price == null ? 'Das Teil steht nicht zum Verkauf. Nimmt der Käufer an, wird es zu diesem Preis reserviert.'
      : 'Verkaufspreis ' + money(o.price) + (o.none ? '.' : ', geboten wurden ' + money(o.amount) + '.');
    $('cntAmt').value = '';
    $('cntError').textContent = '';
    $('cntSend').disabled = false;
    $('counterDialog').showModal();
  }
  async function sendCounter() {
    const c = cntCtx, sb = Cloud.client();
    if (!c || !sb || $('cntSend').disabled) return;
    const text = $('cntAmt').value.trim().replace(',', '.'), amount = Number(text);
    if (!text || !isFinite(amount) || amount < 1) { $('cntError').textContent = 'Bitte gib deinen Preis ein (mindestens 1 €).'; return; }
    if (c.buyer && Math.round(amount * 100) >= Math.round(c.below * 100)) { $('cntError').textContent = 'Dein Preis muss unter dem Gegenangebot liegen. Sonst nimm es an.'; return; }
    if (c.buyer && c.min != null && Math.round(amount * 100) < Math.round(c.min * 100)) { $('cntError').textContent = 'Dein Angebot muss mindestens ' + money(c.min) + ' betragen.'; return; }
    if (c.price != null && amount > c.price) { $('cntError').textContent = 'Dein Preis darf nicht über dem Verkaufspreis liegen.'; return; }
    if (amount > 100000) { $('cntError').textContent = 'Der Preis darf höchstens 100.000 € sein.'; return; }
    $('cntSend').disabled = true;
    try {
      const { error } = await sb.rpc(c.buyer ? 'send_buyer_counter' : 'send_counter_offer', { p_thread: c.thread, p_amount: Math.round(amount * 100) / 100 });
      if (error) throw error;
      $('counterDialog').close();
      toast('Gegenangebot gesendet');
      refreshThread(true);
    } catch (e) {
      console.error(e);
      $('cntError').textContent = (e && e.message) || 'Das hat nicht geklappt.';
    }
    $('cntSend').disabled = false;
  }
  async function refreshOffer() {
    const sb = Cloud.client();
    if (!thread || !sb) return;
    const id = thread.id;
    try {
      const { data, error } = await sb.rpc('thread_offer', { p_thread: id });
      if (error) throw error;
      if (thread && thread.id === id) renderOffer(data);
    } catch (e) { console.error(e); }
  }
  async function refreshThread(scroll) {
    const sb = Cloud.client();
    if (!thread || !sb) return;
    const id = thread.id;
    refreshOffer();
    let msgs;
    try {
      const { data, error } = await sb.rpc('thread_messages', { p_interest: id });
      if (error) throw error;
      msgs = data || [];
    } catch (e) {
      console.error(e);
      const b = $('threadMsgs');
      if (thread && thread.id === id && b.querySelector('.loading')) {
        b.replaceChildren();
        const n = el('div', 'notice error'); n.append(el('p', null, 'Die Unterhaltung konnte nicht geladen werden.'));
        const r = el('button', 'btn', 'Nochmal versuchen'); r.type = 'button'; r.onclick = () => refreshThread(true); n.append(r);
        b.append(n);
      }
      return;
    }
    if (!thread || thread.id !== id) return;
    const last = msgs[msgs.length - 1];
    const sig = id + '|' + msgs.length + '|' + (last ? last.at + '|' + (last.text || '') + '|' + (last.image || '') : '');
    if (!scroll && sig === threadSig) return; // nichts Neues: nicht neu zeichnen (sonst blinken die Fotos)
    threadSig = sig;
    const box = $('threadMsgs');
    const atEnd = scroll || box.scrollHeight - box.scrollTop - box.clientHeight < 40;
    const paths = msgs.filter((m) => m.image).map((m) => m.image);
    let urls = {};
    if (paths.length) {
      try {
        const { data } = await sb.storage.from('chat').createSignedUrls(paths, 3600);
        for (const r of data || []) if (r.signedUrl) urls[r.path] = r.signedUrl;
      } catch (e) { /* die Bild-Absicherung holt die Links einzeln nach */ }
      if (!thread || thread.id !== id) return;
    }
    box.replaceChildren();
    for (const m of msgs) {
      const b = el('div', 'bubble' + (m.system ? ' system' : m.mine ? ' mine' : ''));
      if (m.system) b.append(el('b', 'bot-tag', 'JAWNZ Bot'));
      if (m.image) {
        const a = el('a', 'bubble-img');
        a.href = urls[m.image] || emptyLink('chat', m.image); a.target = '_blank'; a.rel = 'noopener';
        const im = el('img'); im.alt = 'Foto'; im.loading = 'lazy'; im.src = urls[m.image] || emptyLink('chat', m.image);
        im.onload = () => { if (atEnd) box.scrollTop = box.scrollHeight; };
        a.append(im); b.append(a);
      }
      if (m.text) b.append(m.system ? el('span', null, m.text) : raw(el('span', null, m.text)));
      b.append( el('time', 'muted small', new Date(m.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })));
      box.append(b);
    }
    if (atEnd) box.scrollTop = box.scrollHeight;
  }
  function openThread(m, subject) {
    thread = { id: m.id, other: m.other, kind: m.kind, row: m }; // row: die ganze Zeile, um den Chat so wieder zu öffnen (Kasse → Zurück)
    $('inboxList').hidden = true;
    $('msgTabs').hidden = true;
    $('inboxEmpty').classList.remove('show');
    document.querySelector('#view-messages .page-title').hidden = true;
    $('threadPane').hidden = false;
    document.body.classList.add('in-thread');
    // Team-Nachrichten: der graue Kasten „JAWNZ“ steht oben neben „Zurück“, Absender und Bildplatz entfallen
    const isTeam = m.kind === 'team', isDirect = m.kind === 'direct', headBox = document.querySelector('#threadPane .thread-head');
    $('threadWho').hidden = isTeam; $('threadThumb').hidden = isTeam;
    $('threadItemBox').hidden = isDirect;
    $('threadItemBox').classList.toggle('in-head', isTeam);
    $('threadItemWrap').hidden = isTeam || isDirect;
    if (isTeam) headBox.append($('threadItemBox')); else $('threadItemWrap').prepend($('threadItemBox'));
    $('threadWho').replaceChildren(m.kind === 'team' ? el('span', 'avatar md', 'J') : avatarFor(m.other, 'md'), el('span', null, m.kind === 'team' ? 'JAWNZ' : m.other));
    // Das Teil, um das es geht: kleines Bild, Name und Art der Anfrage
    $('threadItem').textContent = isDirect ? '' : m.kind === 'team' ? 'JAWNZ' : (m.record_name || (m.kind === 'interest' ? 'Teil' : 'Wunsch'));
    $('threadAbout').textContent = isDirect ? '' : m.kind === 'team' ? 'Nachricht von JAWNZ' : m.kind === 'interest'
      ? (m.mine ? 'Deine Anfrage zu diesem Teil' : 'Anfrage zu deinem Teil')
      : (m.mine ? 'Dein Angebot zu diesem Wunsch' : 'Angebot zu deinem Wunsch') + (m.ref_name ? ': ' + m.ref_name : '');
    const th = $('threadThumb');
    th.replaceChildren();
    const ownIt = m.record_id && !m.mine && m.kind === 'interest' && typeof itemById === 'function' ? itemById(m.record_id) : null;
    if (ownIt && ownIt.blob) { const i = el('img'); i.alt = ''; i.src = urlFor(ownIt); th.append(i); }
    else if (m.record_path && m.kind !== 'team' && Cloud.client()) thumbUrls(Cloud.client(), [m.record_path]).then((u) => { if (u[m.record_path] && thread && thread.id === m.id) { const i = el('img'); i.alt = ''; i.src = u[m.record_path]; th.replaceChildren(i); } });
    const owner = m.mine ? m.other : (Cloud.user() && Cloud.user().name);
    const box = $('threadItemBox');
    box.disabled = !(m.kind === 'interest' && m.record_id && owner);
    box.onclick = async () => {
      if (box.disabled) return;
      const sb = Cloud.client();
      let it = null;
      try { if (sb && navigator.onLine) { const r = await sb.rpc('thread_item', { p_thread: m.id }); if (!r.error) it = r.data; } } catch (e) { /* Migration 0051 fehlt noch: dann wie bisher zum Teil */ }
      if (!it || it.available) { location.hash = itemLink(owner, m.record_id); return; }
      showOldItem(it); // Anzeige ist nicht mehr öffentlich (verkauft oder übergeben): trotzdem ansehen
    };
    $('threadOffer').hidden = true;
    $('threadErr').hidden = true;
    $('threadInput').value = '';
    const tl = el('div', 'loading'); tl.append(el('span', 'spinner'), el('span', null, 'Lade …'));
    $('threadMsgs').replaceChildren(tl);
    refreshThread(true);
    clearInterval(threadTimer);
    threadTimer = setInterval(() => { if (document.hidden || !$('threadPane').offsetParent) return; refreshThread(false); }, 3000); // Antworten und Käufe des anderen erscheinen nach spätestens ca. 3 Sekunden
  }

  // Direktchat wie bei Instagram: einer je Person, ohne Teil. Die Datenbank gibt immer denselben zurück,
  // Kauf-Unterhaltungen mit derselben Person bleiben davon getrennt.
  async function openUserChat(name) {
    const sb = Cloud.client();
    if (!sb || !Cloud.user()) { loginGate('Nachrichten'); return; }
    if (!navigator.onLine) { toast('Für Nachrichten brauchst du eine Internetverbindung.'); return; }
    try {
      const { data: id, error } = await sb.rpc('open_direct_chat', { p_username: name });
      if (error) throw error;
      if (!id) throw new Error('Der Chat konnte nicht geöffnet werden.');
      history.pushState(null, '', location.pathname + location.search);
      await route();
      showView('messages');
      openThread({ id, other: name, kind: 'direct' });
    } catch (e) {
      console.error(e);
      toast((e && e.message) || 'Der Chat konnte nicht geöffnet werden.');
    }
  }
  // Foto verkleinern (längste Seite 1280 px) und als JPEG ablegen
  function shrinkPhoto(file) {
    return new Promise((resolve, reject) => {
      const url = URL.createObjectURL(file);
      const img = new Image();
      img.onload = () => {
        const k = Math.min(1, 1280 / Math.max(img.naturalWidth, img.naturalHeight));
        const c = document.createElement('canvas');
        c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
        const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
        URL.revokeObjectURL(url);
        c.toBlob((b) => (b ? resolve(b) : reject(new Error('Foto'))), 'image/jpeg', 0.82);
      };
      img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Foto')); };
      img.src = url;
    });
  }
  async function sendReply(e, file) {
    if (e) e.preventDefault();
    const text = $('threadInput').value.trim();
    const sb = Cloud.client();
    if ((!text && !file) || !thread || !sb) return;
    const err = $('threadErr');
    err.hidden = true;
    if (!navigator.onLine) { err.textContent = 'Dafür brauchst du eine Internetverbindung.'; err.hidden = false; return; }
    const btn = $('threadForm').querySelector('button');
    btn.disabled = true;
    try {
      let path = null;
      if (file) {
        const blob = await shrinkPhoto(file);
        path = thread.id + '/' + (crypto.randomUUID ? crypto.randomUUID() : Date.now() + '-' + Math.random().toString(36).slice(2)) + '.jpg';
        const up = await sb.storage.from('chat').upload(path, blob, { contentType: 'image/jpeg' });
        if (up.error) throw up.error;
      }
      const { error } = await sb.rpc('send_reply', { p_interest: thread.id, p_body: text, p_image: path });
      if (error) throw error;
      $('threadInput').value = '';
      await refreshThread(true);
    } catch (x) {
      console.error(x);
      err.textContent = (x && x.message) || 'Senden hat nicht geklappt.';
      err.hidden = false;
    }
    btn.disabled = false;
  }
  function wireThread() {
    $('threadBack').onclick = closeThread;
    $('threadWho').onclick = () => { if (thread && thread.kind !== 'team') location.hash = '#/u/' + thread.other; };
    $('threadForm').onsubmit = (e) => sendReply(e);
    $('threadPhoto').onchange = (e) => { const f = e.target.files[0]; e.target.value = ''; if (f) sendReply(null, f); };
  }

  /* ---------- Eigenes Profil: Foto und Text ---------- */
  let ownCity = '';
  let ownBio = '';
  let ownAvatar = null; // Data-URL oder null
  let pendingAvatar; // undefined = unverändert, '' = entfernen, sonst neue Data-URL
  // Zeigt ein Profilbild, sonst den Anfangsbuchstaben
  function paintAvatar(node, url, name, animate) {
    node.replaceChildren();
    node.classList.toggle('has-img', !!url);
    if (url && isGif(url) && !animate) { // GIF-Profilbild: nur auf der Profilseite bewegt, überall sonst das erste Bild
      node.classList.remove('has-img');
      node.textContent = ((name || '?')[0] || '?').toUpperCase();
      still(url).then((u) => { if (u && !node.querySelector('img')) { node.classList.add('has-img'); node.replaceChildren(); const i = el('img'); i.alt = ''; i.src = u; node.append(i); } });
      return;
    }
    if (url && animate && isGif(url)) { // eigener Player: iOS hält GIFs im Energiesparmodus an, so bewegt sich das Bild immer
      const c = playGif(url);
      if (c) { node.append(c); return; }
    }
    if (url) { const i = el('img'); i.alt = ''; i.src = url; node.append(i); } else node.textContent = ((name || '?')[0] || '?').toUpperCase();
  }
  // Admins: roter Name. Die Liste kommt einmal vom Server; Namen tragen data-uname und werden nachträglich eingefärbt.
  let adminSet = new Set();
  function nameTag(node, name) {
    node.setAttribute('data-uname', name);
    node.classList.toggle('admin-name', adminSet.has(name));
    return node;
  }
  function markAdmins(root) {
    for (const n of (root || document).querySelectorAll('[data-uname]')) n.classList.toggle('admin-name', adminSet.has(n.getAttribute('data-uname')));
  }
  async function loadAdminNames() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return;
    try {
      const { data, error } = await sb.rpc('admin_names');
      if (error || !Array.isArray(data)) return; // Migration 0100 fehlt noch: alle Namen bleiben normal
      adminSet = new Set(data);
      markAdmins();
    } catch (e) { /* kein Netz */ }
  }
  const isAdminName = (n) => adminSet.has(n);
  // Profilbilder anderer liegen zwölf Stunden auf dem Gerät: sie können groß sein und würden sonst bei jedem Öffnen neu geladen
  const AVATAR_MS = 12 * 60 * 60 * 1000;
  let avatarDb = null;
  const avatarStore = (mode, run) => new Promise((resolve) => { // ohne Speicher (privates Fenster) kommt null: dann wird geholt
    if (!avatarDb) avatarDb = new Promise((open) => {
      try {
        const q = indexedDB.open('jawnz-avatare', 1);
        q.onupgradeneeded = () => q.result.createObjectStore('a');
        q.onsuccess = () => open(q.result);
        q.onerror = () => open(null);
      } catch (e) { open(null); }
    });
    avatarDb.then((db) => {
      if (!db) return resolve(null);
      try {
        const t = db.transaction('a', mode), q = run(t.objectStore('a'));
        t.oncomplete = () => resolve(q.result);
        t.onerror = t.onabort = () => resolve(null);
      } catch (e) { resolve(null); }
    });
  });
  const avatarCache = new Map();
  async function loadAvatar(name) {
    const saved = await avatarStore('readonly', (s) => s.get(name));
    if (saved && Date.now() - saved.at < AVATAR_MS) return saved.data;
    const sb = Cloud.client();
    try {
      if (!sb || !navigator.onLine) throw new Error('offline');
      const r = await sb.rpc('profile_avatar', { p_username: name });
      if (r.error) throw r.error;
      const data = r.data || null; // auch „kein Bild“ wird gemerkt
      avatarStore('readwrite', (s) => s.put({ data, at: Date.now() }, name));
      return data;
    } catch (e) { // nicht merken, damit beim nächsten Anzeigen neu geholt wird; bis dahin das ältere Bild
      avatarCache.delete(name);
      return saved ? saved.data : null;
    }
  }
  function avatarOf(name) {
    if (!avatarCache.has(name)) avatarCache.set(name, loadAvatar(name));
    return avatarCache.get(name);
  }
  function forgetAvatar(name) {
    avatarCache.delete(name);
    return avatarStore('readwrite', (s) => s.delete(name));
  }
  // GIF-Profilbilder (nur Admins): bewegen sich nur auf der Profilseite, überall sonst Standbild mit dem ersten Bild
  const isGif = (url) => /^data:image\/gif/.test(url);
  // GIF selbst abspielen: Einzelbilder lesen (LZW) und auf ein Canvas zeichnen. Klappt etwas nicht, bleibt das normale Bild (null).
  function decodeGif(b) {
    if (b[0] !== 71 || b[1] !== 73 || b[2] !== 70) return null;
    const W = b[6] | (b[7] << 8), H = b[8] | (b[9] << 8);
    if (!W || !H || W * H > 1 << 20) return null;
    let p = 13, gct = null;
    if (b[10] & 0x80) { const n = 3 << ((b[10] & 7) + 1); gct = b.subarray(p, p + n); p += n; }
    const buf = new Uint8ClampedArray(W * H * 4), frames = [];
    let gce = { delay: 10, tr: -1, disp: 0 }, prev = null;
    const subs = () => { const parts = []; let n; while ((n = b[p++]) > 0) { parts.push(b.subarray(p, p + n)); p += n; } const out = new Uint8Array(parts.reduce((s, x) => s + x.length, 0)); let o = 0; for (const x of parts) { out.set(x, o); o += x.length; } return out; };
    const lzw = (min, data, total) => {
      const out = new Uint8Array(total), prefix = new Uint16Array(4096), suffix = new Uint8Array(4096), stack = new Uint8Array(4097);
      const clear = 1 << min, eoi = clear + 1;
      for (let i = 0; i < clear; i++) suffix[i] = i;
      let size = min + 1, mask = (1 << size) - 1, next = eoi + 1, old = -1, first = 0, bits = 0, nb = 0, ip = 0, op = 0;
      while (op < total) {
        while (nb < size && ip < data.length) { bits |= data[ip++] << nb; nb += 8; }
        if (nb < size) break;
        let code = bits & mask; bits >>= size; nb -= size;
        if (code === clear) { size = min + 1; mask = (1 << size) - 1; next = eoi + 1; old = -1; continue; }
        if (code === eoi) break;
        if (old === -1) { out[op++] = suffix[code]; old = code; first = code; continue; }
        const inc = code; let sp = 0;
        if (code >= next) { stack[sp++] = first; code = old; }
        while (code >= clear) { stack[sp++] = suffix[code]; code = prefix[code]; }
        first = suffix[code]; stack[sp++] = first;
        if (next < 4096) { prefix[next] = old; suffix[next] = first; next++; if ((next & mask) === 0 && next < 4096) { size++; mask = (1 << size) - 1; } }
        old = inc;
        while (sp > 0 && op < total) out[op++] = stack[--sp];
      }
      return out;
    };
    while (p < b.length) {
      const t = b[p++];
      if (t === 0x3b) break;
      if (t === 0x21) {
        const label = b[p++];
        if (label === 0xf9) { const f = b[p + 1]; gce = { disp: (f >> 2) & 7, tr: f & 1 ? b[p + 4] : -1, delay: (b[p + 2] | (b[p + 3] << 8)) * 10 }; }
        subs();
      } else if (t === 0x2c) {
        const x = b[p] | (b[p + 1] << 8), y = b[p + 2] | (b[p + 3] << 8), w = b[p + 4] | (b[p + 5] << 8), h = b[p + 6] | (b[p + 7] << 8), f = b[p + 8];
        p += 9;
        let ct = gct;
        if (f & 0x80) { const n = 3 << ((f & 7) + 1); ct = b.subarray(p, p + n); p += n; }
        const min = b[p++], idx = lzw(min, subs(), w * h);
        if (!ct) return null;
        if (prev && prev.disp === 2) { for (let r = 0; r < prev.h; r++) buf.fill(0, ((prev.y + r) * W + prev.x) * 4, ((prev.y + r) * W + prev.x + prev.w) * 4); }
        else if (prev && prev.disp === 3 && prev.snap) buf.set(prev.snap);
        const snap = gce.disp === 3 ? buf.slice() : null;
        const rows = new Array(h);
        if (f & 0x40) { let k = 0; for (const [s, st] of [[0, 8], [4, 8], [2, 4], [1, 2]]) for (let r = s; r < h; r += st) rows[r] = k++; } else for (let r = 0; r < h; r++) rows[r] = r;
        for (let r = 0; r < h; r++) for (let c = 0; c < w; c++) {
          const v = idx[rows[r] * w + c];
          if (v === gce.tr || x + c >= W || y + r >= H) continue;
          const o = ((y + r) * W + x + c) * 4;
          buf[o] = ct[v * 3]; buf[o + 1] = ct[v * 3 + 1]; buf[o + 2] = ct[v * 3 + 2]; buf[o + 3] = 255;
        }
        frames.push({ data: new ImageData(buf.slice(), W, H), delay: Math.max(gce.delay, 20) });
        prev = { disp: gce.disp, x, y, w, h, snap };
        gce = { delay: 10, tr: -1, disp: 0 };
        if (frames.length > 300) return null;
      } else return null;
    }
    return frames.length > 1 ? { W, H, frames } : null;
  }
  function playGif(url) {
    try {
      const g = decodeGif(Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (ch) => ch.charCodeAt(0)));
      if (!g) return null;
      const cv = document.createElement('canvas');
      cv.width = g.W; cv.height = g.H;
      const ctx = cv.getContext('2d');
      let n = 0;
      const tick = () => {
        if (!cv.isConnected && n > 0) return; // das Bild wurde ersetzt oder entfernt: aufhören
        const f = g.frames[n++ % g.frames.length];
        ctx.putImageData(f.data, 0, 0);
        setTimeout(tick, f.delay);
      };
      tick();
      return cv;
    } catch (e) { return null; }
  }
  const stillCache = new Map();
  function still(url) {
    if (!stillCache.has(url)) stillCache.set(url, new Promise((ok) => {
      const i = new Image();
      i.onload = () => {
        try {
          const c = document.createElement('canvas'), s = Math.min(i.naturalWidth, i.naturalHeight);
          c.width = c.height = 128;
          const g = c.getContext('2d');
          g.drawImage(i, (i.naturalWidth - s) / 2, (i.naturalHeight - s) / 2, s, s, 0, 0, 128, 128);
          const px = g.getImageData(0, 0, 128, 128).data;
          let sum = 0;
          for (let k = 0; k < px.length; k += 4) sum += px[k] + px[k + 1] + px[k + 2];
          ok(sum / (px.length / 4 * 3) < 6 ? null : c.toDataURL('image/jpeg', 0.85)); // ein ganz schwarzes erstes Bild (manche GIFs beginnen so) zeigt lieber den Buchstaben
        } catch (e) { ok(null); }
      };
      i.onerror = () => ok(null);
      i.src = url;
    }));
    return stillCache.get(url);
  }
  function avatarFor(name, cls) {
    const a = el('span', 'avatar' + (cls ? ' ' + cls : ''));
    paintAvatar(a, null, name);
    const show = (url) => paintAvatar(a, url, name);
    const me = Cloud.user();
    if (me && me.name === name && ownAvatar) show(ownAvatar);
    else avatarOf(name).then((url) => { if (url) show(url); });
    return a;
  }
  function paintOwnAvatars() {
    const u = Cloud.user();
    if ($('meAvatar')) paintAvatar($('meAvatar'), ownAvatar, u && u.name, true); // eigenes Profil: GIF bewegt sich
  }
  async function loadOwnText() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return;
    try {
      const { data, error } = await sb.rpc('my_profile_text');
      if (error) throw error;
      $('profBio').value = (data && data.bio) || '';
      ownBio = (data && data.bio) || '';
      renderMeHead();
      ownCity = (data && data.city) || ''; // wird nicht mehr angezeigt oder bearbeitet, bleibt beim Speichern aber unverändert
      ownAvatar = (data && data.avatar) || null;
      paintOwnAvatars();
    } catch (e) { console.error(e); }
  }
  // Ausschnitt wählen: Bild verschieben und zoomen, Ergebnis 256 × 256 px
  const crop = { bmp: null, zoom: 1, x: 0, y: 0 }; // x, y: Verschiebung des Bildmittelpunkts in Zeichenpixeln
  const CN = 256;
  function cropDraw() {
    const c = $('pfCanvas'), g = c.getContext('2d'), b = crop.bmp;
    if (!b) return;
    const s = Math.max(CN / b.width, CN / b.height) * crop.zoom, w = b.width * s, h = b.height * s;
    const mx = (w - CN) / 2, my = (h - CN) / 2; // so weit darf verschoben werden, dass der Rand nie leer bleibt
    crop.x = Math.max(-mx, Math.min(mx, crop.x));
    crop.y = Math.max(-my, Math.min(my, crop.y));
    g.fillStyle = '#fff'; g.fillRect(0, 0, CN, CN);
    g.drawImage(b, (CN - w) / 2 + crop.x, (CN - h) / 2 + crop.y, w, h);
  }
  function cropResult() { cropDraw(); return $('pfCanvas').toDataURL('image/jpeg', 0.85); }
  async function startCrop(file) {
    if (crop.bmp && crop.bmp.close) crop.bmp.close();
    crop.bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    crop.zoom = 1; crop.x = 0; crop.y = 0;
    $('pfCrop').hidden = false;
    cropDraw();
  }
  // Zoom um einen Punkt (f: Abstand zur Mitte in Zeichenpixeln); nie weiter heraus als bis das Bild den Kreis füllt
  function cropZoomTo(z, fx, fy) {
    z = Math.max(1, Math.min(5, z));
    const r = z / crop.zoom;
    crop.x = fx - (fx - crop.x) * r; crop.y = fy - (fy - crop.y) * r;
    crop.zoom = z;
    cropDraw();
  }
  function wireCrop() {
    const c = $('pfCanvas');
    const pts = new Map(); // aktive Finger/Maus
    let last = null; // Stand der Geste: Mittelpunkt und Fingerabstand
    const k = () => CN / c.getBoundingClientRect().width;
    const local = (cx, cy) => { const r = c.getBoundingClientRect(); return [(cx - r.left - r.width / 2) * k(), (cy - r.top - r.height / 2) * k()]; };
    const gesture = () => {
      const p = [...pts.values()];
      const mx = p.reduce((s, q) => s + q.x, 0) / p.length, my = p.reduce((s, q) => s + q.y, 0) / p.length;
      return { mx, my, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 };
    };
    c.onpointerdown = (e) => { pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); c.setPointerCapture(e.pointerId); last = gesture(); };
    c.onpointermove = (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const g = gesture();
      crop.x += (g.mx - last.mx) * k(); crop.y += (g.my - last.my) * k();
      if (g.d && last.d) { const [fx, fy] = local(g.mx, g.my); cropZoomTo(crop.zoom * g.d / last.d, fx, fy); } else cropDraw();
      last = g;
    };
    c.addEventListener('touchmove', (e) => e.preventDefault(), { passive: false }); // iPhone: beim Schieben bewegt sich nichts anderes mit
    c.onpointerup = c.onpointercancel = (e) => { pts.delete(e.pointerId); last = pts.size ? gesture() : null; };
    c.addEventListener('wheel', (e) => { e.preventDefault(); const [fx, fy] = local(e.clientX, e.clientY); cropZoomTo(crop.zoom * Math.exp(-e.deltaY / 300), fx, fy); }, { passive: false });
  }
  function openProfileEdit() {
    const u = Cloud.user();
    if (!u) return;
    pendingAvatar = undefined;
    $('pfCrop').hidden = true;
    $('pfAvatar').hidden = false;
    $('profMsg').textContent = '';
    $('profLink').value = profileLink(u.name);
    paintAvatar($('pfAvatar'), ownAvatar, u.name, true);
    $('pfPhotoDel').hidden = !ownAvatar;
    $('profileDialog').showModal();
    if (document.activeElement && document.activeElement.blur) document.activeElement.blur(); // kein Fokusrahmen auf dem ersten Knopf
    loadOwnText().then(() => { if (pendingAvatar === undefined) { paintAvatar($('pfAvatar'), ownAvatar, u.name, true); $('pfPhotoDel').hidden = !ownAvatar; } });
  }
  async function saveOwnText() {
    const msg = $('profMsg');
    msg.className = 'pw-msg err';
    if (!Cloud.client() || !navigator.onLine) { msg.textContent = 'Dafür brauchst du eine Internetverbindung.'; return; }
    $('profTextSave').disabled = true;
    try {
      const sb = Cloud.client();
      const { error } = await sb.rpc('update_my_profile', { p_bio: $('profBio').value, p_city: ownCity });
      if (error) throw error;
      ownBio = $('profBio').value.trim();
      renderMeHead();
      if (!$('pfCrop').hidden) pendingAvatar = cropResult();
      if (pendingAvatar !== undefined) {
        const r = await sb.rpc('set_my_avatar', { p_avatar: pendingAvatar });
        if (r.error) throw r.error;
        ownAvatar = pendingAvatar || null;
        if (Cloud.user()) forgetAvatar(Cloud.user().name);
        paintOwnAvatars();
      }
      $('profileDialog').close();
      toast('Profil gespeichert');
    } catch (e) { console.error(e); msg.textContent = 'Das hat nicht geklappt. Läuft die neueste Datenbank-Version?'; }
    $('profTextSave').disabled = false;
  }

  // Rückmeldung an den Melder: einmal zeigen, was aus den eigenen Meldungen wurde
  const OUTCOME = {
    hidden: 'Der gemeldete Eintrag wurde versteckt.',
    banned: 'Das Konto wurde gesperrt.',
    dismissed: 'Wir haben keinen Verstoß festgestellt.',
    done: 'Wir haben sie bearbeitet.',
  };
  async function checkReportUpdates() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return;
    try {
      const { data, error } = await sb.rpc('my_report_updates');
      if (error || !Array.isArray(data) || !data.length) return;
      const text = data.length === 1
        ? 'Deine Meldung zu ' + (data[0].target || 'einem Konto') + ': ' + (OUTCOME[data[0].outcome] || OUTCOME.done)
        : data.map((r) => (r.target || 'Konto') + ': ' + (OUTCOME[r.outcome] || OUTCOME.done)).join('\n');
      await sb.rpc('ack_report_updates', { p_ids: data.map((r) => r.id) });
      await askConfirm('Danke für deine Meldung.\n' + text, 'OK', true);
    } catch (e) { /* Migration 0019 fehlt noch oder kein Netz */ }
  }
  /* ---------- Navigation ---------- */
  let routeKey = '';
  async function route() {
    const name = parseHash(), itm = parseItemHash(), otf = parseOutfitHash(), brand = parseBrandHash(), mine = parseMineHash();
    const was = viewing, prevKey = routeKey;
    viewing = !!name || !!itm || !!otf || !!brand || !!mine;
    routeKey = location.hash;
    const shrink = was && !viewing ? shrinkOut($('publicView'), prevKey) : null; // Rückbewegung vorbereiten, solange die Seite noch da ist
    body.classList.toggle('viewing-profile', viewing);
    body.classList.toggle('viewing-own', !!mine); // am Handy mit Logo, wie die Teil-Seite aus dem Feed
    body.classList.toggle('viewing-item', !!itm || !!mine); // Teil-Seite (fremd oder eigen): am Handy ohne Logo
    body.classList.toggle('viewing-brand', !!brand); // sieht am Handy aus wie die Suche (ohne Logo)
    if (brand || prevKey.startsWith('#/m/')) document.querySelectorAll('.tab').forEach((t) => t.classList.toggle('active', t.dataset.view === (brand ? 'search' : topTab(state.view)))); // unten gehört die Marke zur Suche
    $('publicView').hidden = !viewing;
    $('landing').hidden = viewing || !body.classList.contains('guest');
    if (shrink) shrink();
    if (viewing) growIn($('publicView'), true, location.hash);
    if (name) await render(name);
    else if (itm) await renderItem(itm.name, itm.id, itm.comment);
    else if (otf) await renderOutfit(otf.name, otf.id);
    else if (brand) await renderBrand(brand);
    else if (mine) renderOwnItem(mine);
  }
  function leave() {
    const q = new URLSearchParams(location.search);
    q.delete('verwaltung'); // wer in der App weitergeht, ist nicht mehr „aus der Verwaltung“ da
    history.pushState(null, '', location.pathname + (q.toString() ? '?' + q : ''));
    route();
  }

  function wire() {
    window.addEventListener('hashchange', route);
    document.querySelector('.tabs').addEventListener('click', () => { if (viewing) leave(); });
    $('meProfile').onclick = openProfileEdit;
    wireCrop();
    $('pfCancel').onclick = () => $('profileDialog').close();
    $('pfPhoto').onclick = () => $('pfFile').click();
    $('pfFile').onchange = async () => {
      const f = $('pfFile').files[0];
      $('pfFile').value = '';
      if (!f) return;
      if (f.type === 'image/gif' && isAdminName(Cloud.user().name)) { // Admins: GIF bleibt animiert, deshalb ohne Zuschneiden
        if (f.size > 420 * 1024) { toast('Das GIF ist zu groß (höchstens 400 KB).'); return; }
        try {
          const url = await new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result); r.onerror = no; r.readAsDataURL(f); });
          pendingAvatar = url;
          $('pfCrop').hidden = true;
          $('pfAvatar').hidden = false;
          paintAvatar($('pfAvatar'), url, Cloud.user().name, true);
          $('pfPhotoDel').hidden = false;
        } catch (e) { console.error(e); toast('Das Bild konnte nicht gelesen werden.'); }
        return;
      }
      try {
        await startCrop(f);
        pendingAvatar = null; // wird beim Speichern aus dem Ausschnitt erzeugt
        $('pfAvatar').hidden = true;
        $('pfPhotoDel').hidden = false;
      } catch (e) { console.error(e); toast('Das Bild konnte nicht gelesen werden.'); }
    };
    $('pfPhotoDel').onclick = () => { pendingAvatar = ''; $('pfCrop').hidden = true; $('pfAvatar').hidden = false; paintAvatar($('pfAvatar'), null, Cloud.user().name); $('pfPhotoDel').hidden = true; };
    $('profTextSave').onclick = saveOwnText;
    $('revClose').onclick = () => $('reviewsDialog').close();
    $('oldItemClose').onclick = () => $('oldItemDialog').close();
    $('msgOrders').onclick = () => showView('orders');
    $('ordersBack').onclick = () => showView('messages');
    for (const [id, key] of [['ordersSide', 'side'], ['ordersState', 'state']]) {
      $(id).onclick = (e) => {
        const chip = e.target.closest('.chip');
        if (!chip) return;
        orderFilter[key] = chip.dataset[key];
        for (const c of $(id).children) c.classList.toggle('active', c === chip);
        renderOrders();
      };
    }
    $('peopleClose').onclick = () => $('peopleDialog').close();
    document.querySelectorAll('#msgTabs .msg-tab[data-tab]').forEach((t) => { t.onclick = () => { inboxTab = t.dataset.tab; renderInbox(); }; });
    $('intCancel').onclick = () => $('interestDialog').close();
    $('cntCancel').onclick = () => $('counterDialog').close();
    $('cntSend').onclick = sendCounter;
    $('shipCancel').onclick = () => $('shipDialog').close();
    $('shipSend').onclick = sendShipping;
    $('probCancel').onclick = () => $('problemDialog').close();
    $('probSend').onclick = sendProblem;
    $('cntAmt').onkeydown = (e) => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); sendCounter(); } };
    $('repCancel').onclick = () => $('reportDialog').close();
    $('repSend').onclick = sendReport;
    $('intSend').onclick = sendInterest;
    for (const ev of ['input', 'focus', 'blur']) $('intAmt').addEventListener(ev, intRefresh);
    $('profCopy').onclick = async () => {
      const text = $('profLink').value;
      try { await navigator.clipboard.writeText(text); toast('Link kopiert'); }
      catch (e) { $('profLink').select(); toast('Link markiert, bitte kopieren'); }
    };
  }

  // Wird vom Konto-Code nach dem Start (Gast oder angemeldet) aufgerufen
  async function start() {
    if (!started) { started = true; wire(); wireThread(); }
    loadAdminNames(); // roter Name für Admins
    if (Cloud.user()) { if (typeof Push !== 'undefined') Push.start(); if (typeof Payout !== 'undefined') Payout.start(); loadInbox(false); loadSocial(); loadOwnText(); loadOwnRating(); checkReportUpdates(); }
    await route();
  }

  // Mitglieder nach Benutzername suchen (nur Profile mit öffentlichen Einträgen)
  async function search(q) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) throw new Error('offline');
    const { data, error } = await sb.rpc('search_profiles', { p_query: q });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }

  // Öffentliche Teile anderer nach Marke oder Name suchen (Marke, Name oder Kategorie enthalten jedes Suchwort)
  async function fetchItems(q, f) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) throw new Error('offline');
    const { data, error } = await sb.rpc('search_public_items', { p_query: q, p_color: (f && f.color) || null, p_size: (f && f.size) || null, p_brand: (f && f.brand) || null });
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }
  // Treffer als Karten in `box` zeigen
  async function showItems(list, box, stale) {
    const sb = Cloud.client();
    box.replaceChildren();
    if (!list.length) return box.append(el('p', 'muted', 'Keine passenden Teile gefunden. Gefunden werden nur Teile, die andere öffentlich gestellt haben.'));
    const urls = await thumbUrls(sb, list.map((r) => r.path));
    if (stale()) return;
    box.replaceChildren();
    const grid = el('div', 'grid');
    for (const it of list) grid.append(feedCard(it, urls, 'items'));
    box.append(grid);
  }

  /* ---------- Markenseite (#/m/<marke>): alle öffentlichen Teile genau dieser Marke, weiter filterbar ---------- */
  let brandView = null; // Filter und Stelle der gezeigten Marke, damit „Zurück“ von einem Teil alles wieder so vorfindet
  // Marke antippen beginnt immer ohne alte Filter
  function openBrand(name) {
    brandView = null;
    noShrink = true; // vorwärts, also keine Rückbewegung der offenen Seite
    location.hash = brandLink(name);
  }
  const sameBrandKey = (s) => brandKey(s || '') || String(s || '').trim().toLowerCase();
  // Die Datenbank vergleicht Buchstaben genau: auch die bekannte Schreibweise und die ohne Sonderzeichen abfragen (Stüssy/Stussy, Levi's/Levis)
  function brandSpellings(name) {
    const known = KNOWN_BRANDS.find((b) => sameBrandKey(b) === sameBrandKey(name));
    const plain = (s) => s.normalize('NFD').replace(/[\u0300-\u036f'’.]/g, '');
    return [...new Set([name, plain(name), known, known && plain(known)].filter(Boolean).map((s) => s.toLowerCase()))];
  }
  // Am Handy ist die Marke ein Filterfeld wie in der Suche. Eine gewählte oder bekannte Marke gilt genau (die Datenbank
  // findet auch Marken, die den Namen nur enthalten, etwa „Carhartt WIP“ bei „Carhartt“), halb Getipptes auch als Wortteil.
  async function brandItems(f) {
    const q = f.q.trim().length >= 2 ? f.q.trim() : '', brand = f.brand.trim(), size = f.size.trim();
    const offer = (list) => list.filter((r) => !f.kind || r.vis === f.kind);
    if (!brand && !q && !f.color && !size) return offer(await feed('items', null, null)); // alles geleert: wie in der Suche die neuesten Teile
    const spellings = brand ? brandSpellings(brand) : [null];
    const lists = await Promise.all(spellings.map((b) => fetchRelated(q, { color: f.color, size, brand: b })));
    const seen = new Set();
    let list = lists.flat().filter((r) => { const id = r.username + '/' + r.id; return !seen.has(id) && !!seen.add(id); });
    if (brand) {
      const key = sameBrandKey(brand);
      list = list.filter((r) => (f.exact ? sameBrandKey(r.brand) === key : sameBrandKey(r.brand).includes(key)));
    }
    return offer(list);
  }
  // Am Handy sieht die Seite aus wie die Ergebnisse der Suche: oben Zurück und Suchfeld, darunter die Filter mit der Marke.
  // Am Computer: Name der Marke, darunter Textfeld und Filter.
  async function renderBrand(name) {
    const box = $('publicView'), phone = phoneSearch();
    box.replaceChildren();
    const memo = brandView && brandView.name === name ? brandView : (brandView = { name, brand: name, exact: true, q: '', kind: '', color: '', size: '', y: 0 });
    const back = el('button', (phone ? 'so-back' : 'btn') + ' pub-back back-btn', phone ? '' : 'Zurück');
    back.type = 'button';
    back.setAttribute('aria-label', 'Zurück');
    back.onclick = () => { if (history.length > 1) history.back(); else leave(); };
    let token = 0, timer = null;
    const later = () => { clearTimeout(timer); timer = setTimeout(load, 300); };
    const field = (node, key, label) => {
      node.value = memo[key];
      node.setAttribute('aria-label', label);
      node.addEventListener('input', () => { memo[key] = node.value; later(); });
      return node;
    };
    const input = (placeholder, max) => Object.assign(el('input'), { type: 'text', placeholder, maxLength: max, autocomplete: 'off' });
    const select = (options) => { const s = el('select'); for (const [value, text] of options) s.append(new Option(text, value)); return s; };
    const search = field(input(phone ? '' : 'Teil suchen', 60), 'q', 'In dieser Marke suchen'); // am Handy leer: die Marke steht im Filter
    const filters = [
      field(select([['', 'Alle Angebote'], ['public', 'Öffentlich'], ['sale', 'Kaufen']]), 'kind', 'Angebot'),
      field(select([['', 'Farbe'], ...COLORS.map((c) => [c, c])]), 'color', 'Farbe'),
      field(input('Größe', 20), 'size', 'Größe'),
    ];
    const bar = el('div', 'so-filters brand-filters');
    const results = el('div', 'brand-results');
    results.addEventListener('click', (e) => { if (e.target.closest('.card')) memo.y = window.scrollY; }, true);
    if (phone) {
      const head = el('div', 'so-head brand-head'), wrap = el('div', 'so-field');
      for (const [k, v] of [['autocapitalize', 'off'], ['autocorrect', 'off'], ['spellcheck', 'false'], ['enterkeyhint', 'search']]) search.setAttribute(k, v);
      search.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); search.blur(); } });
      // Lupe und Foto-Knopf wie im Suchfeld der Suche; ein Foto führt zur Fotosuche
      const camera = document.querySelector('#view-search .so-photo').cloneNode(true), file = camera.querySelector('input');
      file.removeAttribute('id');
      file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) searchByPhoto(f); });
      wrap.append(document.querySelector('#view-search .so-lens').cloneNode(true), search, camera);
      head.append(back, wrap);
      const brand = input('Marke', 40);
      brand.value = memo.brand;
      brand.setAttribute('aria-label', 'Marke');
      const known = (v) => KNOWN_BRANDS.some((b) => sameBrandKey(b) === sameBrandKey(v));
      brand.addEventListener('input', () => { memo.brand = brand.value; memo.exact = known(brand.value); later(); });
      brand.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); brand.blur(); } });
      brand.addEventListener('brandtake', () => { memo.brand = brand.value; memo.exact = true; brand.blur(); clearTimeout(timer); load(); });
      bar.append(...filters, brand);
      brandSuggest(brand); // dieselben Vorschläge wie beim Hochladen
      box.append(head, bar, results);
    } else {
      bar.append(search, ...filters);
      box.append(back, raw(el('h2', 'brand-title', name)), bar, results);
    }
    async function load() {
      const my = ++token, stale = () => my !== token || !results.isConnected;
      if (stale()) return;
      const fail = (text) => { results.replaceChildren(); message(results, text, { retry: load }); };
      if (!Cloud.client() || !navigator.onLine) return fail('Für die Suche brauchst du eine Internetverbindung.');
      const grid = el('div', 'grid');
      results.replaceChildren(grid);
      skeletons(grid, 4);
      try {
        const list = await brandItems(memo);
        if (stale()) return;
        await showItems(list, results, stale);
        if (!stale() && memo.y) { window.scrollTo(0, memo.y); memo.y = 0; }
      } catch (e) { console.error(e); if (!stale()) fail('Die Suche ist gerade nicht verfügbar.'); }
    }
    window.scrollTo(0, 0);
    await load();
  }

  /* ---------- Feed ---------- */
  // kind: items, outfits, following (Teile von Profilen, denen ich folge) oder saved (gemerkte Teile, ohne Nachladen)
  async function feed(kind, before, color) {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) throw new Error('offline');
    if (kind === 'saved') {
      if (before) return [];
      const { data, error } = await sb.rpc('my_saves');
      if (error) throw error;
      const list = Array.isArray(data) ? data.slice() : [];
      try { const o = await sb.rpc('my_outfit_saves'); if (!o.error && Array.isArray(o.data)) list.push(...o.data); } catch (e) { /* Funktion fehlt noch */ }
      return list.sort((a, b) => String(b.ts || '').localeCompare(String(a.ts || '')));
    }
    if (kind === 'picks') {
      const { data, error } = await sb.rpc('staff_pick_list');
      if (error) throw error;
      return before ? [] : (Array.isArray(data) ? data : []);
    }
    if (kind === 'foryou') {
      const { data, error } = await sb.rpc('feed_ranked', { p_offset: before || 0 });
      if (error) throw error;
      return Array.isArray(data) ? data : [];
    }
    const args = { p_kind: kind === 'outfits' ? 'outfits' : 'items', p_before: before || null, p_color: color || null };
    if (kind === 'following') args.p_mode = 'following';
    const { data, error } = await sb.rpc('feed_public', args);
    if (error) throw error;
    return Array.isArray(data) ? data : [];
  }
  // Stufe des Feeds (0 = neueste zuerst); ohne Netz oder bei Fehlern bleibt alles wie bisher
  async function feedStage() {
    const sb = Cloud.client();
    if (!sb || !navigator.onLine) return 0;
    try { const { data, error } = await sb.rpc('feed_stage'); return error ? 0 : Number(data) || 0; } catch (e) { return 0; }
  }
  // Zeile „Marke · Größe · Zustand“: jede Angabe einzeln, damit nur feste Wörter übersetzt werden (true = vom Nutzer eingegeben)
  function subLine(tag, cls, parts) {
    const used = parts.filter(([text]) => text);
    if (!used.length) return null;
    const line = el(tag, cls + ' sub-line');
    for (const [text, own] of used) { const s = el('span', null, text); line.append(own ? raw(s) : s); }
    return line;
  }
  // Karte wie bei Vinted: Besitzer oben, Foto, darunter Marke (sonst Name), Größe · Zustand und Preis
  function feedCard(rec, urls, kind, opts = {}) {
    const c = el('div', 'card feed-card' + (kind === 'items' ? '' : ' feed-outfit'));
    const open = () => { location.hash = kind === 'items' ? itemLink(rec.username, rec.id) : outfitLink(rec.username, rec.id); };
    const owner = el('button', 'feed-owner');
    owner.type = 'button';
    owner.append(avatarFor(rec.username, 'sm'), raw(el('span', null, rec.username)));
    owner.onclick = () => { location.hash = '#/u/' + rec.username; };
    const img = el('button', 'img feed-img');
    img.type = 'button';
    img.setAttribute('aria-label', (rec.name || 'Eintrag') + ' von ' + rec.username + ' ansehen');
    if (urls[rec.path]) { const i = el('img'); i.alt = ''; i.loading = 'lazy'; i.decoding = 'async'; i.dataset.cat = rec.category || ''; i.src = urls[rec.path]; img.append(i); }
    img.onclick = open;
    const meta = el('div', 'meta');
    if (kind === 'items') {
      meta.append(raw(el('span', 'feed-name', rec.brand || rec.name || '')));
      const sub = subLine('span', 'muted small', [[rec.size, true], [rec.cond]]);
      if (sub) meta.append(sub);
      if (rec.vis === 'sale') meta.append(el('b', 'feed-price', rec.price != null ? money(rec.price) : 'Zum Verkauf'));
    } else {
      meta.append(rec.name ? raw(el('b', null, rec.name)) : el('b', null, 'Outfit'));
    }
    if (opts.owner === false) c.append(img, meta); else c.append(owner, img, meta);
    const me3 = Cloud.user();
    const setN = !me3 || me3.name !== rec.username ? withHeart(c, kind === 'items' ? 'item' : 'outfit', rec.username, rec.id) : null;
    if (kind === 'items' && rec.username && rec.id && setN) likesFor(rec.username + '/' + rec.id, setN); // eigene Teile: Likes stehen nur auf der Teil-Seite (bei den Aufrufen), nicht im Schrank
    return c;
  }
  async function showFeed(list, grid, kind, given) { // given: schon bekannte Bild-Links (etwa offline vom Gerät)
    const sb = Cloud.client();
    const urls = given || (list.length ? await thumbUrls(sb, list.map((r) => r.path)) : {});
    const shape = kind === 'outfits' ? 'outfits' : 'items';
    for (const rec of list) grid.append(feedCard(rec, urls, rec.outfit ? 'outfits' : shape));
  }

  // Verlauf der Besitzer: oben, wer das Teil jetzt hat, darunter die Vorbesitzer vom neuesten zum ältesten. Namen führen zum Profil.
  function historyParts(current, currentNotes, former) {
    const day = (t) => new Date(t).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit', year: 'numeric' });
    const ul = el('ul');
    const row = (name, notes, now) => {
      const li = el('li', now ? 'now' : null), b = el(name ? 'button' : 'div', 'hist-row');
      const text = el('span', 'hist-text'), sub = el('span', 'hist-sub');
      for (const n of notes) sub.append(el('span', null, n));
      text.append(raw(el('b', null, name ? '@' + name : '@?')), sub);
      b.append(avatarFor(name || '?', 'hist-av'), text);
      if (name) {
        b.type = 'button';
        b.onclick = () => { const d = b.closest('dialog'); if (d) d.close(); location.hash = '#/u/' + name; };
      }
      li.append(b);
      ul.append(li);
    };
    row(current, currentNotes, true);
    for (const e of [...former].reverse()) row(e.user, e.at ? ['bis ' + day(e.at)] : [], false);
    return [el('h3', null, 'Verlauf'), ul];
  }

  return { amAdmin, downloadOwnItem, shareOwnOutfit, nameTag, thumbUrls, forgetLinks, historyParts, legitBox, showOwnItem, refreshOwnItem, avatarFor, reportComment: (user, comment) => askReport(user, null, comment), paintOwnAvatars, nameTag, loadAdminNames, getOwnBio: () => ownBio, loadPeople, loadOrders, openPeople, openUserChat, openBrand, leave, start, search, fetchItems, showItems, feed, feedStage, showFeed, loadInbox, leaveThread, openThread };
})();
