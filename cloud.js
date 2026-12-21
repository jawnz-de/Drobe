// Konto und Sync: Anmeldung mit E-Mail + Benutzername + Passwort (Supabase), Abgleich mit dem lokalen Speicher.
// Lokal bleibt alles in IndexedDB, damit die App schnell ist und offline läuft; Änderungen gehen im Hintergrund ins Konto.
const Cloud = (() => {
  const SUPABASE_URL = 'https://elffmxtoxvygziiztjhd.supabase.co';
  const SUPABASE_KEY = 'sb_publishable_3goVqjFm8wKraIugwDH5pw_QZGH23tM'; // öffentlicher Schlüssel, der Schutz liegt in den Zugriffsregeln der Datenbank
  const MAIL_DOMAIN = 'drobe.example.com'; // frühere Pseudo-Adressen, werden bei der Registrierung abgelehnt
  const MAIL_OK = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
  const TERMS_VERSION = '2026-11-13'; // Stand der AGB (index.html); wird bei der Registrierung mit der Zustimmung gespeichert
  const isPseudo = (m) => String(m || '').toLowerCase().endsWith('@' + MAIL_DOMAIN);
  const KINDS = ['items', 'outfits'];
  const imgKey = (kind) => (kind === 'outfits' ? 'thumb' : 'blob');
  const LOCAL_ONLY = ['blob', 'thumb', 'source', 'extras', 'tb', '_fp', '_sfp', '_xfp', '_tfp', '_tbfp'];
  // Kleine Vorschau (max. 500 px, WebP 0,78, Seitenverhältnis bleibt, nie hochskaliert; WebP behält die Transparenz der Freisteller) für Raster, Feed und Suche,
  // damit nicht jedes Mal das große Bild geladen wird. Liegt als „…-t“ neben dem Vollbild; fehlt sie (alte Teile), zeigt die App das Vollbild.
  const thumbPath = (kind, id) => `${user.id}/${kind}-${id}-t`;
  async function makeThumb(blob) {
    const url = URL.createObjectURL(blob);
    try {
      const img = await loadImage(url);
      const k = Math.min(1, 500 / Math.max(img.naturalWidth, img.naturalHeight));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      return await encodeSmall(c, 0.78);
    } finally { URL.revokeObjectURL(url); }
  }
  async function pushThumb(kind, id, blob) {
    const t = await makeThumb(blob);
    if (!t) return false;
    const { error } = await sb.storage.from('images').upload(thumbPath(kind, id), t, { upsert: true, contentType: t.type || 'image/png' });
    return !error;
  }
  const srcPath = (kind, id) => `${user.id}/${kind}-${id}-src`; // Ausgangsfoto zum Zurückholen von Hintergrund
  const extraPath = (kind, id, n) => `${user.id}/${kind}-${id}-p${n}`; // weitere Fotos, ab 1 gezählt

  let sb = null;
  let user = null; // { id, name }
  let lastSync = null;

  /* ---------- Offene Änderungen (überstehen Neustart und Offline) ---------- */
  const pendKey = () => 'jawnz-pending-' + user.id;
  const readPending = () => { try { return JSON.parse(localStorage.getItem(pendKey()) || '{}'); } catch (e) { return {}; } };
  const writePending = (p) => { try { localStorage.setItem(pendKey(), JSON.stringify(p)); } catch (e) { /* Speicher voll oder gesperrt: dann gleicht der nächste Start alles ab */ } };

  let timer = null;
  function queue(kind, id, op) {
    if (!user) return;
    const p = readPending();
    p[kind + '/' + id] = { op, t: Date.now() + Math.random() };
    writePending(p);
    clearTimeout(timer);
    timer = setTimeout(flush, 400);
  }

  const dbGet = (kind, id) => tx(kind, 'readonly', (o) => o.get(id));

  async function pushPut(kind, id) {
    const rec = await dbGet(kind, id);
    if (!rec) return; // inzwischen gelöscht
    const blob = rec[imgKey(kind)];
    const fp = blob ? String(blob.size) : '';
    let thumbDone = null;
    const path = `${user.id}/${kind}-${id}`;
    if (blob && rec._fp !== fp) {
      const { error } = await sb.storage.from('images').upload(path, blob, { upsert: true, contentType: blob.type || 'image/png' });
      if (error) throw error;
      try { if (await pushThumb(kind, id, blob)) thumbDone = fp; } catch (e) { /* Vorschau ist nur Beschleunigung */ }
    }
    const sblob = rec.source;
    const sfp = sblob ? String(sblob.size) : '';
    if (sblob && rec._sfp !== sfp) {
      const { error } = await sb.storage.from('images').upload(srcPath(kind, id), sblob, { upsert: true, contentType: sblob.type || 'image/webp' });
      if (error) throw error;
    }
    if (!sblob && rec._sfp) await sb.storage.from('images').remove([srcPath(kind, id)]); // Ausgangsfoto wurde entfernt
    // Weitere Fotos: nur geänderte hochladen. Fehlt `extras` ganz (nie geladen), bleibt der Stand im Konto, wie er ist.
    const extras = Array.isArray(rec.extras) ? rec.extras : null;
    const xfp = extras ? extras.map((b) => String(b.size)) : [];
    const had = rec._xfp || [];
    for (let i = 0; i < xfp.length; i++) {
      if (had[i] === xfp[i]) continue;
      const { error } = await sb.storage.from('images').upload(extraPath(kind, id, i + 1), extras[i], { upsert: true, contentType: extras[i].type || 'image/png' });
      if (error) throw error;
    }
    const data = {};
    for (const k of Object.keys(rec)) if (!LOCAL_ONLY.includes(k)) data[k] = rec[k];
    data.fp = fp;
    if (sfp) data.sfp = sfp;
    if (extras) data.photos = xfp;
    data.updated = rec.updated || rec.created || Date.now();
    const { error } = await sb.rpc('sync_push', { p_kind: kind, p_id: id, p_data: data });
    if (error) throw error;
    const xChanged = !!extras && had.join() !== xfp.join();
    if (extras && had.length > xfp.length) { // entfernte Fotos erst löschen, wenn der neue Stand gespeichert ist
      await sb.storage.from('images').remove(had.slice(xfp.length).map((_, i) => extraPath(kind, id, xfp.length + i + 1)));
    }
    if ((blob && rec._fp !== fp) || (sblob && rec._sfp !== sfp) || (!sblob && rec._sfp) || xChanged) {
      // Merken, was schon oben liegt, ohne eine neuere Bearbeitung zu überschreiben
      await tx(kind, 'readwrite', (o) => {
        const r = o.get(id);
        r.onsuccess = () => {
          const cur = r.result;
          if (!cur) return;
          if (cur[imgKey(kind)] && String(cur[imgKey(kind)].size) === fp) { cur._fp = fp; if (thumbDone === fp) cur._tfp = fp; }
          if (cur.source && String(cur.source.size) === sfp) cur._sfp = sfp;
          if (!cur.source) delete cur._sfp;
          if (extras && Array.isArray(cur.extras) && cur.extras.map((b) => String(b.size)).join() === xfp.join()) cur._xfp = xfp;
          o.put(cur);
        };
      });
    }
  }

  async function pushDelete(kind, id) {
    // Der Eintrag bleibt als „gelöscht“ stehen, damit andere Geräte das Löschen mitbekommen
    const { error } = await sb.rpc('sync_push', { p_kind: kind, p_id: id, p_data: { deleted: true, updated: Date.now() } });
    if (error) throw error;
    const more = kind === 'items' ? Array.from({ length: MAX_EXTRAS }, (_, i) => extraPath(kind, id, i + 1)) : [];
    await sb.storage.from('images').remove([`${user.id}/${kind}-${id}`, srcPath(kind, id), thumbPath(kind, id), ...more]);
  }

  let running = false, again = false;
  async function flush() {
    if (!sb || !user) return;
    if (running) { again = true; return; }
    running = true;
    try {
      do {
        again = false;
        const p = readPending();
        for (const key of Object.keys(p)) {
          const [kind, id] = key.split('/');
          if (p[key].op === 'del') await pushDelete(kind, id); else await pushPut(kind, id);
          const cur = readPending();
          if (cur[key] && cur[key].t === p[key].t) { delete cur[key]; writePending(cur); }
        }
      } while (again);
    } finally { running = false; }
  }

  /* ---------- Holen ---------- */
  let dlRetries = 0;
  // Stand beim letzten vollständigen Holen (Konto + Prüfsumme). Nur im Arbeitsspeicher: jeder App-Start holt einmal alles.
  let seenState = '';
  async function pull() {
    // Erst nur fragen, ob sich im Konto etwas geändert hat: den ganzen Schrank jede Minute zu laden kostet viele Daten.
    // Geht die Frage nicht (z. B. Migration 0108 fehlt noch), wird wie bisher alles geholt.
    let state = '';
    try { const r = await sb.rpc('sync_state'); if (!r.error && typeof r.data === 'string') state = user.id + r.data; } catch (e) { /* dann alles holen */ }
    if (state && state === seenState) return;
    const { data: rows, error } = await sb.rpc('sync_pull');
    if (error) throw error;
    const pend = readPending();
    const local = {};
    for (const k of KINDS) local[k] = new Map((await dbAll(k)).map((r) => [r.id, r]));
    const seen = new Set();
    let changed = false, failedDl = 0;
    for (const row of rows) {
      if (!KINDS.includes(row.kind)) continue;
      const key = row.kind + '/' + row.id;
      seen.add(key);
      if (pend[key]) continue; // eigene, noch nicht hochgeladene Änderung hat Vorrang
      const d = row.data || {};
      const l = local[row.kind].get(row.id);
      if (d.deleted) {
        if (l && (l.updated || 0) <= d.updated) { await rawDel(row.kind, row.id); changed = true; }
        continue;
      }
      // Weitere Fotos, die dieses Gerät noch nie geladen hat (z. B. mit einer älteren App abgeglichen)
      const noExtras = l && Array.isArray(d.photos) && d.photos.length && !l.extras && (l.updated || 0) === d.updated;
      if (!l || (l.updated || 0) < d.updated || noExtras) {
        // Nur Text, Preis oder Ähnliches geändert: das Foto auf diesem Gerät bleibt, nichts wird neu geladen
        const same = async (b, have, want) => { const copy = want && have === want ? await inMemory(b) : null; return copy && String(copy.size) === want ? copy : null; };
        let blob = l ? await same(l[imgKey(row.kind)], l._fp, d.fp) : null;
        for (let t = 0; t < 3 && !blob; t++) { // kurzer Netzfehler: noch zweimal versuchen
          if (t) await new Promise((r) => setTimeout(r, 700 * t));
          const res = await sb.storage.from('images').download(`${user.id}/${row.kind}-${row.id}`);
          blob = res.error || !res.data || !res.data.size ? null : res.data; // leere Antwort zählt als Fehler
        }
        if (!blob) { failedDl++; continue; }
        const rec = { ...d, [imgKey(row.kind)]: blob, _fp: d.fp };
        delete rec.fp;
        if (d.sfp) {
          const sblob = (l && await same(l.source, l._sfp, d.sfp)) || (await sb.storage.from('images').download(srcPath(row.kind, row.id))).data;
          if (sblob) { rec.source = sblob; rec._sfp = d.sfp; }
        }
        delete rec.sfp;
        if (Array.isArray(d.photos)) {
          const extras = [];
          for (let i = 0; i < Math.min(d.photos.length, MAX_EXTRAS); i++) {
            const have = l && l.extras && l.extras[i];
            if (have && String(have.size) === d.photos[i]) { extras.push(have); continue; }
            const { data: x } = await sb.storage.from('images').download(extraPath(row.kind, row.id, i + 1));
            if (x && x.size) extras.push(x); else break;
          }
          if (extras.length < Math.min(d.photos.length, MAX_EXTRAS)) { failedDl++; continue; } // später noch einmal, sonst gingen Fotos verloren
          rec.extras = extras; rec._xfp = d.photos;
        }
        delete rec.photos;
        await rawPut(row.kind, rec);
        changed = true;
      } else if ((l.updated || 0) > d.updated) {
        queue(row.kind, row.id, 'put');
      }
    }
    for (const k of KINDS) {
      for (const id of local[k].keys()) if (!seen.has(k + '/' + id) && !pend[k + '/' + id]) queue(k, id, 'put');
    }
    if (changed) await reloadAll();
    if (failedDl && dlRetries++ < 3) setTimeout(sync, 8000); // nicht geladene Bilder bald noch einmal holen (höchstens 3-mal)
    else if (!failedDl) dlRetries = 0;
    seenState = failedDl ? '' : state; // fehlt noch ein Bild, beim nächsten Mal wieder alles holen
  }

  // Gekaufte Teile abholen: der Verkäufer hat „verkauft“ gesetzt, das Teil landet privat in meinem Kleiderschrank (mit Verlauf der Vorbesitzer)
  async function receiveTransfers() {
    if (!sb || !user) return;
    let list;
    try { const { data, error } = await sb.rpc('my_transfers'); if (error) return; list = Array.isArray(data) ? data : []; } catch (e) { return; } // Migration 0043 fehlt noch
    let added = 0;
    for (const t of list) {
      try {
        if (!(await dbGet('items', t.id))) {
          const res = await sb.storage.from('images').download(t.path);
          if (res.error || !res.data) continue; // später nochmal
          const rec = { ...(t.data || {}), id: t.id, blob: res.data, vis: 'public', created: Date.now(), bought: Date.now() };
          delete rec.price; delete rec.note; delete rec.photos; delete rec.extras;
          const extras = [];
          for (let n = 1; n <= MAX_EXTRAS; n++) { // weitere Fotos mitnehmen, solange es welche gibt
            const { data: x } = await sb.storage.from('images').download(`${t.path}-p${n}`);
            if (!x || !x.size) break;
            extras.push(x);
          }
          if (extras.length) rec.extras = extras;
          await dbPut('items', rec);
          added++;
        }
        const { error } = await sb.rpc('finish_transfer', { p_id: t.id });
        if (error) throw error;
      } catch (e) { console.error(e); }
    }
    if (added) { await reloadAll(); if (typeof toast === 'function') toast(added === 1 ? 'Gekauftes Teil ist jetzt in deinem Kleiderschrank' : added + ' gekaufte Teile sind jetzt in deinem Kleiderschrank'); }
  }

  // Vorschauen für schon vorhandene Teile nachliefern (im Hintergrund, nur bereits hochgeladene)
  let thumbing = false;
  async function backfillThumbs() {
    if (thumbing || !sb || !user) return;
    thumbing = true;
    try {
      for (const kind of KINDS) {
        for (const rec of await dbAll(kind)) {
          const b = rec[imgKey(kind)];
          if (!b || rec._tfp === String(b.size) || rec._fp !== String(b.size)) continue;
          if (!navigator.onLine) return;
          try {
            if (!(await pushThumb(kind, rec.id, b))) continue;
          } catch (e) { continue; }
          await tx(kind, 'readwrite', (o) => {
            const r = o.get(rec.id);
            r.onsuccess = () => { const cur = r.result; if (cur && cur[imgKey(kind)] && String(cur[imgKey(kind)].size) === String(b.size)) { cur._tfp = String(b.size); o.put(cur); } };
          });
        }
      }
    } finally { thumbing = false; }
  }

  // Selbstreparatur: Fehlt auf dem Server eine Bilddatei, die dieses Gerät noch hat, wird sie neu hochgeladen.
  // Der Abgleich hält sonst alles für „schon oben“ (gemerkte Größe), und die Datei bliebe für immer weg.
  let lastRepair = 0, repairing = false;
  async function serverFiles() {
    const names = new Set();
    for (let page = 0; page < 20; page++) { // bis zu 20 000 Dateien
      const { data, error } = await sb.storage.from('images').list(user.id, { limit: 1000, offset: page * 1000 });
      if (error || !Array.isArray(data)) return null; // nicht sicher: lieber nichts tun
      for (const f of data) names.add(f.name);
      if (data.length < 1000) return names;
    }
    return null;
  }
  async function repairMissingFiles(force) {
    if (repairing || !sb || !user || !navigator.onLine) return 0;
    if (!force && Date.now() - lastRepair < 10 * 60 * 1000) return 0;
    repairing = true;
    let fixed = 0;
    try {
      const names = await serverFiles();
      if (!names) return 0;
      lastRepair = Date.now();
      const pend = readPending();
      for (const kind of KINDS) {
        for (const rec of await dbAll(kind)) {
          const key = kind + '/' + rec.id;
          const blob = rec[imgKey(kind)];
          if (!blob || pend[key]) continue;
          const base = `${kind}-${rec.id}`;
          const reset = [];
          if (!names.has(base)) reset.push('_fp', '_tfp'); // Hauptbild fehlt: alles neu (auch die Vorschau)
          else if (rec._tfp && !names.has(base + '-t')) reset.push('_tfp'); // nur die Vorschau fehlt
          if (rec.source && !names.has(base + '-src')) reset.push('_sfp');
          if (Array.isArray(rec.extras) && rec.extras.some((_, i) => !names.has(`${base}-p${i + 1}`))) reset.push('_xfp');
          if (!reset.length) continue;
          let touched = false;
          await tx(kind, 'readwrite', (o) => {
            const r = o.get(rec.id);
            r.onsuccess = () => { const cur = r.result; if (!cur || !cur[imgKey(kind)]) return; for (const f of reset) delete cur[f]; o.put(cur); touched = true; };
          });
          if (touched) { fixed++; queue(kind, rec.id, 'put'); }
        }
      }
    } catch (e) { console.error(e); } finally { repairing = false; }
    return fixed;
  }

  let syncing = false;
  async function sync() {
    if (!sb || !user || !navigator.onLine || syncing) return;
    syncing = true;
    setStatus('Synchronisiere …');
    try {
      await flush();
      await pull();
      await receiveTransfers();
      await flush();
      repairMissingFiles().catch(() => {});
      backfillThumbs().catch(() => {});
      lastSync = new Date();
      setStatus('Zuletzt abgeglichen: ' + lastSync.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }));
    } catch (e) {
      console.error(e);
      setStatus('Abgleich fehlgeschlagen. Beim nächsten Öffnen wird es erneut versucht.');
    } finally { syncing = false; }
  }
  function setStatus(text) { const el = $('syncStatus'); if (el) el.textContent = text; }

  let lastRun = 0;
  function syncSoon() {
    if (Date.now() - lastRun < 20000) return;
    lastRun = Date.now();
    sync();
  }

  /* ---------- 2-Faktor-Anmeldung (Authenticator-App) ---------- */
  // Nach der Passwort-Anmeldung: braucht dieses Konto noch einen Code? Ist er einmal eingegeben, bleibt die Anmeldung
  // auf dem Gerät bestätigt (die Sitzung wird erneuert), bis man sich abmeldet.
  let mfaFactor = '';
  async function mfaNeeded() {
    try {
      const a = await sb.auth.mfa.getAuthenticatorAssuranceLevel();
      if (a.error || !a.data || a.data.nextLevel !== 'aal2' || a.data.currentLevel === 'aal2') return '';
      const f = await sb.auth.mfa.listFactors();
      const t = f.data && f.data.totp && f.data.totp[0];
      return t ? t.id : '';
    } catch (e) { return ''; }
  }
  function showMfaPrompt(factorId) {
    mfaFactor = factorId;
    showAuth(false);
    setMode(false); // nicht die Auswahlseite
    setArrow(false); // hier bleibt „Abbrechen“ unten (meldet wieder ab)
    $('authTitle').textContent = 'Code eingeben';
    $('authSubmit').textContent = 'Bestätigen';
    for (const id of ['authNameRow', 'authPassRow']) $(id).hidden = true;
    $('authName').required = $('authPass').required = false;
    $('authForgot').hidden = $('authSwitch').hidden = true;
    $('authMfaRow').hidden = false;
    $('authMfa').value = ''; $('authMfa').required = true;
    $('authCancel').hidden = false; $('authCancel').textContent = 'Abbrechen';
    $('authCancel').onclick = async () => { try { await sb.auth.signOut(); } catch (e) { /* egal */ } location.reload(); };
    setTimeout(() => $('authMfa').focus(), 50);
  }
  function mfaError(ex) {
    return /invalid|expired|incorrect/i.test(String((ex && ex.message) || ex)) ? 'Der Code stimmt nicht oder ist abgelaufen.' : authError(ex);
  }
  const mfaCodeOk = (v) => /^\d{6}$/.test(v.replace(/\s/g, ''));

  // Einstellungen → Sicherheit
  let mfaEnrollId = '', mfaActiveId = '';
  async function mfaRefresh() {
    const st = $('mfaState');
    st.className = 'pw-msg';
    $('mfaSetup').hidden = true; $('mfaStart').hidden = $('mfaOff').hidden = true;
    $('mfaCode').value = ''; $('mfaOffCode').value = '';
    if (!sb || !navigator.onLine) { st.textContent = 'Dafür brauchst du eine Internetverbindung.'; return; }
    st.textContent = '…';
    try {
      const f = await sb.auth.mfa.listFactors();
      if (f.error) throw f.error;
      const on = f.data.totp && f.data.totp[0];
      mfaActiveId = on ? on.id : '';
      $('mfaStart').hidden = !!on; $('mfaOff').hidden = !on;
      st.textContent = on ? 'Die 2-Faktor-Anmeldung ist eingeschaltet.' : 'Die 2-Faktor-Anmeldung ist ausgeschaltet.';
    } catch (ex) { st.className = 'pw-msg err'; st.textContent = authError(ex); }
  }
  function bindMfaUi() {
    document.querySelector('[data-open=security]').addEventListener('click', mfaRefresh);
    const fail = (ex) => { $('mfaState').className = 'pw-msg err'; $('mfaState').textContent = mfaError(ex); };
    $('mfaHelpBtn').onclick = () => $('mfaHelpDialog').showModal();
    $('mfaHelpClose').onclick = () => $('mfaHelpDialog').close();
    $('mfaStart').onclick = async () => {
      $('mfaStart').disabled = true;
      try {
        // Halb eingerichtete Versuche vom letzten Mal aufräumen
        const f = await sb.auth.mfa.listFactors();
        for (const x of (f.data && f.data.all) || []) if (x.status !== 'verified') await sb.auth.mfa.unenroll({ factorId: x.id });
        const { data, error } = await sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'JAWNZ ' + Date.now() });
        if (error) throw error;
        mfaEnrollId = data.id;
        $('mfaQr').src = data.totp.qr_code;
        $('mfaSecret').textContent = data.totp.secret;
        $('mfaStart').hidden = true; $('mfaSetup').hidden = false;
        $('mfaState').className = 'pw-msg'; $('mfaState').textContent = '';
      } catch (ex) { fail(ex); } finally { $('mfaStart').disabled = false; }
    };
    $('mfaConfirm').onclick = async () => {
      const code = $('mfaCode').value.replace(/\s/g, '');
      if (!mfaCodeOk(code)) { $('mfaState').className = 'pw-msg err'; $('mfaState').textContent = 'Gib den 6-stelligen Code aus der App ein.'; return; }
      $('mfaConfirm').disabled = true;
      try {
        const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: mfaEnrollId, code });
        if (error) throw error;
        await mfaRefresh();
        toast('2-Faktor-Anmeldung eingeschaltet');
      } catch (ex) { fail(ex); } finally { $('mfaConfirm').disabled = false; }
    };
    $('mfaDisable').onclick = async () => {
      const code = $('mfaOffCode').value.replace(/\s/g, '');
      if (!mfaCodeOk(code)) { $('mfaState').className = 'pw-msg err'; $('mfaState').textContent = 'Gib den 6-stelligen Code aus der App ein.'; return; }
      $('mfaDisable').disabled = true;
      try {
        const v = await sb.auth.mfa.challengeAndVerify({ factorId: mfaActiveId, code });
        if (v.error) throw v.error;
        const { error } = await sb.auth.mfa.unenroll({ factorId: mfaActiveId });
        if (error) throw error;
        await mfaRefresh();
        toast('2-Faktor-Anmeldung ausgeschaltet');
      } catch (ex) { fail(ex); } finally { $('mfaDisable').disabled = false; }
    };
  }

  // Gespeicherte Adresse des Kontos (oder null)
  async function address() {
    if (!sb) return null;
    try {
      const a = ((await sb.auth.getSession()).data.session?.user?.user_metadata || {}).adresse;
      return a && typeof a === 'object' ? a : null;
    } catch (e) { return null; }
  }
  async function fillAddress() {
    const a = (await address()) || {};
    $('adVorname').value = a.vorname || ''; $('adName').value = a.name || ''; $('adStrasse').value = a.strasse || '';
    $('adPlz').value = a.plz || ''; $('adOrt').value = a.ort || '';
    $('adMsg').textContent = '';
  }

  /* ---------- Anmeldung ---------- */
  const cleanName = (s) => s.trim().toLowerCase();
  const NAME_OK = /^[a-z0-9._-]{3,20}$/;

  function authError(e) {
    const m = String((e && e.message) || e);
    if (/invalid login/i.test(m)) return 'E-Mail-Adresse, Benutzername oder Passwort stimmt nicht.';
    if (/Benutzername vergeben|Database error saving/i.test(m)) return 'Dieser Benutzername ist schon vergeben.';
    if (/already registered|already been registered/i.test(m)) return 'Diese E-Mail-Adresse ist schon registriert.';
    if (/not confirmed/i.test(m)) return 'Bitte bestätige zuerst deine E-Mail-Adresse. Wir haben dir dazu eine Mail geschickt.';
    if (/invalid.*email|email.*invalid/i.test(m)) return 'Diese E-Mail-Adresse sieht nicht richtig aus.';
    if (/Ungültiger Benutzername/i.test(m)) return 'Benutzername: 3 bis 20 Zeichen, nur Buchstaben, Zahlen, Punkt, Strich und Unterstrich.';
    if (/database error saving new user/i.test(m)) return 'Die Registrierung wurde abgelehnt. Lade die Seite neu und prüfe deinen Early-Access-Code.';
    if (/password/i.test(m)) return 'Das Passwort ist zu schwach. Nimm mindestens 8 Zeichen.';
    if (/session missing|not authenticated|jwt/i.test(m)) return 'Du bist nicht angemeldet. Melde dich an und versuche es noch einmal.';
    if (/rate limit|too many/i.test(m)) return 'Zu viele Versuche. Bitte warte kurz.';
    if (/fetch|network/i.test(m)) return 'Keine Verbindung. Prüfe dein Internet.';
    return 'Das hat nicht geklappt: ' + m;
  }

  // Anmeldefenster: aus der Gast-Ansicht heraus lässt es sich wieder schließen
  let authScroll = 0;
  let directWait = false; // von der Startseite gleich zur Waitlist: „Zurück“ führt wieder dorthin
  function showAuth(reg, wait) {
    directWait = !!wait;
    if (!$('welcome').hidden) { fromWelcome = true; closeWelcome(); }
    document.body.classList.add('locked');
    $('auth').hidden = false;
    authScroll = window.scrollY; window.scrollTo(0, 0); // sonst steht die Anmeldung halb verschoben da

    $('authCancel').hidden = !document.body.classList.contains('guest');
    $('authCancel').textContent = fromWelcome ? 'Zurück' : 'Abbrechen';
    // Solange Early Access gilt, kommt zuerst die Auswahl; mit Einladungs-Link geht es gleich zum Code
    if (gateOn && !wait && !(reg && (linkCode || earlyCode))) return showMenu();
    codeStep = wait ? false : !!linkCode; // „Waitlist“ von der Startseite: gleich die Eintragung
    setMode(!!reg);
  }
  // Auswahlseite: Waitlist, Early Access, Anmelden
  function showMenu() {
    setMode(false);
    $('authForm').classList.add('choose');
    $('authMenu').hidden = false;
    setArrow(fromWelcome || document.body.classList.contains('guest'));
  }
  // Grauer Pfeil oben links; wo er steht, braucht es unten kein „Abbrechen“
  function setArrow(on) {
    $('authBack').hidden = !on;
    $('authForm').classList.toggle('arrow', on);
  }
  function closeAuth() {
    if (fromWelcome) return showWelcome();
    $('auth').hidden = true; document.body.classList.remove('locked'); window.scrollTo(0, authScroll);
  }
  // Startseite für Abgemeldete (nur am Handy): kommt beim Öffnen und bei „Hinzufügen“, „Nachrichten“ und „Profil“
  let fromWelcome = false, welcomeFilled = false;
  const onPhone = () => matchMedia('(max-width: 700px)').matches;
  // Startseite: solange Early Access gilt, steht unten „Waitlist“, sonst „Ich habe schon ein Konto“
  const wlLabel = () => { $('wlLogin').textContent = gateOn ? 'Waitlist' : 'Ich habe schon ein Konto'; };
  function showWelcome() {
    fromWelcome = false;
    wlLabel();
    $('auth').hidden = true;
    document.body.classList.add('locked', 'welcoming');
    $('welcome').hidden = false;
    window.scrollTo(0, 0);
    fillWelcome();
  }
  function closeWelcome() {
    $('welcome').hidden = true;
    document.body.classList.remove('locked', 'welcoming');
  }
  // Die Kacheln zeigen acht fest ausgewählte Fotos aus der App selbst (kein Abruf aus dem Speicher); ein Bild kommt erst in die Kachel, wenn es geladen ist
  function fillWelcome() {
    if (welcomeFilled) return;
    welcomeFilled = true;
    document.querySelectorAll('.wl-row i').forEach((tile, n) => {
      const img = new Image();
      img.alt = '';
      img.onload = () => tile.replaceChildren(img);
      img.onerror = () => { welcomeFilled = false; }; // beim nächsten Öffnen noch einmal
      img.src = `icons/start/${n + 1}.webp`;
    });
  }
  // Ohne Konto: Gäste nutzen Feed und Suche und sehen öffentliche Profile, Anmelden liegt oben rechts
  function enterGuest() {
    document.body.classList.remove('locked');
    document.body.classList.add('guest');
    $('auth').hidden = true;
    $('guestActions').hidden = false;
    Profile.start();
    showView('feed'); // Gäste landen im Feed; Suche geht auch, Nachrichten und Profil verlangen die Anmeldung
    if (urlCode && !linkBad) showAuth(true); // Link mit Code: gleich zur Registrierung
    else if (onPhone() && !location.hash.startsWith('#/') && !linkBad) showWelcome(); // geteilte Links führen direkt zum Inhalt
    if (linkBad) { toast('Der Link ist abgelaufen oder schon benutzt. Registriere dich erneut oder melde dich an.'); showAuth(false); }
  }

  const APP_URL = 'https://jawnz.de/';
  // Nach der Registrierung: Hinweis, dass die Mail unterwegs ist
  function showSent(name, mail, unknownCode) {
    const f = $('authForm');
    $('authBack').hidden = true;
    f.replaceChildren();
    const h = document.createElement('h1'); h.textContent = 'JAWNZ';
    const h2 = document.createElement('h2'); h2.textContent = 'Fast geschafft';
    const p = document.createElement('p'); p.textContent = `Hallo ${name}, wir haben dir eine Mail an ${mail} geschickt. Tippe darin auf „E-Mail bestätigen“, dann bist du drin. Schau auch im Spam-Ordner nach.`;
    const b = document.createElement('button'); b.type = 'button'; b.className = 'btn primary full'; b.textContent = 'Zur Anmeldung';
    b.onclick = () => location.reload();
    if (unknownCode) p.textContent += ' Code unbekannt. Du wirst ohne Code angemeldet.';
    // Mail nicht angekommen? Erneut anfordern, aber erst nach einer Minute
    const WAIT = 60;
    const again = document.createElement('button'); again.type = 'button'; again.className = 'btn full'; again.textContent = 'Mail erneut senden'; again.disabled = true;
    const note = document.createElement('p'); note.className = 'muted small'; note.setAttribute('role', 'status');
    let left = WAIT;
    const tick = setInterval(() => {
      if (!again.isConnected) return clearInterval(tick);
      left -= 1;
      if (left > 0) { note.textContent = `Keine Mail angekommen? In ${left} Sekunden kannst du sie erneut anfordern.`; return; }
      clearInterval(tick); again.disabled = false; note.textContent = 'Keine Mail angekommen? Du kannst sie jetzt erneut anfordern.';
    }, 1000);
    note.textContent = `Keine Mail angekommen? In ${left} Sekunden kannst du sie erneut anfordern.`;
    again.onclick = async () => {
      if (!sb || !navigator.onLine) { note.textContent = 'Dafür brauchst du eine Internetverbindung.'; return; }
      again.disabled = true;
      try {
        const { error } = await sb.auth.resend({ type: 'signup', email: mail, options: { emailRedirectTo: APP_URL } });
        if (error) throw error;
        note.textContent = 'Wir haben dir die Mail noch einmal geschickt. Schau auch im Spam-Ordner nach.';
      } catch (ex) {
        note.textContent = /rate|seconds|too many/i.test(String((ex && ex.message) || ex)) ? 'Bitte warte einen Moment, bevor du es noch einmal versuchst.' : 'Das hat nicht geklappt. Versuche es gleich noch einmal.';
      }
      left = WAIT;
      const t2 = setInterval(() => {
        if (!again.isConnected) return clearInterval(t2);
        left -= 1;
        if (left <= 0) { clearInterval(t2); again.disabled = false; }
      }, 1000);
    };
    f.append(h, h2, p, note, again, b);
  }

  // Early Access: vor der Registrierung steht der Zugangscode. Er liegt nur in der Datenbank (0096), nicht in der App.
  let earlyCode = ''; // erst gefüllt, wenn die Datenbank ihn angenommen hat
  let registering = false;
  let codeStep = false; // Early Access: false = Warteliste, true = Feld für den Zugangscode
  let gateOn = true; // Code Pflicht; false, sobald die Datenbank sagt, dass Early Access aus ist (0111)
  // Aus einem Link wie jawnz.de/?code=ABC123: füllt das Codefeld vor und übersteht ein Neuladen
  const urlCode = (new URLSearchParams(location.search).get('code') || '').trim().slice(0, 40);
  let linkCode = urlCode;
  try { if (urlCode) sessionStorage.setItem('jawnz-code', urlCode); else linkCode = sessionStorage.getItem('jawnz-code') || ''; } catch (e) { /* egal */ }
  codeStep = !!linkCode;
  function setMode(reg) {
    registering = reg;
    $('authForm').classList.remove('choose');
    $('authMenu').hidden = true;
    setArrow(gateOn); // auch beim Anmelden: Pfeil statt „Zurück“-Knopf
    if (gateOn) $('authCancel').textContent = 'Zurück';
    $('authTitle').textContent = reg ? 'Konto erstellen' : 'Anmelden';
    $('authSubmit').textContent = reg ? 'Konto erstellen' : 'Anmelden';
    $('authSwitch').textContent = reg ? 'Ich habe schon ein Konto' : 'Neues Konto erstellen';
    $('authSwitch').hidden = gateOn; // solange Early Access gilt, führt die Auswahlseite dorthin
    $('authNote').hidden = !reg;
    $('authMailRow').hidden = !reg;
    $('authMail').required = reg;
    $('authForgot').hidden = reg;
    $('authNameLabel').textContent = reg ? 'Benutzername' : 'E-Mail-Adresse oder Benutzername';
    $('authName').maxLength = reg ? 20 : 120;
    $('authConsentRow').hidden = !reg;
    $('authPass').autocomplete = reg ? 'new-password' : 'current-password';
    $('authError').textContent = '';
    // Ohne Code nur das Codefeld zeigen; versteckte Pflichtfelder würden das Absenden blockieren
    const gate = reg && gateOn && !earlyCode;
    $('authRefRow').hidden = !(reg && !gateOn);
    if (reg && !gateOn && !$('authRef').value) $('authRef').value = linkCode;
    $('authEarly').hidden = !gate;
    // Early Access: zuerst die Warteliste, der Zugangscode liegt hinter einem eigenen Knopf (mit ?code= gleich dort)
    const wait = gate && !codeStep;
    $('authForm').classList.toggle('gate', gate);
    $('waitRow').hidden = $('waitHint').hidden = !wait;
    $('codeRow').hidden = wait;
    $('waitMsg').hidden = true;
    $('authNameRow').hidden = $('authPassRow').hidden = gate;
    $('authName').required = $('authPass').required = !gate;
    $('authCode').required = gate && !wait;
    if (gate) {
      $('authTitle').textContent = wait ? 'Waitlist' : 'Early Access';
      $('authSubmit').textContent = wait ? 'Eintragen' : 'Weiter';
      $('authNote').hidden = $('authMailRow').hidden = $('authConsentRow').hidden = true;
      $('authMail').required = false;
      $('authCode').value = linkCode;
    }
  }

  function bindAuthUi() {
    $('authSwitch').onclick = () => setMode(!registering);
    $('menuWait').onclick = () => { codeStep = false; setMode(true); };
    $('menuEarly').onclick = () => { codeStep = true; setMode(true); };
    $('menuLogin').onclick = () => setMode(false);
    $('authBack').onclick = () => ($('authForm').classList.contains('choose') || directWait ? closeAuth() : showMenu());
    const joinWaitlist = async () => {
      const mail = $('waitMail').value.trim().toLowerCase(), err = $('authError'), msg = $('waitMsg');
      err.textContent = '';
      msg.hidden = true;
      if (!MAIL_OK.test(mail) || isPseudo(mail)) { err.textContent = 'Bitte gib eine echte E-Mail-Adresse ein.'; return; }
      $('authSubmit').disabled = true;
      try {
        const r = sb && await sb.rpc('warteliste_eintragen', { p_email: mail });
        if (!r || r.error || r.data !== true) throw (r && r.error) || new Error('Waitlist');
        msg.textContent = 'Du stehst auf der Waitlist. Wir schreiben dir, sobald JAWNZ für alle offen ist.';
        msg.hidden = false;
        $('waitMail').value = '';
      } catch (ex) {
        console.error(ex);
        err.textContent = 'Das hat nicht geklappt. Versuch es später noch einmal.';
      } finally { $('authSubmit').disabled = false; }
    };
    let resetMail = '';
    $('authForgot').onclick = async () => {
      const err = $('authError');
      const mail = $('authName').value.trim().toLowerCase();
      if (!MAIL_OK.test(mail)) { err.textContent = 'Trag oben deine E-Mail-Adresse ein, dann schicken wir dir einen Code.'; return; }
      if (!sb) { err.textContent = 'Gerade nicht erreichbar. Prüfe dein Internet.'; return; }
      try {
        const { error } = await sb.auth.resetPasswordForEmail(mail);
        if (error) throw error;
        err.textContent = '';
        resetMail = mail;
        $('resetInfo').textContent = `Falls es ein Konto für ${mail} gibt, haben wir dir einen Code geschickt. Trag ihn hier ein.`;
        $('resetErr').textContent = '';
        $('resetDialog').showModal();
      } catch (ex) { err.textContent = authError(ex); }
    };
    $('resetCancel').onclick = () => $('resetDialog').close();
    $('resetSave').onclick = async () => {
      const err = $('resetErr');
      const code = $('resetCode').value.replace(/\s/g, '');
      const a = $('resetNew').value, b = $('resetNew2').value;
      err.textContent = '';
      if (!/^\d{6,8}$/.test(code)) { err.textContent = 'Trag den Code aus der Mail ein.'; return; }
      if (a.length < 8) { err.textContent = 'Das Passwort braucht mindestens 8 Zeichen.'; return; }
      if (a !== b) { err.textContent = 'Die beiden Passwörter sind nicht gleich.'; return; }
      $('resetSave').disabled = true;
      try {
        const v = await sb.auth.verifyOtp({ email: resetMail, token: code, type: 'recovery' });
        if (v.error) throw v.error;
        const { error } = await sb.auth.updateUser({ password: a });
        if (error) throw error;
        $('resetCode').value = ''; $('resetNew').value = ''; $('resetNew2').value = '';
        $('resetDialog').close();
        location.reload(); // mit der neuen Anmeldung starten
      } catch (ex) {
        err.textContent = /expired|invalid/i.test(String(ex && ex.message)) ? 'Der Code stimmt nicht oder ist abgelaufen. Fordere einen neuen an.' : authError(ex);
      } finally { $('resetSave').disabled = false; }
    };
    $('authCancel').onclick = () => (gateOn && !directWait && !$('authForm').classList.contains('choose') ? showMenu() : closeAuth());
    for (const [code, name] of Object.entries(LANGS)) $('wlLang').append(new Option(name, code));
    $('wlLang').value = LANG;
    $('wlLangName').textContent = LANGS[LANG];
    $('wlLang').onchange = () => { if ($('wlLang').value !== LANG) setLang($('wlLang').value); };
    $('wlSkip').onclick = () => {
      closeWelcome();
      if (location.hash.startsWith('#/')) location.hash = '';
      showView('feed');
    };
    $('wlLogin').onclick = () => (gateOn ? showAuth(true, true) : showAuth(false));
    $('wlRegister').onclick = () => showAuth(true);
    $('guestLogin').onclick = () => showAuth(false);
    $('guestRegister').onclick = () => showAuth(true);
    $('authForm').onsubmit = async (e) => {
      e.preventDefault();
      const typed = $('authName').value.trim();
      const pass = $('authPass').value;
      const err = $('authError');
      err.textContent = '';
      if (!sb) { err.textContent = 'Anmeldung gerade nicht erreichbar. Prüfe dein Internet.'; return; }
      if (mfaFactor) {
        const code = $('authMfa').value.replace(/\s/g, '');
        if (!mfaCodeOk(code)) { err.textContent = 'Gib den 6-stelligen Code aus der App ein.'; return; }
        $('authSubmit').disabled = true;
        try {
          const { error } = await sb.auth.mfa.challengeAndVerify({ factorId: mfaFactor, code });
          if (error) throw error;
          mfaFactor = '';
          await enter((await sb.auth.getSession()).data.session.user);
        } catch (ex) { err.textContent = mfaError(ex); } finally { $('authSubmit').disabled = false; }
        return;
      }
      if (registering && gateOn && !earlyCode && !codeStep) return joinWaitlist();
      if (registering && gateOn && !earlyCode) {
        const code = $('authCode').value.trim();
        if (!code) return;
        $('authSubmit').disabled = true;
        try {
          const r = await sb.rpc('early_code_ok', { p_code: code });
          if (r.error) throw r.error;
          if (r.data !== true) { err.textContent = 'Der Early-Access-Code stimmt nicht.'; return; }
          earlyCode = code;
          setMode(true);
        } catch (ex) {
          err.textContent = authError(ex);
        } finally { $('authSubmit').disabled = false; }
        return;
      }
      if (registering) {
        const name = cleanName(typed);
        const mail = $('authMail').value.trim().toLowerCase();
        if (!MAIL_OK.test(mail) || isPseudo(mail)) { err.textContent = 'Bitte gib eine echte E-Mail-Adresse ein.'; return; }
        if (!NAME_OK.test(name)) { err.textContent = 'Benutzername: 3 bis 20 Zeichen, nur Buchstaben, Zahlen, Punkt, Strich und Unterstrich.'; return; }
        if (pass.length < 8) { err.textContent = 'Das Passwort braucht mindestens 8 Zeichen.'; return; }
        if (!$('authConsent').checked) { err.textContent = 'Bitte akzeptiere die AGB, bestätige, dass du mindestens 18 Jahre alt bist, und die Datenschutzerklärung.'; return; }
        $('authSubmit').disabled = true;
        try {
          const free = await sb.rpc('username_free', { p_name: name });
          if (free.error) throw free.error;
          if (free.data === false) { err.textContent = 'Dieser Benutzername ist schon vergeben.'; return; }
          // Ohne Pflicht: ein unbekannter Code hält die Anmeldung nicht auf, er wird nur nicht gezählt
          const ref = gateOn ? earlyCode : $('authRef').value.trim();
          let unknown = false;
          if (!gateOn && ref) { const r = await sb.rpc('early_code_ok', { p_code: ref }); unknown = !r.error && r.data !== true; }
          const { data, error } = await sb.auth.signUp({ email: mail, password: pass, options: { data: { username: name, terms_accepted: true, terms_version: TERMS_VERSION, early_code: ref }, emailRedirectTo: APP_URL } });
          if (error) throw error;
          $('authPass').value = '';
          if (unknown && data.session) toast('Code unbekannt. Du bist ohne Code angemeldet.');
          if (data.session) return enter(data.session.user); // falls die Bestätigung in Supabase ausgeschaltet ist
          showSent(name, mail, unknown);
        } catch (ex) {
          err.textContent = authError(ex);
        } finally { const s = $('authSubmit'); if (s) s.disabled = false; } // nach „Fast geschafft“ gibt es den Knopf nicht mehr
        return;
      }
      // Anmelden: mit E-Mail-Adresse oder Benutzername
      let email = typed.toLowerCase();
      const byName = !email.includes('@');
      if (byName ? !NAME_OK.test(email) : !MAIL_OK.test(email)) { err.textContent = 'Gib deine E-Mail-Adresse oder deinen Benutzernamen ein.'; return; }
      $('authSubmit').disabled = true;
      try {
        if (byName) {
          const r = await sb.rpc('login_email', { p_name: email, p_pass: pass });
          if (r.error || !r.data) throw new Error(r.error ? r.error.message : 'invalid login');
          email = r.data;
        }
        const { data, error } = await sb.auth.signInWithPassword({ email, password: pass });
        if (error) throw error;
        if (!data.session) throw new Error('Anmeldung nicht abgeschlossen. Bitte versuche es erneut.');
        $('authPass').value = '';
        const need = await mfaNeeded();
        if (need) return showMfaPrompt(need);
        await enter(data.session.user);
      } catch (ex) {
        err.textContent = authError(ex);
      } finally { $('authSubmit').disabled = false; }
    };
    // Konto → Adresse: liegt bei der Anmeldung (user_metadata), damit sie auf jedem Gerät da ist und die Kasse sie vorausfüllt
    document.querySelector('[data-open=account]').addEventListener('click', fillAddress);
    $('adSave').onclick = async () => {
      const msg = $('adMsg');
      msg.className = 'pw-msg err';
      const adresse = { vorname: $('adVorname').value.trim(), name: $('adName').value.trim(), strasse: $('adStrasse').value.trim(), plz: $('adPlz').value.trim(), ort: $('adOrt').value.trim() };
      if (adresse.plz && !/^\d{5}$/.test(adresse.plz)) { msg.textContent = 'Die PLZ hat 5 Ziffern.'; return; }
      if (!sb || !navigator.onLine) { msg.textContent = 'Dafür brauchst du eine Internetverbindung.'; return; }
      if (!user || !(await sb.auth.getSession()).data.session) { msg.textContent = 'Du bist nicht angemeldet. Melde dich an und versuche es noch einmal.'; return; }
      $('adSave').disabled = true;
      try {
        const { error } = await sb.auth.updateUser({ data: { adresse } });
        if (error) throw error;
        msg.className = 'pw-msg'; msg.textContent = 'Gespeichert.';
      } catch (ex) { msg.textContent = authError(ex); } finally { $('adSave').disabled = false; }
    };
    $('pwSave').onclick = async () => {
      const msg = $('pwMsg');
      const old = $('pwOld').value, a = $('pwNew').value, b = $('pwNew2').value;
      msg.className = 'pw-msg err';
      if (!old) { msg.textContent = 'Bitte gib dein altes Passwort ein.'; return; }
      if (a.length < 8) { msg.textContent = 'Das Passwort braucht mindestens 8 Zeichen.'; return; }
      if (a !== b) { msg.textContent = 'Die beiden Passwörter sind nicht gleich.'; return; }
      if (!sb || !navigator.onLine) { msg.textContent = 'Dafür brauchst du eine Internetverbindung.'; return; }
      $('pwSave').disabled = true;
      try {
        // Altes Passwort prüfen: erneut mit der eigenen E-Mail-Adresse anmelden
        const email = (await sb.auth.getSession()).data.session?.user?.email;
        if (!email) throw new Error('Bitte melde dich neu an.');
        const chk = await sb.auth.signInWithPassword({ email, password: old });
        if (chk.error) { msg.textContent = 'Das alte Passwort stimmt nicht.'; return; }
        const { error } = await sb.auth.updateUser({ password: a });
        if (error) throw error;
        $('pwOld').value = ''; $('pwNew').value = ''; $('pwNew2').value = '';
        msg.className = 'pw-msg';
        msg.textContent = 'Passwort geändert.';
      } catch (ex) {
        msg.textContent = authError(ex);
      } finally { $('pwSave').disabled = false; }
    };
    $('logoutBtn').onclick = async () => {
      if (typeof Push !== 'undefined') await Push.unregister();
      if (sb) { try { Profile.forgetLinks(); await sb.auth.signOut(); } catch (e) { /* offline: lokal abmelden reicht */ } }
      try { localStorage.removeItem('jawnz-last-user'); } catch (e) { /* egal */ }
      if (typeof SavedStore !== 'undefined') await SavedStore.clear(); // Gemerktes nicht für den nächsten auf dem Gerät lassen
      location.reload();
    };
  }

  // Konto endgültig löschen: erst die eigenen Bilder, dann das Konto samt Datenbank-Einträgen, zuletzt der lokale Speicher
  async function deleteAccount() {
    if (!sb || !user) throw new Error('Nicht angemeldet.');
    if (!navigator.onLine) throw new Error('Dafür brauchst du eine Internetverbindung.');
    const store = sb.storage.from('images');
    for (let guard = 0; guard < 50; guard++) {
      const { data, error } = await store.list(user.id, { limit: 100 });
      if (error) throw error;
      if (!data || !data.length) break;
      const { error: rmErr } = await store.remove(data.map((f) => `${user.id}/${f.name}`));
      if (rmErr) throw rmErr;
    }
    const { error } = await sb.rpc('delete_my_account');
    if (error) throw error;
    const id = user.id;
    try { Profile.forgetLinks(); await sb.auth.signOut(); } catch (e) { /* Konto ist ohnehin weg */ }
    try { if (typeof db !== 'undefined' && db) db.close(); indexedDB.deleteDatabase('kleiderschrank-u-' + id); } catch (e) { /* egal */ }
    try {
      for (const k of ['jawnz-last-user', 'jawnz-pending-' + id, 'jawnz-showcase-' + id]) localStorage.removeItem(k);
    } catch (e) { /* egal */ }
    location.reload();
  }

  // Bestätigungs-Link aus der Registrierung: abgelaufen oder schon benutzt hängt Supabase als Fehler an die Adresse
  const linkBad = /error_code=(otp_expired|access_denied)|error=access_denied/.test(location.hash);
  if (linkBad) { try { history.replaceState(null, '', location.pathname + location.search); } catch (e) { /* egal */ } }
  let confirmedNow = /type=(signup|email_change)/.test(location.hash);
  async function enter(u) {
    let name = (u.user_metadata && u.user_metadata.username) || u.name;
    if (sb && navigator.onLine && u.email) {
      try { const r = await sb.rpc('my_username'); if (r.data) name = r.data; } catch (e) { /* offline: gemerkter Name */ }
    }
    user = { id: u.id, name, email: u.email || '' };
    try { localStorage.setItem('jawnz-last-user', JSON.stringify(user)); } catch (e) { /* egal */ }
    $('auth').hidden = true;
    closeWelcome();
    document.body.classList.remove('locked', 'guest');
    $('guestActions').hidden = true;
    $('accName').textContent = name;
    await startApp(user.id);
    Profile.start();
    sync();
    if (linkBad) toast('Der Link ist abgelaufen oder schon benutzt. Registriere dich erneut oder melde dich an.');
    if (confirmedNow) { confirmedNow = false; toast('E-Mail-Adresse bestätigt'); }
  }

  function loadLib() {
    return new Promise((resolve, reject) => {
      const s = document.createElement('script');
      s.src = 'vendor/supabase.js';
      s.onload = resolve;
      s.onerror = reject;
      document.head.appendChild(s);
    });
  }

  // Die App ist für genau diesen Datenbankstand gebaut. Ist die Datenbank neuer, läuft hier eine alte App-Version: neu laden.
  const SCHEMA = 41;
  async function checkSchema() {
    try {
      const { data, error } = await sb.rpc('schema_version');
      if (error || typeof data !== 'number') return;
      if (data > SCHEMA) {
        let again = false; // höchstens einmal je Sitzung neu laden, sonst Endlosschleife bei hartnäckig altem Cache
        try { again = sessionStorage.getItem('jawnz-schema-reload') === String(data); sessionStorage.setItem('jawnz-schema-reload', String(data)); } catch (e) { /* egal */ }
        if (again) { console.error(new Error('Datenbank neuer (' + data + ') als App (' + SCHEMA + ') trotz Neuladen')); return; }
        if (typeof toast === 'function') toast('Neue Version verfügbar, die App lädt neu …');
        try { const regs = await navigator.serviceWorker.getRegistrations(); for (const r of regs) await r.update(); } catch (e) { /* egal */ }
        setTimeout(() => location.reload(), 2500);
      } else if (data < SCHEMA) console.error(new Error('Datenbank veraltet: ' + data + ', App erwartet ' + SCHEMA));
    } catch (e) { /* offline */ }
  }

  async function boot() {
    bindAuthUi();
    bindMfaUi();
    setMode(false);
    try {
      await loadLib();
      sb = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true } });
    } catch (e) { sb = null; }
    let last = null;
    try { last = JSON.parse(localStorage.getItem('jawnz-last-user') || 'null'); } catch (e) { /* egal */ }
    // Ohne Netz sofort mit den Daten auf dem Gerät starten: getSession versucht sonst bis zu 30 Sekunden lang, die abgelaufene
    // Anmeldung zu erneuern, und so lange bliebe die App weiß
    if (last && last.id && !navigator.onLine) return enter(last);
    let session = null;
    if (sb) { try { session = (await sb.auth.getSession()).data.session; } catch (e) { /* offline */ } }
    if (sb) checkSchema();
    if (sb && !session) sb.rpc('early_gate').then((r) => { if (!r.error && r.data === false) { gateOn = false; wlLabel(); if (registering || $('authForm').classList.contains('choose')) setMode(registering); } }, () => { /* dann bleibt die Pflicht */ });
    if (session) {
      const need = sb && navigator.onLine ? await mfaNeeded() : '';
      if (need) return showMfaPrompt(need);
      return enter(session.user);
    }
    // Ohne Netz bleibt der zuletzt angemeldete Nutzer mit seinen lokalen Daten nutzbar
    if (last && last.id && (!sb || !navigator.onLine)) return enter(last);
    enterGuest();
  }

  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncSoon(); });
  window.addEventListener('online', syncSoon);
  window.addEventListener('focus', syncSoon);
  window.addEventListener('pageshow', syncSoon);
  // Handy-Browser melden das Zurückkehren nicht immer: solange die App offen ist, regelmäßig nachsehen
  setInterval(() => { if (document.visibilityState === 'visible') syncSoon(); }, 60000);

  // Kopie eines Bildes aus dem Konto (zum Reparieren, wenn das auf dem Gerät kaputt ist; nicht bei noch offenen Änderungen)
  async function fetchImage(kind, id) {
    if (!sb || !user || readPending()[kind + '/' + id]) return null;
    try { const res = await sb.storage.from('images').download(`${user.id}/${kind}-${id}`); return res.error ? null : res.data; } catch (e) { return null; }
  }
  return { boot, queue, address, SCHEMA, url: SUPABASE_URL, fetchImage, client: () => sb, user: () => user, sync, showAuth, showWelcome, closeWelcome, deleteAccount };
})();
