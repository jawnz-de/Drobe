// Hinzufügen: Upload-Dialog und Bildwerkzeuge (Teil der App, Reihenfolge siehe index.html)
/* Hinzufügen: ein Teil mit bis zu MAX_EXTRAS + 1 Fotos. Das erste ist das Titelbild, sein Hintergrund wird immer entfernt; die weiteren bleiben, wie sie sind. */
const upDlg = $('uploadDialog');
/* Freistellen im Browser: BiRefNet lite (MIT) über Transformers.js (Apache-2.0), siehe vendor/ai/README.md.
   Der Stand ist festgenagelt, damit sich das Modell nicht unbemerkt ändert. */
const CUT_MODEL = 'studioludens/birefnet-lite-512';
const CUT_REV = '962e67969ec6acec9c19fab76acee4f5e22e990c';
const CUT_SIZE = 512;
// Nach dem Hinzufügen zurück zur Liste, in die das Teil gekommen ist
const leaveAddPage = () => { if (state.view === 'add') { ['upName', 'upBrand', 'upSize', 'upCond', 'upColor', 'upPrice', 'upShipping', 'upNote'].forEach((id) => { $(id).value = ''; }); upLenSync(); $('upVis').value = 'public'; syncSale($('upVis')); showView('closet'); } };
let upCur = null, upLoading = Promise.resolve();

function trimAlpha(canvas) {
  return trimAlphaBox(canvas).canvas;
}
// Wie trimAlpha, liefert zusätzlich die Position des Zuschnitts im Original.
// Einzelne verirrte Pünktchen (Reste vom Freistellen) zählen nicht: eine Zeile oder Spalte gehört erst dazu,
// wenn sie genug sichtbare Punkte hat. Sonst bleibt das Bild riesig und das Teil wirkt winzig.
function trimAlphaBox(canvas) {
  const { width: w, height: h } = canvas;
  const d = canvas.getContext('2d').getImageData(0, 0, w, h).data;
  const rows = new Uint32Array(h), cols = new Uint32Array(w);
  let any = false;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    if (d[(y * w + x) * 4 + 3] > 24) { rows[y]++; cols[x]++; any = true; }
  }
  if (!any) return { canvas, x: 0, y: 0 };
  const needRow = Math.max(4, Math.round(w * 0.01)), needCol = Math.max(4, Math.round(h * 0.01));
  let minY = 0, maxY = h - 1, minX = 0, maxX = w - 1;
  while (minY < h && rows[minY] < needRow) minY++;
  while (maxY > minY && rows[maxY] < needRow) maxY--;
  while (minX < w && cols[minX] < needCol) minX++;
  while (maxX > minX && cols[maxX] < needCol) maxX--;
  if (minX >= w || minY >= h) return { canvas, x: 0, y: 0 }; // nur Pünktchen: nichts zuschneiden
  const out = document.createElement('canvas');
  out.width = maxX - minX + 1; out.height = maxY - minY + 1;
  out.getContext('2d').drawImage(canvas, minX, minY, out.width, out.height, 0, 0, out.width, out.height);
  return { canvas: out, x: minX, y: minY };
}
// iOS-App: Apple schneidet selbst frei (ab iOS 17, auf dem Gerät, ohne Download). null = nicht möglich, dann übernimmt die KI im Browser.
async function nativeMask(img) {
  const bridge = window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.jawnzCut;
  if (!bridge) return null;
  try {
    const k = Math.min(1, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
    const x = c.getContext('2d');
    x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
    x.drawImage(img, 0, 0, c.width, c.height);
    const png = await bridge.postMessage(c.toDataURL('image/jpeg', 0.92).split(',')[1]);
    c.width = c.height = 0;
    return png ? await (await fetch('data:image/png;base64,' + png)).blob() : null;
  } catch (e) {
    console.warn('Apple-Freistellen nicht möglich', e);
    return null;
  }
}
// Handy-Browser: Das große Modell braucht rund 2 GB Arbeitsspeicher, dort beendet der Browser dann die Seite.
// Deshalb ein kleines Modell aus dem eigenen Projekt (vendor/ai/u2netp-1); bei unruhigem Hintergrund etwas ungenauer.
// Gerechnet wird in cut-worker.js, damit die Seite dabei nicht hängt. Der Worker endet danach, sein Speicher ist sofort frei.
const SMALL_SIZE = 320;
function smallCut(input) {
  return new Promise((ok, no) => {
    const w = new Worker('cut-worker.js', { type: 'module' });
    const end = (fn, x) => { w.terminate(); fn(x); };
    w.onmessage = (e) => {
      const d = e.data;
      if (d.mask) end(ok, d.mask);
      else if (d.error) end(no, new Error(d.error));
      else if (d.progress === null) cutProgress('compute', 0);
      else cutProgress('download', d.progress);
    };
    w.onerror = (e) => end(no, new Error(e.message || 'Freistellen im Hintergrund nicht möglich'));
    w.postMessage({ base: document.baseURI, input, size: SMALL_SIZE }, [input.buffer]);
  });
}
// Lädt das Modell einmal; onProgress meldet, wie weit das Herunterladen ist
let cutter = null, cutProgress = () => {};
// Über die Grafikkarte (WebGPU) geht das Freistellen in wenigen Sekunden und friert die Seite nicht lange ein.
// Geht das auf dem Gerät nicht, rechnet wie bisher der Prozessor.
let gpuBroken = false;
async function cutDevice() {
  if (gpuBroken || !navigator.gpu) return 'wasm';
  try { const a = await navigator.gpu.requestAdapter(); return a && a.features.has('shader-f16') ? 'webgpu' : 'wasm'; } catch (e) { return 'wasm'; }
}
function loadCutter() {
  if (!cutter) {
    cutter = (async () => {
      const T = await import(EMBED_LIB);
      T.env.backends.onnx.wasm.wasmPaths = EMBED_DIR;
      const progress = (p) => { if (p.status === 'progress' && /\.onnx$/.test(p.file)) cutProgress('download', p.progress / 100); };
      const load = (device) => T.AutoModel.from_pretrained(CUT_MODEL, {
        revision: CUT_REV, dtype: 'fp16', device,
        progress_callback: progress,
      });
      const device = await cutDevice();
      if (device === 'webgpu') {
        try { return { T, model: await load('webgpu'), device }; } catch (e) { console.warn('Freistellen ohne Grafikkarte', e); gpuBroken = true; }
      }
      return { T, model: await load('wasm'), device: 'wasm' };
    })().catch((e) => { cutter = null; throw e; });
  }
  return cutter;
}
// Maske zu einem Foto: ein kleines PNG, dessen Durchsichtigkeit das Teil vom Hintergrund trennt
async function aiMask(img) {
  const small = phoneBrowser();
  const { T, model, device } = small ? {} : await loadCutter();
  cutProgress('compute', 0);
  const S = small ? SMALL_SIZE : CUT_SIZE, n = S * S, k = document.createElement('canvas');
  k.width = k.height = S;
  const g = k.getContext('2d');
  g.fillStyle = '#fff'; g.fillRect(0, 0, S, S);
  g.drawImage(img, 0, 0, S, S);
  const px = g.getImageData(0, 0, S, S).data, input = new Float32Array(3 * n);
  const mean = [0.485, 0.456, 0.406], std = [0.229, 0.224, 0.225]; // so hat das Modell gelernt
  let top = 255; // das kleine Modell rechnet mit dem hellsten Wert im Bild statt mit 255
  if (small) { top = 1; for (let i = 0; i < n * 4; i += 4) top = Math.max(top, px[i], px[i + 1], px[i + 2]); }
  for (let ch = 0; ch < 3; ch++) for (let i = 0; i < n; i++) input[ch * n + i] = (px[i * 4 + ch] / top - mean[ch]) / std[ch];
  await new Promise((r) => setTimeout(r, 50)); // der Hinweis „wird entfernt“ soll vor dem Rechnen sichtbar sein
  let v;
  try {
    if (small) v = await smallCut(input);
    else {
      const out = await model({ input_image: new T.Tensor('float32', input, [1, 3, S, S]) });
      v = (out.output_image || Object.values(out)[0]).data;
    }
  } catch (e) {
    if (device === 'webgpu') { gpuBroken = true; cutter = null; model.dispose().catch(() => {}); } // der zweite Versuch rechnet ohne Grafikkarte
    throw e;
  }
  const mask = g.createImageData(S, S);
  if (small) {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < n; i++) { lo = Math.min(lo, v[i]); hi = Math.max(hi, v[i]); }
    // Blasse Schleier vom Hintergrund ganz entfernen, sichere Stellen ganz deckend
    for (let i = 0; i < n; i++) mask.data[i * 4 + 3] = 255 * Math.min(1, Math.max(0, ((v[i] - lo) / (hi - lo || 1) - 0.25) / 0.6));
  } else for (let i = 0; i < n; i++) mask.data[i * 4 + 3] = 255 / (1 + Math.exp(-v[i]));
  g.putImageData(mask, 0, 0);
  return canvasBlob(k, 'image/png');
}
// KI-Freistellen im Browser (lädt beim ersten Mal das Modell, danach schnell). Ohne Netz: einfache Methode.
// Am Handy (PWA/WebView) beendet der Browser die Seite, sobald der Arbeitsspeicher knapp wird. Darum dort:
// 1. die Bildmodelle für Kategorie, Marke und „Ähnliche Teile“ (CLIP) vorher aus dem Speicher nehmen und währenddessen nicht laden,
// 2. das Freistell-Modell danach gleich wieder aus dem Speicher nehmen,
// 3. nur die Maske (Durchsichtigkeit) aus dem kleinen Ergebnis nehmen und auf das volle Originalfoto legen: bleibt scharf.
async function removeBackground(blob, onProgress = () => {}, trim = true) {
  const src = URL.createObjectURL(blob);
  const phone = matchMedia('(pointer: coarse)').matches;
  try {
    const img = await loadImage(src);
    const W = img.naturalWidth, H = img.naturalHeight;
    const c = document.createElement('canvas'); // bekommt seine Größe erst, wenn die KI fertig ist (spart Speicher währenddessen)
    try {
      let out = await nativeMask(img);
      if (!out) {
      if (phone) await releaseEmbedder();
      heavyBusy++;
      try {
        cutProgress = onProgress;
        out = await aiMask(img).catch((e) => { console.warn('KI-Freistellen: zweiter Versuch', e); return aiMask(img); }); // meist nur ein Netzfehler
      } finally {
        // am Handy gleich wieder aus dem Speicher: das Modell liegt im Browser-Cache und ist schnell zurück
        if (phone && cutter) { const old = cutter; cutter = null; await old.then((c) => c.model.dispose()).catch(() => {}); }
        heavyBusy--;
      }
      }
      const maskUrl = URL.createObjectURL(out);
      let mask;
      try { mask = await loadImage(maskUrl); } finally { URL.revokeObjectURL(maskUrl); }
      c.width = W; c.height = H;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0);
      ctx.globalCompositeOperation = 'destination-in'; // behält vom Original nur, was die Maske sichtbar lässt
      ctx.drawImage(mask, 0, 0, W, H);
      ctx.globalCompositeOperation = 'source-over';
      mask.src = '';
      return canvasBlob(trim ? trimAlpha(c) : c, 'image/png');
    } catch (e) {
      console.warn('KI-Freistellen nicht verfügbar, nutze einfache Methode', e);
      c.width = W; c.height = H;
      c.getContext('2d').drawImage(img, 0, 0);
      const simple = cutOut(c);
      if (simple === c) throw new Error('Hintergrund nicht erkannt');
      const weak = await canvasBlob(trim ? simple : c, 'image/png'); // cutOut verändert c selbst und liefert nur eine zugeschnittene Kopie
      weak.simple = true; // Notlösung: das sagt man dazu und versucht es beim nächsten Mal wieder richtig
      return weak;
    }
  } finally {
    URL.revokeObjectURL(src);
  }
}

