// Offline-Cache, 1500 Byte
const C = 'drobe-v561', KI = 'jawnz-ki2', S = self;
const F = [...'errors i18n colors begriffe profile cloud schatten core details comments imaging feed closet search upload item outfits saved settings start'.split(' ').map((n) => n + '.js'),
  ...'./ index.html hilfe.html style.css vendor/supabase.js manifest.webmanifest'.split(' ')];
const L = F.map((f) => new URL(f, location).href), open = (n = C) => caches.open(n);
S.oninstall = (e) => e.waitUntil(open().then((c) => c.addAll(F.map((f) => new Request(f, { cache: 'no-cache' })))).then(() => S.skipWaiting()));
S.onactivate = (e) => e.waitUntil(caches.keys()
  .then((l) => Promise.all(l.map((k) => k === C || k === KI || caches.delete(k))))
  .then(() => S.clients.claim()));
S.onfetch = (e) => {
  const q = e.request, u = q.url, hit = () => caches.match(q), o = location.origin + '/';
  if (q.method !== 'GET') return;
  const net = (n, i) => fetch(q, i).then((r) => {
    const x = r.clone();
    if (r.ok) open(n).then((c) => c.put(q, x)).catch(() => {});
    return r;
  });
  const up = () => net(C, { cache: 'no-cache' }).catch(() => hit().then((h) => h || caches.match('index.html')));
  if (u.includes('/vendor/ai/')) e.respondWith(hit().then((h) => h || net(KI)));
  // Sofort aus dem Speicher
  else if (L.includes(u) && q.cache !== 'no-store')
    e.respondWith(open().then((c) => c.match(q)).then((h) => (h && !h.redirected ? h : up())));
  else if (u.startsWith(o)) e.respondWith(up());
};
//-------