const upColl = () => ({ store: 'items', list: items });
const renderLists = () => { renderCloset(); };

// Ausgewählte Fotos: Ohne begonnenes Teil wird das erste zum Titelbild, alle übrigen kommen als weitere Fotos dazu
function addFiles(files) {
  const imgs = [...files].filter((f) => f.type.startsWith('image/'));
  if (!imgs.length) return upLoading;
  upLoading = upLoading.then(() => takeFiles(imgs)).catch((e) => console.error(e));
  return upLoading;
}
async function takeFiles(imgs) {
  while (!upCur && imgs.length) await startUpload(imgs.shift());
  const u = upCur;
  if (!u || !imgs.length) return;
  u.loading = true;
  refreshUpload();
  for (const f of imgs) {
    if (upCur !== u) return; // inzwischen verworfen
    if (u.extras.length >= MAX_EXTRAS) { toast(`Höchstens ${MAX_EXTRAS + 1} Fotos je Teil`); break; }
    try { u.extras.push(await shrink(f)); } catch (e) { console.error(e); toast('Konnte ' + f.name + ' nicht laden'); }
    if (upCur === u) refreshUpload();
  }
  u.loading = false;
  if (upCur === u) refreshUpload();
}

// Erkennt die Kleidungsart im Hintergrund und trägt sie in „Kategorie“ ein, solange man dort nicht selbst etwas gewählt hat
let userName = false; // Name wurde vor dem Foto selbst eingetippt
$('upName').addEventListener('input', () => { userName = true; });
let catTouched = false;
$('uploadCategory').addEventListener('change', () => { catTouched = true; });
async function autoCategory(u, blob) {
  catTouched = false;
  try {
    const [cat, p] = await classifyBlob(blob);
    if (upCur !== u || catTouched || p < 0.4 || !CATEGORIES.includes(cat)) return;
    $('uploadCategory').value = cat; // ohne Meldung: man sieht nur die Auswahl
    upSizeFill();
  } catch (e) { console.warn('Kategorie-Erkennung nicht möglich', e); }
}
async function startUpload(f) {
  let orig;
  try { orig = await shrink(f); } catch (e) { console.error(e); return toast('Konnte ' + f.name + ' nicht laden'); }
  stopDraw();
  activeCtx = ctxUp;
  const u = upCur = { orig, src: orig, cut: null, useCut: false, busy: false, url: null, angle: 0, extras: [], cleared: false };
  $('upAngle').value = 0;
  userName = false;
  setTimeout(() => window.refreshBrandHint && window.refreshBrandHint(), 0);
  prepareCover(u);
  refreshUpload();
  if (!upDlg.open) upDlg.show(); // steht als Bearbeitungsbereich direkt auf der Hinzufügen-Seite
  upDlg.scrollIntoView({ block: 'start', behavior: 'smooth' });
}
// Art erkennen und den Hintergrund entfernen. Im Browser am Handy nur freistellen, die Kategorie wählt man dort selbst.
async function prepareCover(u) {
  if (!phoneBrowser()) autoCategory(u, u.orig);
  await doRemoveBg(ctxUp);
}
// Merkzettel für den laufenden Schritt: Wird die Seite mittendrin beendet, steht das beim nächsten Start im Fehlerprotokoll
const STEP_KEY = 'jawnz-upload-step';
function uploadStep(name) {
  try { if (name) localStorage.setItem(STEP_KEY, name); else localStorage.removeItem(STEP_KEY); } catch (e) { /* ohne Speicher kein Merkzettel */ }
}
function reportLostUpload() {
  let name = null;
  try { name = localStorage.getItem(STEP_KEY); } catch (e) { return; }
  if (!name) return;
  uploadStep(null);
  Errors.report('Upload unterbrochen beim ' + name + (matchMedia('(pointer: coarse)').matches ? ' (Handy)' : ' (Computer)'));
}
reportLostUpload();
// Teil ist gespeichert oder verworfen: alles zurücksetzen
function endUpload() {
  if (!upCur) return;
  stopDraw();
  if (upCur.url) URL.revokeObjectURL(upCur.url);
  upCur = null; userName = false;
  if ($('upColor').dataset.hex) { setShade($('upColor'), ''); $('upColor').value = ''; } // der Ton gehörte zu diesem Foto
  photoRow($('upPhotos'), []);
  if (upDlg.open) upDlg.close();
  renderLists();
}
// Ein weiteres Foto zum Titelbild machen; das bisherige rückt an seine Stelle
// Reihenfolge per Ziehen geändert: Liste ist [Titelbild, ...weitere]. Landet ein anderes Foto vorne, wird es das Titelbild.
function moveUpPhoto(u, from, to) {
  const all = [u.src, ...u.extras];
  all.splice(to, 0, ...all.splice(from, 1));
  u.extras = all.slice(1);
  if (all[0] === u.src) return false;
  setCover(u, all[0]);
  return true;
}
function setCover(u, next) {
  Object.assign(u, { orig: next, src: next, cut: null, useCut: false, angle: 0, history: [], erased: false, cleared: false, weak: false, failed: false, shown: null, fix: null, pendingBox: null, hadSource: false });
}

// Die Foto-Leiste: Titelbild zuerst, dann die weiteren. list = [{ blob oder src, label?, on?, pick?, remove? }], add = Knopf „Foto dazu“
function photoRow(box, list, add, onMove) {
  const old = box.photoUrls || new Map(), now = new Map();
  const nodes = list.map((p, i) => {
    let src = p.src;
    if (!src) { src = old.get(p.blob) || URL.createObjectURL(p.blob); now.set(p.blob, src); }
    const tile = document.createElement('div'); tile.className = 'photo-tile' + (p.on ? ' on' : '');
    const b = document.createElement('button'); b.type = 'button'; b.className = 'photo-pick';
    b.setAttribute('aria-label', p.label || 'Foto ' + (i + 1));
    // nicht „disabled“: sonst kommen am iPhone keine Berührungen an und das Foto ließe sich nicht ziehen
    if (p.pick) b.onclick = p.pick; else { b.setAttribute('aria-disabled', 'true'); b.classList.add('no-pick'); }
    const img = document.createElement('img'); img.src = src; img.alt = ''; img.draggable = false;
    b.append(img); tile.append(b);
    if (p.label) { const s = document.createElement('span'); s.className = 'photo-label'; s.textContent = p.label; tile.append(s); }
    if (p.remove) {
      const x = document.createElement('button'); x.type = 'button'; x.className = 'photo-x'; x.textContent = '×';
      x.setAttribute('aria-label', 'Foto entfernen'); x.onclick = p.remove; tile.append(x);
    }
    if (p.drag && onMove) dragTile(box, tile, onMove);
    return tile;
  });
  if (add) {
    const a = document.createElement('button'); a.type = 'button'; a.className = 'photo-add'; a.textContent = '+';
    a.setAttribute('aria-label', 'Weitere Fotos hinzufügen'); a.onclick = add; nodes.push(a);
  }
  box.replaceChildren(...nodes);
  box.photoUrls = now;
  old.forEach((url, blob) => { if (!now.has(blob)) URL.revokeObjectURL(url); });
}
// Fotos verschieben: am Handy gedrückt halten und ziehen, mit der Maus einfach ziehen.
// Am Handy über Touch-Ereignisse: Zeiger-Ereignisse bricht iOS beim Gedrückthalten ab (eigenes Ziehen von Bildern, Scrollen).
function dragTile(box, tile, onMove) {
  let g = null;
  const tiles = () => [...box.querySelectorAll('.photo-tile')];
  const start = () => {
    g.on = true; box.dragging = true;
    g.from = tiles().indexOf(tile);
    g.grab = g.x - tile.getBoundingClientRect().left;
    tile.classList.add('dragging');
    if (g.touch) haptic('medium');
  };
  const place = (x) => {
    const others = tiles().filter((t) => t !== tile);
    if (!others.length) return;
    const at = others.findIndex((t) => { const r = t.getBoundingClientRect(); return x < r.left + r.width / 2; });
    const ref = at < 0 ? others.at(-1).nextSibling : others[at];
    if (ref !== tile.nextSibling) box.insertBefore(tile, ref);
    tile.style.transform = 'none';
    tile.style.transform = 'translateX(' + (x - g.grab - tile.getBoundingClientRect().left) + 'px)';
  };
  const end = (drop) => {
    if (!g) return;
    clearTimeout(g.timer);
    const was = g; g = null;
    if (!was.on) return;
    box.dragging = false;
    tile.classList.remove('dragging'); tile.style.transform = '';
    const to = tiles().indexOf(tile);
    // der Klick nach dem Loslassen soll das Foto nicht auch noch auswählen
    const eat = (e) => { e.stopPropagation(); e.preventDefault(); };
    box.addEventListener('click', eat, { capture: true, once: true });
    setTimeout(() => box.removeEventListener('click', eat, { capture: true })); // kommt kein Klick (Finger), gilt der nächste wieder
    setTimeout(() => box.dispatchEvent(new Event('drag-done')), 0);
    if (drop && to !== was.from) { haptic('select'); onMove(was.from, to); } else onMove(was.from, was.from);
  };
  tile.addEventListener('contextmenu', (e) => e.preventDefault());
  tile.addEventListener('dragstart', (e) => e.preventDefault());
  // Finger: kurz gedrückt halten, dann ziehen; wer vorher wischt, scrollt die Leiste
  tile.addEventListener('touchstart', (e) => {
    if (e.touches.length !== 1 || e.target.closest('.photo-x') || box.dragging) return;
    const t = e.touches[0];
    g = { x: t.clientX, y: t.clientY, on: false, touch: true };
    g.timer = setTimeout(() => { if (g && !g.on) start(); }, 280);
  }, { passive: true });
  tile.addEventListener('touchmove', (e) => {
    if (!g || !g.touch) return;
    const t = e.touches[0];
    if (!g.on) { if (Math.hypot(t.clientX - g.x, t.clientY - g.y) > 8) end(false); return; }
    e.preventDefault(); // die Leiste scrollt nicht mit
    place(t.clientX);
  }, { passive: false });
  tile.addEventListener('touchend', (e) => { if (g && g.touch) { if (g.on) e.preventDefault(); end(true); } });
  tile.addEventListener('touchcancel', () => { if (g && g.touch) end(false); });
  // Maus
  tile.addEventListener('pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button || e.target.closest('.photo-x') || box.dragging) return;
    g = { x: e.clientX, y: e.clientY, on: false, touch: false };
  });
  tile.addEventListener('pointermove', (e) => {
    if (!g || g.touch || e.pointerType !== 'mouse') return;
    if (!g.on) {
      if (Math.hypot(e.clientX - g.x, e.clientY - g.y) < 6) return;
      start();
      try { tile.setPointerCapture(e.pointerId); } catch (err) { /* egal */ }
    }
    place(e.clientX);
  });
  tile.addEventListener('pointerup', (e) => { if (g && !g.touch && e.pointerType === 'mouse') end(true); });
  tile.addEventListener('pointercancel', (e) => { if (g && !g.touch && e.pointerType === 'mouse') end(false); });
}
// Dreht ein Bild um beliebige Grad; die Leinwand wächst mit. Zugeschnitten wird erst beim Speichern (trim), damit
// beim Bearbeiten Original und Bearbeitung dieselbe Größe behalten und sich Gelöschtes zurückholen lässt.
async function rotateBlob(blob, deg, trim = false) {
  if (!deg) return blob;
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImage(src);
    const r = deg * Math.PI / 180, cos = Math.abs(Math.cos(r)), sin = Math.abs(Math.sin(r));
    const c = document.createElement('canvas');
    c.width = Math.ceil(img.naturalWidth * cos + img.naturalHeight * sin);
    c.height = Math.ceil(img.naturalWidth * sin + img.naturalHeight * cos);
    const ctx = c.getContext('2d');
    ctx.translate(c.width / 2, c.height / 2);
    ctx.rotate(r);
    ctx.drawImage(img, -img.naturalWidth / 2, -img.naturalHeight / 2);
    return await canvasBlob(trim ? trimAlpha(c) : c, 'image/png');
  } finally {
    URL.revokeObjectURL(src);
  }
}
const wrapAngle = (a) => ((a + 180) % 360 + 360) % 360 - 180;

// Die Bildwerkzeuge (Drehen, Einzeichnen, Radierer, Hintergrund entfernen) gibt es im Upload-Dialog und beim Bearbeiten eines Teils.
// Es ist immer nur ein Dialog offen; `activeCtx` sagt, welcher: seine Elemente und sein Bildzustand werden benutzt.
const ctxUp = {
  cur: () => upCur, refresh: () => refreshUpload(),
  el: { preview: $('upPreview'), draw: $('upDraw'), erase: $('upErase'), undo: $('upUndo'), brush: $('upBrush'), brushRow: $('upBrushRow'), fix: $('upFix'), hint: $('upDrawHint'), remove: $('upRemove'), angle: $('upAngle') },
};
let itCur = null;
const ctxIt = {
  cur: () => itCur, refresh: () => refreshItemPhoto(),
  el: { preview: $('itemPreview'), draw: $('itDraw'), erase: $('itErase'), undo: $('itUndo'), brush: $('itBrush'), brushRow: $('itBrushRow'), fix: $('itFix'), hint: $('itDrawHint'), remove: $('itRemove'), angle: $('itAngle') },
};
let activeCtx = ctxUp;
const cur = () => activeCtx.cur();
const el = () => activeCtx.el;
const bindTool = (name, fn) => [ctxUp, ctxIt].forEach((c) => c.el[name].addEventListener('click', fn));

async function updatePreview(u, c = activeCtx) {
  const seq = u.seq = (u.seq || 0) + 1;
  const blob = await rotateBlob(u.useCut ? u.cut : u.orig, u.angle || 0);
  if (seq !== u.seq || c.cur() !== u) return;
  u.shown = blob; // genau das, was die Vorschau gerade zeigt (gedreht, ggf. freigestellt)
  if (u.url) URL.revokeObjectURL(u.url);
  u.url = URL.createObjectURL(blob);
  c.el.preview.src = u.url;
}
function setAngle(a) {
  const u = cur();
  if (!u || u.busy) return;
  stopDraw();
  u.angle = a;
  el().angle.value = fineOf(u);
  updatePreview(u);
}
// Der Regler richtet nur gerade (±45°), für Vierteldrehungen gibt es die Knöpfe. u.fine ist sein Anteil am Winkel.
const fineOf = (u) => (u.angle ? u.fine || 0 : 0);
function turn(step, fine) {
  const u = cur();
  if (!u || u.busy) return;
  const old = fineOf(u);
  u.fine = fine == null ? old : fine;
  setAngle(wrapAngle((u.angle || 0) + (fine == null ? step : fine - old)));
}
[ctxUp, ctxIt].forEach((c, i) => {
  const p = i ? 'it' : 'up';
  $(p + 'RotL').onclick = () => turn(-90);
  c.el.angle.oninput = (e) => { const v = +e.target.value; if (v === 0 && c.el.angle._was !== 0) haptic('select'); c.el.angle._was = v; turn(0, v); }; // leises Einrasten bei 0°
});

// Zoom und Verschieben direkt im Foto: Handy mit zwei Fingern (zoomen und schieben), PC mit Mausrad (zoomen) und gedrückter Maus (schieben).
// Ist Einzeichnen oder Radierer an, malt ein Finger bzw. die linke Maustaste; dann schiebt man mit zwei Fingern, mittlerer/rechter Maustaste oder Leertaste + Ziehen.
let zoomNow = 1, panMode = false;
function setZoom(z, cx, cy) {
  z = Math.max(1, Math.min(8, z));
  const wrap = el().preview.parentElement; // .up-zoom
  const box = wrap.parentElement;          // .up-preview (scrollt)
  const br = box.getBoundingClientRect();
  const px = cx == null ? br.left + br.width / 2 : cx, py = cy == null ? br.top + br.height / 2 : cy;
  const w0 = box.scrollWidth, h0 = box.scrollHeight;
  const fx = box.scrollLeft + px - br.left, fy = box.scrollTop + py - br.top; // Punkt unter dem Finger bzw. Zeiger
  wrap.style.setProperty('--z', z);
  zoomNow = z;
  const w1 = box.scrollWidth, h1 = box.scrollHeight;
  box.scrollLeft = fx * (w0 ? w1 / w0 : 1) - (px - br.left); // der Punkt bleibt, wo er war
  box.scrollTop = fy * (h0 ? h1 / h0 : 1) - (py - br.top);
  if (drawCanvas) { // Zeichenfläche folgt der neuen Größe
    const r = wrap.getBoundingClientRect();
    drawCanvas.width = r.width; drawCanvas.height = r.height;
  }
}
let spaceDown = false;
addEventListener('keydown', (e) => { if (e.code === 'Space' && !/INPUT|TEXTAREA|BUTTON|SELECT/.test((e.target || {}).tagName || '') && drawCanvas) { spaceDown = true; e.preventDefault(); } });
addEventListener('keyup', (e) => { if (e.code === 'Space') spaceDown = false; });
[ctxUp, ctxIt].forEach((c) => {
  const box = c.el.preview.parentElement.parentElement; // .up-preview
  const pts = new Map();
  let last = null, pan = null, gesturing = false, d0 = 0, zoomOn = false;
  const mid = () => { const p = [...pts.values()]; return { x: p.reduce((t, q) => t + q.x, 0) / p.length, y: p.reduce((t, q) => t + q.y, 0) / p.length, d: p.length > 1 ? Math.hypot(p[0].x - p[1].x, p[0].y - p[1].y) : 0 }; };
  const mine = () => activeCtx === c;
  box.addEventListener('wheel', (e) => { if (!mine() || (cur() || {}).busy) return; e.preventDefault(); // beim Freistellen scrollt das Rad nur die Seite
    setZoom(zoomNow * Math.exp(-e.deltaY / 300), e.clientX, e.clientY); }, { passive: false });
  box.addEventListener('contextmenu', (e) => { if (drawCanvas) e.preventDefault(); });
  box.addEventListener('pointerdown', (e) => {
    if (!mine()) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const tool = !!drawCanvas;
    const mousePan = e.pointerType === 'mouse' && (e.button !== 0 || spaceDown || !tool || panMode);
    if (pts.size > 1 && e.pointerType !== 'mouse') {
      gesturing = true; // zweiter Finger: nicht zeichnen, sondern zoomen und schieben
      if (drawCanvas) drawCanvas.dispatchEvent(new PointerEvent('pointercancel', { pointerId: [...pts.keys()][0] }));
      last = mid(); d0 = last.d; zoomOn = false; // erst schieben; gezoomt wird, wenn sich der Abstand der Finger deutlich ändert
      e.stopPropagation(); e.preventDefault(); return;
    }
    if (mousePan || ((!tool || panMode) && e.pointerType !== 'mouse')) { // ohne Werkzeug oder mit „Schieben“ schiebt auch ein Finger
      pan = { id: e.pointerId, x: e.clientX, y: e.clientY, sl: box.scrollLeft, st: box.scrollTop };
      box.setPointerCapture(e.pointerId);
      box.classList.add('grabbing');
      e.stopPropagation(); e.preventDefault();
    }
  }, true);
  box.addEventListener('pointermove', (e) => {
    if (!pts.has(e.pointerId)) return;
    pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (gesturing && pts.size > 1) {
      const m = mid();
      box.scrollLeft -= m.x - last.x; box.scrollTop -= m.y - last.y;
      if (!zoomOn && d0 && Math.abs(m.d - d0) / d0 > 0.08) zoomOn = true;
      if (zoomOn && last.d && m.d) setZoom(zoomNow * m.d / last.d, m.x, m.y);
      last = m; e.stopPropagation(); e.preventDefault(); return;
    }
    if (gesturing) { e.stopPropagation(); return; }
    if (pan && pan.id === e.pointerId) {
      box.scrollLeft = pan.sl - (e.clientX - pan.x); box.scrollTop = pan.st - (e.clientY - pan.y);
      e.stopPropagation(); e.preventDefault();
    }
  }, true);
  const up = (e) => {
    const was = pts.delete(e.pointerId);
    if (gesturing) { e.stopPropagation(); if (!pts.size) gesturing = false; else last = mid(); }
    if (pan && pan.id === e.pointerId) { pan = null; box.classList.remove('grabbing'); e.stopPropagation(); }
    return was;
  };
  box.addEventListener('pointerup', up, true);
  box.addEventListener('pointercancel', (e) => { if (gesturing && e.isTrusted === false) return; up(e); }, true);
});

/* Bereich einzeichnen: grob um das Teil malen, alles außerhalb wird transparent und abgeschnitten */
let drawCanvas = null;
function stopDraw() {
  if (panMode) { panMode = false; syncModeChips(); }
  if (drawCanvas) { drawCanvas.remove(); drawCanvas = null; }
  el().draw.classList.remove('on');
  el().draw.textContent = 'Bereich einzeichnen';
  el().erase.classList.remove('on');
  el().erase.textContent = 'Radierer';
  el().brushRow.hidden = true;
  el().hint.textContent = 'Zeichne mit dem Finger grob um das Teil. Alles außerhalb wird entfernt. Zoomen: zwei Finger oder Mausrad.';
  el().hint.hidden = true;
  setZoom(1);
  el().preview.closest('dialog').classList.remove('tooling');
}
// Abgebildeter Bereich des Fotos innerhalb des Elements (object-fit: contain)
function containedRect(img, box) {
  const r = img.getBoundingClientRect();
  const s = Math.min(r.width / img.naturalWidth, r.height / img.naturalHeight);
  const w = img.naturalWidth * s, h = img.naturalHeight * s;
  return { x: r.left - box.left + (r.width - w) / 2, y: r.top - box.top + (r.height - h) / 2, w, h, s };
}
async function cropToPath(blob, pts, area) {
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImage(src);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.beginPath();
    pts.forEach((p, i) => {
      const x = (p.x - area.x) / area.s, y = (p.y - area.y) / area.s;
      if (i) ctx.lineTo(x, y); else ctx.moveTo(x, y);
    });
    ctx.closePath();
    ctx.clip();
    ctx.drawImage(img, 0, 0);
    return await canvasBlob(c, 'image/png'); // gleiche Größe wie vorher, außerhalb der Linie transparent
  } finally {
    URL.revokeObjectURL(src);
  }
}
bindTool('draw', async () => {
  const u = cur();
  if (!u || u.busy) return;
  if (drawCanvas) return stopDraw();
  if (u.pendingBox) { await ensureFull(u); activeCtx.refresh(); }
  const box = el().preview.parentElement;
  const cv = document.createElement('canvas');
  const br = box.getBoundingClientRect();
  cv.width = br.width; cv.height = br.height;
  cv.className = 'up-draw';
  box.appendChild(cv);
  drawCanvas = cv;
  el().draw.classList.add('on');
  el().draw.textContent = 'Einzeichnen abbrechen';
  el().hint.hidden = false;
  el().preview.closest('dialog').classList.add('tooling'); // Foto bleibt oben stehen, während man die Werkzeuge darunter benutzt
  const ctx = cv.getContext('2d');
  let pts = [];
  const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  cv.onpointerdown = (e) => {
    e.preventDefault();
    pts = [pos(e)];
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* Zeiger schon weg: dann bricht die Linie einfach ab */ }
  };
  cv.onpointermove = (e) => {
    if (!pts.length) return;
    const p = pos(e);
    const last = pts[pts.length - 1];
    if (Math.hypot(p.x - last.x, p.y - last.y) < 2) return;
    pts.push(p);
    ctx.clearRect(0, 0, cv.width, cv.height);
    ctx.lineWidth = 3; ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    ctx.strokeStyle = '#ed1c24';
    ctx.fillStyle = 'rgba(237, 28, 36, .12)';
    ctx.beginPath();
    pts.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    ctx.closePath(); ctx.fill(); ctx.stroke();
  };
  cv.onpointerup = async (e) => {
    if (pts.length < 8) { pts = []; ctx.clearRect(0, 0, cv.width, cv.height); return toast('Zeichne einmal rund um das Teil'); }
    const drawn = pts; pts = [];
    u.busy = true; activeCtx.refresh();
    try {
      const area = containedRect(el().preview, cv.getBoundingClientRect());
      const out = await cropToPath(u.shown || u.orig, drawn, area);
      (u.history = u.history || []).push({ orig: u.orig, cut: u.cut, useCut: u.useCut, angle: u.angle, fine: u.fine, erased: u.erased, src: u.src });
      if (u.angle) u.src = await rotateBlob(u.src, u.angle); // Ausgangsfoto bekommt dieselbe Drehung, damit Zurückholen passt
      u.orig = out; u.cut = null; u.useCut = false; u.angle = 0;
      el().angle.value = 0;
    } catch (ex) {
      console.error(ex);
      toast('Der Bereich konnte nicht übernommen werden');
    }
    u.busy = false;
    stopDraw();
    if (cur() === u) activeCtx.refresh();
  };
  cv.onpointercancel = () => { pts = []; ctx.clearRect(0, 0, cv.width, cv.height); };
});
// Fertiges Bild für das Speichern: gedreht und von leeren Rändern befreit. Gibt außerdem Ausgangsfoto und Lage des Zuschnitts
// zurück, damit sich später (beim Bearbeiten) Hintergrund und Weggeschnittenes zurückholen lässt.
async function trimBlobBox(blob) {
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImage(src);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    const { x, y, canvas } = trimAlphaBox(c);
    return { blob: await canvasBlob(canvas, 'image/png'), x, y };
  } finally {
    URL.revokeObjectURL(src);
  }
}
// Schon gespeichertes Bild noch einmal sauber zuschneiden; null, wenn sich nichts ändert
async function retrimBlob(blob) {
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImage(src);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    c.getContext('2d').drawImage(img, 0, 0);
    const t = trimAlphaBox(c);
    if (t.canvas.width >= c.width * 0.98 && t.canvas.height >= c.height * 0.98) return null;
    return { blob: await encodeSmall(t.canvas), x: t.x, y: t.y };
  } finally {
    URL.revokeObjectURL(src);
  }
}
const upEdited = (u) => !!((u.history && u.history.length) || u.angle || u.useCut || u.erased || u.replaced);
async function upResult(u) {
  if (!upEdited(u)) return { blob: u.useCut ? u.cut : u.orig };
  await ensureFull(u);
  const b = await rotateBlob(u.useCut ? u.cut : u.orig, u.angle || 0);
  const t = await trimBlobBox(b);
  const res = { blob: t.blob };
  if (u.erased || u.useCut || (u.history && u.history.length) || u.hadSource) {
    res.source = u.angle ? await rotateBlob(u.src, u.angle) : u.src;
    res.srcBox = { x: t.x, y: t.y };
  }
  return res;
}
// Ein gespeichertes, zugeschnittenes Teil wieder auf die Größe des Ausgangsfotos bringen, bevor man damit arbeitet
async function ensureFull(u) {
  if (!u.pendingBox) return;
  const box = u.pendingBox;
  u.pendingBox = null;
  const [a, b] = await Promise.all([blobToImage(u.orig), blobToImage(u.src)]);
  const c = document.createElement('canvas');
  c.width = Math.max(b.naturalWidth, box.x + a.naturalWidth);
  c.height = Math.max(b.naturalHeight, box.y + a.naturalHeight);
  c.getContext('2d').drawImage(a, box.x, box.y);
  u.orig = await canvasBlob(c, 'image/png');
  u.cut = null; u.useCut = false;
  u.shown = null; // Vorschau wird gleich neu gerechnet
  u.hadSource = true;
}
async function blobToImage(blob) {
  const url = URL.createObjectURL(blob);
  try { return await loadImage(url); } finally { URL.revokeObjectURL(url); }
}
// Einen Pinselstrich in das Foto radieren (verlustfrei, damit mehrfaches Radieren die Qualität nicht mindert)
async function eraseStroke(blob, pts, area, width, restoreFrom) {
  const src = URL.createObjectURL(blob);
  try {
    const img = await loadImage(src);
    const c = document.createElement('canvas');
    c.width = img.naturalWidth; c.height = img.naturalHeight;
    const ctx = c.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const at = pts.map((p) => ({ x: (p.x - area.x) / area.s, y: (p.y - area.y) / area.s }));
    // Maske des Strichs ohne weiche Kante: Löschen und Zurückholen treffen so genau dieselben Pixel.
    // Zurückholen nimmt auch halb getroffene Randpixel mit, damit nach dem Zurückholen kein Rand stehen bleibt.
    const m = document.createElement('canvas');
    m.width = c.width; m.height = c.height;
    const mx = m.getContext('2d');
    mx.lineWidth = width; mx.lineCap = 'round'; mx.lineJoin = 'round';
    mx.fillStyle = mx.strokeStyle = '#000';
    mx.beginPath();
    at.forEach((p, i) => (i ? mx.lineTo(p.x, p.y) : mx.moveTo(p.x, p.y)));
    if (at.length === 1) { mx.arc(at[0].x, at[0].y, width / 2, 0, Math.PI * 2); mx.fill(); } else mx.stroke();
    const xs = at.map((p) => p.x), ys = at.map((p) => p.y);
    const x0 = Math.max(0, Math.floor(Math.min(...xs) - width)), y0 = Math.max(0, Math.floor(Math.min(...ys) - width));
    const x1 = Math.min(m.width, Math.ceil(Math.max(...xs) + width)), y1 = Math.min(m.height, Math.ceil(Math.max(...ys) + width));
    if (x1 > x0 && y1 > y0) {
      const md = mx.getImageData(x0, y0, x1 - x0, y1 - y0);
      const limit = restoreFrom ? 0 : 127;
      for (let i = 3; i < md.data.length; i += 4) md.data[i] = md.data[i] > limit ? 255 : 0;
      mx.putImageData(md, x0, y0);
    }
    ctx.globalCompositeOperation = 'destination-out';
    ctx.drawImage(m, 0, 0); // Strich: Pixel löschen
    if (restoreFrom) {
      // Zurückholen: an der Stelle des Strichs die Pixel aus dem Zustand vor dem Radieren wieder einsetzen
      const bsrc = URL.createObjectURL(restoreFrom);
      try {
        const bimg = await loadImage(bsrc);
        const layer = document.createElement('canvas');
        layer.width = c.width; layer.height = c.height;
        const lx = layer.getContext('2d');
        lx.drawImage(bimg, 0, 0, c.width, c.height);
        lx.globalCompositeOperation = 'destination-in';
        lx.drawImage(m, 0, 0);
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(layer, 0, 0);
      } finally {
        URL.revokeObjectURL(bsrc);
      }
    }
    return await canvasBlob(c, 'image/png');
  } finally {
    URL.revokeObjectURL(src);
  }
}
// Ausbessern ist möglich, solange seit dem Zurückholen nichts anderes mit dem Bild passiert ist (Drehen, Einzeichnen, Freistellen)
const canFix = (u) => !!(u && u.fix && u.fix.for === u.orig && !u.useCut && !u.angle);
// Die zurückgeholten Striche als Maske (1 = zurückgeholt) in Bildgröße
function strokeMask(strokes, w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  const x = c.getContext('2d');
  x.lineCap = 'round'; x.lineJoin = 'round'; x.fillStyle = x.strokeStyle = '#000';
  strokes.forEach(({ at, width }) => {
    x.lineWidth = width;
    x.beginPath();
    at.forEach((p, i) => (i ? x.lineTo(p.x, p.y) : x.moveTo(p.x, p.y)));
    if (at.length === 1) { x.arc(at[0].x, at[0].y, width / 2, 0, Math.PI * 2); x.fill(); } else x.stroke();
  });
  const d = x.getImageData(0, 0, w, h).data, mask = new Uint8Array(w * h);
  for (let i = 0; i < mask.length; i++) mask[i] = d[i * 4 + 3] ? 1 : 0;
  return mask;
}
async function fixRestored(blob, srcBlob, strokes) {
  const [a, b] = await Promise.all([blobToImage(blob), blobToImage(srcBlob)]);
  const w = a.naturalWidth, h = a.naturalHeight;
  const draw = (img) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0, w, h); return { c, x, data: x.getImageData(0, 0, w, h) }; };
  const now = draw(a), src = draw(b);
  const removed = refineRestored(now.data.data, src.data.data, strokeMask(strokes, w, h), w, h);
  if (removed <= 0) return { removed };
  now.x.putImageData(now.data, 0, 0);
  return { removed, blob: await canvasBlob(now.c, 'image/png') };
}
bindTool('fix', async () => {
  const u = cur();
  if (!canFix(u) || u.busy || u.queue > 0) return;
  u.queue = 1; activeCtx.refresh();
  el().fix.textContent = 'Wird ausgebessert …';
  try {
    await new Promise((r) => setTimeout(r, 30)); // erst die Anzeige zeichnen, dann rechnen
    const res = await fixRestored(u.orig, u.src, u.fix.strokes);
    if (res.blob) {
      (u.history = u.history || []).push({ orig: u.orig, cut: u.cut, useCut: u.useCut, angle: u.angle, fine: u.fine, erased: u.erased, src: u.src, fix: u.fix });
      u.orig = u.shown = res.blob; u.fix = null;
      toast('Ausgebessert. „Zurück“ macht es rückgängig');
    } else toast(res.removed < 0 ? 'Hier gibt es zu wenig zum Vergleichen. Nimm den Radierer' : 'Hier ist kein Hintergrund zu erkennen');
  } catch (ex) {
    console.error(ex);
    toast('Das Ausbessern hat nicht geklappt');
  }
  u.queue = 0;
  el().fix.textContent = 'Ausbessern';
  if (cur() === u) activeCtx.refresh();
});
// Radierer: „Löschen“ macht Stellen transparent, „Zurückholen“ malt Gelöschtes aus dem Zustand vor dem Radieren wieder ein
let eraseMode = 'erase';
// „Schieben“: ein Finger (oder die Maus) verschiebt das gezoomte Foto, ohne zu radieren; zurück zu Löschen/Zurückholen malt wieder
function syncModeChips() { document.querySelectorAll('.up-mode .chip').forEach((c) => c.classList.toggle('active', c.dataset.mode === (panMode ? 'move' : eraseMode))); }
document.querySelectorAll('.up-mode .chip').forEach((chip) => {
  chip.addEventListener('click', () => {
    if (chip.dataset.mode === 'move') panMode = true;
    else { panMode = false; eraseMode = chip.dataset.mode; }
    syncModeChips();
  });
});
bindTool('erase', async () => {
  const u = cur();
  if (!u || u.busy) return;
  const wasOn = el().erase.classList.contains('on');
  stopDraw();
  if (wasOn) return;
  if (u.pendingBox) { await ensureFull(u); activeCtx.refresh(); }
  const box = el().preview.parentElement;
  const cv = document.createElement('canvas');
  const br = box.getBoundingClientRect();
  cv.width = br.width; cv.height = br.height;
  cv.className = 'up-draw';
  box.appendChild(cv);
  drawCanvas = cv;
  el().erase.classList.add('on');
  el().erase.textContent = 'Fertig';
  el().brushRow.hidden = false;
  el().hint.textContent = 'Male über Stellen, die weg sollen. Mit „Zurückholen“ malst du Gelöschtes wieder ein, „Ausbessern“ nimmt dort den Hintergrund wieder weg. „Zurück“ macht den letzten Schritt rückgängig. Zoomen: zwei Finger oder Mausrad, „Schieben“ verschiebt das Foto mit einem Finger.';
  el().hint.hidden = false;
  el().preview.closest('dialog').classList.add('tooling'); // Foto bleibt oben stehen, während man die Werkzeuge darunter benutzt
  const ctx = cv.getContext('2d');
  let pts = [];
  const pending = []; // Striche, die schon gemalt, aber noch nicht eingerechnet sind: sie bleiben sichtbar
  const pos = (e) => { const r = cv.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top }; };
  const line = (list, width, mode) => {
    ctx.lineWidth = width; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
    ctx.strokeStyle = ctx.fillStyle = mode === 'restore' ? 'rgba(26, 158, 92, .5)' : 'rgba(237, 28, 36, .45)';
    ctx.beginPath();
    list.forEach((q, i) => (i ? ctx.lineTo(q.x, q.y) : ctx.moveTo(q.x, q.y)));
    if (list.length === 1) { ctx.arc(list[0].x, list[0].y, width / 2, 0, Math.PI * 2); ctx.fill(); } else ctx.stroke();
  };
  const paint = () => {
    ctx.clearRect(0, 0, cv.width, cv.height);
    pending.forEach((st) => line(st.pts, st.brush, st.mode));
    if (pts.length) line(pts, +el().brush.value, eraseMode);
  };
  // Einen Strich ins Bild rechnen. Die Striche laufen nacheinander, es geht keiner verloren.
  const apply = async (st) => {
    try {
      const now = u.shown || u.orig;
      // Ausgangsfoto in derselben Drehung wie das Bild: daraus wird alles zurückgeholt, auch Hintergrund und Weggeschnittenes
      const srcNow = u.angle ? await rotateBlob(u.src, u.angle) : u.src;
      {
        const out = await eraseStroke(now, st.pts, st.area, st.brush / st.area.s, st.mode === 'restore' ? srcNow : null);
        (u.history = u.history || []).push({ orig: u.orig, cut: u.cut, useCut: u.useCut, angle: u.angle, fine: u.fine, erased: u.erased, src: u.src, fix: u.fix });
        // Zurückgeholte Striche merken, damit „Ausbessern“ weiß, wo es arbeiten soll
        const kept = u.fix && u.fix.for === now ? u.fix.strokes : [];
        const added = st.mode === 'restore' ? [{ at: st.pts.map((p) => ({ x: (p.x - st.area.x) / st.area.s, y: (p.y - st.area.y) / st.area.s })), width: st.brush / st.area.s }] : [];
        u.fix = kept.length || added.length ? { for: out, strokes: [...kept, ...added] } : null;
        u.src = srcNow;
        u.orig = out; u.cut = null; u.useCut = false; u.angle = 0; u.erased = true;
        u.shown = out; // angle ist 0: die Vorschau zeigt genau dieses Bild, der nächste Strich kann sofort darauf aufbauen
        el().angle.value = 0;
      }
    } catch (ex) {
      console.error(ex);
      toast('Das Radieren hat nicht geklappt');
    }
    pending.splice(pending.indexOf(st), 1);
    u.queue--;
    paint();
    if (cur() === u) activeCtx.refresh();
  };
  cv.onpointerdown = (e) => {
    e.preventDefault();
    pts = [pos(e)];
    try { cv.setPointerCapture(e.pointerId); } catch (err) { /* Zeiger schon weg: dann bricht der Strich einfach ab */ }
    paint();
  };
  cv.onpointermove = (e) => {
    if (!pts.length) return;
    pts.push(pos(e));
    paint();
  };
  cv.onpointerup = () => {
    if (!pts.length) return;
    const st = { pts, brush: +el().brush.value, mode: eraseMode, area: containedRect(el().preview, cv.getBoundingClientRect()) };
    pts = [];
    pending.push(st);
    u.queue = (u.queue || 0) + 1;
    paint();
    activeCtx.refresh();
    u.chain = (u.chain || Promise.resolve()).then(() => apply(st));
  };
  cv.onpointercancel = () => { pts = []; paint(); };
});
bindTool('undo', () => {
  const u = cur();
  if (!u || u.busy || u.queue > 0 || !u.history || !u.history.length) return;
  if (!el().erase.classList.contains('on')) stopDraw(); // beim Radieren darf es direkt weitergehen
  Object.assign(u, u.history.pop());
  el().angle.value = fineOf(u);
  activeCtx.refresh();
});

// Gemeinsamer Teil: Vorschau und Zustand der Werkzeug-Knöpfe
function renderTools(u, c = activeCtx) {
  updatePreview(u, c);
  const e = c.el;
  const locked = u.busy || u.queue > 0; // beim Einrechnen von Strichen nichts anderes anfassen
  e.remove.disabled = locked || (!!u.cleared && !u.weak);
  e.draw.disabled = locked;
  e.erase.disabled = locked;
  e.fix.disabled = locked || !canFix(u);
  e.undo.hidden = !(u.history && u.history.length);
  e.undo.disabled = locked;
  e.remove.textContent = u.busy ? (u.status || 'Hintergrund wird entfernt …') : u.weak ? 'Nochmal genauer freistellen' : u.cleared ? 'Hintergrund ist entfernt' : u.failed ? 'Erneut versuchen' : 'Hintergrund entfernen';
  e.preview.parentElement.classList.toggle('busy', u.busy);
}
function refreshUpload() {
  const u = upCur;
  if (!u) return;
  renderTools(u, ctxUp);
  $('upRemove').hidden = !!u.cleared && !u.weak && !u.busy; // beim Hinzufügen läuft das von selbst
  const locked = u.busy || u.queue > 0;
  $('upAdd').disabled = locked || !u.cleared || !!u.loading || !!u.saving;
  $('upSkip').disabled = !!u.saving;
  $('upBgNote').textContent = u.cleared ? ''
    : u.busy ? 'Der Hintergrund vom Titelbild wird entfernt. Das gehört bei JAWNZ immer dazu.'
      : 'Ohne Freistellen kann das Teil nicht hinzugefügt werden.';
  const idle = !locked && !u.saving;
  // Verschieben geht immer (außer beim Speichern); nur das Titelbild wechselt erst, wenn sein Hintergrund fertig entfernt ist
  photoRow($('upPhotos'), [
    { blob: u.useCut ? u.cut : u.orig, label: 'Titelbild', on: true, drag: idle && u.extras.length > 0 },
    ...u.extras.map((blob, i) => ({
      blob,
      remove: idle ? () => { u.extras.splice(i, 1); refreshUpload(); } : null,
      drag: !u.saving,
    })),
  ], u.extras.length < MAX_EXTRAS && !u.saving ? () => $('fileInput').click() : null, (from, to) => {
    if (upCur !== u) return;
    const busy = u.busy || u.queue > 0;
    if (busy && to === 0 && from !== 0) { to = 1; toast('Titelbild wechseln geht, sobald der Hintergrund entfernt ist'); }
    if (from !== to && moveUpPhoto(u, from, to)) { stopDraw(); activeCtx = ctxUp; $('upAngle').value = 0; doRemoveBg(ctxUp); }
    refreshUpload();
  });
}
// Hintergrund vom Titelbild entfernen. Zurücknehmen kann man das nicht; zu viel Entferntes holt der Radierer zurück.
async function doRemoveBg(c = activeCtx) {
  const u = c.cur();
  if (!u || u.busy || u.queue > 0) return;
  if (c === activeCtx) stopDraw();
  u.busy = true; u.failed = false;
  u.status = window.webkit?.messageHandlers?.jawnzCut ? 'Hintergrund wird entfernt …' : 'KI-Modell wird geladen … (einmalig, kann etwas dauern)';
  c.refresh();
  uploadStep('Freistellen');
  try {
    await ensureFull(u);
    const cut = await removeBackground(u.orig, (phase, frac) => {
      u.status = phase === 'download'
        ? `KI-Modell wird geladen … ${Math.round(frac * 100)} % (einmalig)`
        : 'Hintergrund wird entfernt …';
      if (c.cur() === u) c.el.remove.textContent = u.status;
    }, false); // ohne Zuschnitt: bleibt deckungsgleich mit dem Ausgangsfoto
    u.cut = cut; u.useCut = true; u.cleared = true; u.weak = !!cut.simple; u.shown = null;
    u.history = []; u.fix = null; // „Zurück“ führt nie wieder zum Foto mit Hintergrund
    if (c === activeCtx) setZoom(1); // das freigestellte Foto immer ganz zeigen
    if (cut.simple) toast('KI nicht erreichbar, einfache Methode benutzt. Du kannst es gleich nochmal versuchen');
  } catch (e) {
    console.error(e);
    u.failed = true;
    toast(u.cleared ? 'Hintergrund konnte nicht entfernt werden' : 'Hintergrund nicht erkannt. Versuch es mit Internet nochmal oder nimm ein Foto vor ruhigem Hintergrund');
  }
  uploadStep(null);
  u.busy = false; u.status = null;
  if (c.cur() === u) c.refresh();
}
bindTool('remove', () => doRemoveBg());
// Die Erklärungen zu den Fotos stehen hinter dem „?“ (beim Hinzufügen und beim Bearbeiten)
for (const p of ['up', 'it']) $(p + 'PhotoHelp').onclick = () => {
  const tip = $(p + 'PhotoTip');
  tip.hidden = !tip.hidden;
  $(p + 'PhotoHelp').setAttribute('aria-expanded', String(!tip.hidden));
};
// Marke, Größe und Zustand sind bei Teilen Pflicht; Sichtbarkeit ist vorausgewählt „Öffentlich“
function upPriceValue() {
  const raw = $('upPrice').value.trim().replace(',', '.');
  if (!raw) return undefined;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.round(n * 100) / 100 : undefined;
}
function upItemDetails() {
  const need = [['upBrand', 'die Marke'], ['upSize', 'die Größe'], ['upCond', 'den Zustand']].find(([id]) => !$(id).value.trim());
  if (need) { toast('Bitte gib ' + need[1] + ' an'); $(need[0]).focus(); return null; }
  const sale = $('upVis').value === 'sale'; // Preis und Versand zählen nur beim Verkauf
  const raw = sale ? $('upPrice').value.trim().replace(',', '.') : '';
  if (raw && !(Number.isFinite(Number(raw)) && Number(raw) >= 0 && Number(raw) <= PRICE_MAX)) { toast('Der Preis sieht nicht richtig aus'); $('upPrice').focus(); return null; }
  const ship = sale ? $('upShipping').value.trim().replace(',', '.') : '';
  if (ship && !(Number.isFinite(Number(ship)) && Number(ship) >= 0 && Number(ship) <= SHIPPING_MAX)) { toast('Der Versandpreis sieht nicht richtig aus (höchstens 100 €)'); $('upShipping').focus(); return null; }
  return cleanDetails({ brand: $('upBrand').value, size: upSizeValue(), cond: $('upCond').value, color: $('upColor').value, hex: pickedShade($('upColor')), pick: !!pickedShade($('upColor')), vis: $('upVis').value, price: sale ? upPriceValue() : undefined, shipping: ship ? Math.round(Number(ship) * 100) / 100 : undefined }, 'items');
}
$('upAdd').addEventListener('click', async () => {
  const u = upCur;
  if (!u || u.busy || u.queue > 0 || u.loading || u.saving) return;
  if (!u.cleared) return toast('Erst muss der Hintergrund vom Titelbild entfernt sein');
  const coll = upColl();
  const det = upItemDetails();
  if (!det) return;
  u.saving = true; refreshUpload();
  uploadStep('Speichern');
  try {
    const res = await upResult(u);
    // Erst jetzt, nach dem Freistellen, platzsparend umwandeln
    const rec = {
      id: uid(), name: $('upName').value.trim() || 'Neues Teil', category: $('uploadCategory').value,
      blob: await toStore(res.blob), created: Date.now(),
    };
    if (res.source) { rec.source = await toStore(res.source); rec.srcBox = res.srcBox; }
    if (u.extras.length) {
      rec.extras = [];
      for (const x of u.extras) rec.extras.push(await toStore(x)); // nacheinander, schont den Speicher
    }
    Object.assign(rec, det);
    const nt = $('upNote').value.trim();
    if (nt) rec.note = nt;
    if (!rec.color) applyColor(rec, await detectColor(rec.blob, res.source, res.srcBox)); // von Hand gewählte Farbe hat Vorrang
    await dbPut(coll.store, rec);
    coll.list.push(rec);
    uploadStep(null);
    endUpload();
    toast('Teil hinzugefügt');
    leaveAddPage();
  } catch (e) {
    console.error(e);
    toast('Das Speichern hat nicht geklappt');
    uploadStep(null);
    u.saving = false;
    if (upCur === u) refreshUpload();
  }
});
$('upSkip').addEventListener('click', () => endUpload());
upDlg.addEventListener('cancel', (e) => { if (upCur && upCur.saving) e.preventDefault(); });
upDlg.addEventListener('close', () => endUpload()); // Esc oder X: verwerfen
$('addBack').addEventListener('click', () => { if (upDlg.open && !(upCur && upCur.saving)) upDlg.close(); }); // X verwirft das angefangene Teil
$('fileInput').addEventListener('change', (e) => { addFiles(e.target.files); e.target.value = ''; });
const dz = $('dropzone');
['dragenter', 'dragover'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.add('over'); }));
['dragleave', 'drop'].forEach((ev) => dz.addEventListener(ev, (e) => { e.preventDefault(); dz.classList.remove('over'); }));
dz.addEventListener('drop', (e) => addFiles(e.dataTransfer.files));

// Steht die Marke im Namen, wird sie beim Feld „Marke“ vorgeschlagen (genau ein Vorschlag, Tippen übernimmt ihn)
{
  const hint = document.createElement('button');
  hint.type = 'button'; hint.className = 'brand-hint'; hint.hidden = true;
  $('upBrand').after(hint);
  const refresh = () => {
    const b = brandInName($('upName').value, items.map((r) => r.brand));
    const show = b && !$('upBrand').value.trim();
    hint.hidden = !show;
    if (show) { hint.textContent = 'Vorschlag: ' + b; hint.dataset.brand = b; }
  };
  hint.addEventListener('click', () => { $('upBrand').value = hint.dataset.brand; hint.hidden = true; });
  $('upName').addEventListener('input', refresh);
  $('upBrand').addEventListener('input', refresh);
  new MutationObserver(refresh).observe($('uploadDialog'), { attributes: true, attributeFilter: ['open'] });
  window.refreshBrandHint = refresh; // wird beim Laden eines neuen Fotos aufgerufen
}
