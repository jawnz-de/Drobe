// Link-Vorschau für WhatsApp & Co.: kurze, schöne Adressen für öffentliche Teile, Outfits und Profile.
//   jawnz.de/items/<name>/<id>   jawnz.de/outfits/<name>/<id>   jawnz.de/@<name>
// Vorschau-Programme lesen die Meta-Angaben (Bild, Titel, Zeile darunter); Menschen werden sofort in die App geleitet.
// Es kommt nur etwas, was die Datenbank öffentlich herausgibt (public_profile, public_outfit); private Teile gibt es hier nie.
// Alle anderen Adressen liefert Cloudflare wie bisher als Dateien aus (assets).

const SB = 'https://elffmxtoxvygziiztjhd.supabase.co';
const KEY = 'sb_publishable_3goVqjFm8wKraIugwDH5pw_QZGH23tM'; // öffentlicher Schlüssel, derselbe wie in cloud.js
const SITE = 'https://jawnz.de';
const NAME = /^[a-z0-9._-]{3,20}$/i;
const ID = /^[A-Za-z0-9_-]{1,80}$/;

const esc = (s) => String(s == null ? '' : s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const cut = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s);

async function rpc(fn, args) {
  const r = await fetch(`${SB}/rest/v1/rpc/${fn}`, {
    method: 'POST',
    headers: { apikey: KEY, authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (!r.ok) return null;
  return r.json();
}

// Größe wie in der Vorlage: reine Zahl heißt „EU 43“, sonst bleibt sie (S, M, L …)
const sizeText = (s) => (s ? (/^\d+([.,]\d+)?$/.test(String(s).trim()) ? 'EU ' + String(s).trim() : String(s).trim()) : '');
const priceText = (n) => (Number.isFinite(n) && n > 0 ? n.toLocaleString('de-DE', { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 }) + ' €' : '');
const itemTitle = (it) => {
  const b = (it.brand || '').trim(), n = (it.name || '').trim();
  return (b && !n.toLowerCase().startsWith(b.toLowerCase()) ? b + ' ' + n : n || b || 'Teil').trim();
};

function html({ title, desc, image, path, hash, size = 1200, height = size }) {
  const url = SITE + path;
  const go = '/#' + hash;
  return `<!doctype html>
<html lang="de"><head><meta charset="utf-8">
<title>${esc(title)}</title>
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="description" content="${esc(desc)}">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="JAWNZ">
<meta property="og:locale" content="de_DE">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(desc)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(image)}">
<meta property="og:image:width" content="${size}">
<meta property="og:image:height" content="${height}">
<meta name="twitter:card" content="summary">
<meta name="twitter:title" content="${esc(title)}">
<meta name="twitter:description" content="${esc(desc)}">
<meta name="twitter:image" content="${esc(image)}">
<noscript><meta http-equiv="refresh" content="0;url=${esc(go)}"></noscript>
<script>location.replace(${JSON.stringify(go).replace(/</g, '\\u003c')})</script>
</head><body><a href="${esc(go)}">JAWNZ öffnen</a></body></html>`;
}

const htmlResponse = (body) => new Response(body, { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'public, max-age=300' } });

async function itemPage(user, id) {
  const data = await rpc('public_profile', { p_username: user });
  const it = data && (data.items || []).find((x) => x.id === id);
  if (!it) return null;
  const sale = it.vis === 'sale' ? priceText(Number(it.price)) : '';
  // Beschreibung in WhatsApp: Marke, Preis (nur bei Teilen zum Verkauf), Größe, Zustand
  const desc = [(it.brand || '').trim(), sale, sizeText(it.size), it.cond].filter(Boolean).join(' · ') || 'Auf JAWNZ ansehen';
  return htmlResponse(html({
    title: cut(itemTitle(it), 70) + ' | JAWNZ',
    desc,
    image: `${SITE}/og/i/${encodeURIComponent(data.username)}/${encodeURIComponent(id)}.jpg?v=2`,
    path: `/items/${data.username}/${id}`,
    hash: `/i/${data.username}/${id}`,
  }));
}

async function outfitPage(user, id) {
  const o = await rpc('public_outfit', { p_username: user, p_id: id });
  if (!o) return null;
  const items = o.items || [];
  const list = items.map(itemTitle).filter(Boolean).join(', ');
  const n = o.total || items.length;
  return htmlResponse(html({
    title: cut(`${o.name || 'Outfit'} · Outfit von @${o.username}`, 70) + ' | JAWNZ',
    desc: cut(n ? `${n} ${n === 1 ? 'Piece' : 'Pieces'}${list ? ': ' + list : ''}` : 'Outfit auf JAWNZ', 200),
    image: `${SITE}/og/o/${encodeURIComponent(o.username)}/${encodeURIComponent(id)}.jpg?v=4`,
    path: `/outfits/${o.username}/${id}`,
    hash: `/o/${o.username}/${id}`,
  }));
}

async function profilePage(user) {
  const d = await rpc('public_profile', { p_username: user });
  if (!d) return null;
  const items = d.items || [], outfits = d.outfits || [];
  const sale = items.filter((x) => x.vis === 'sale').length;
  const parts = [`${items.length} ${items.length === 1 ? 'Piece' : 'Pieces'}`];
  if (sale) parts.push(`${sale} zu verkaufen`);
  if (d.city) parts.push(d.city);
  return htmlResponse(html({
    title: `@${d.username} | JAWNZ`,
    desc: parts.join(' · '),
    image: `${SITE}/og/u/${encodeURIComponent(d.username)}.jpg?v=3`,
    path: `/@${d.username}`,
    hash: `/u/${d.username}`,
    size: 180, // klein wie die Vorschau von jawnz.de: unter 300 Pixeln zeigt WhatsApp nur das kleine Bild neben dem Text
  }));
}

// Bild aus dem privaten Speicher holen (nur Pfade, die die Datenbank selbst als öffentlich genannt hat)
async function storageImage(path) {
  const s = await fetch(`${SB}/storage/v1/object/sign/images/${path}`, {
    method: 'POST',
    headers: { apikey: KEY, authorization: 'Bearer ' + KEY, 'content-type': 'application/json' },
    body: JSON.stringify({ expiresIn: 120 }),
  });
  if (!s.ok) return null;
  const j = await s.json();
  if (!j.signedURL) return null;
  const r = await fetch(`${SB}/storage/v1${j.signedURL}`);
  return r.ok ? r : null;
}

// Teile quadratisch auf hellem Grund (1200 × 1200), Profilbilder gefüllt und klein (180 × 180), Outfits ganz und quadratisch, der Rand in ihrer
// Hintergrundfarbe (sonst füllt WhatsApp die Seiten neben dem Hochformat grau);
// ohne Bild-Dienst oder bei Fehler das Original
async function asCard(env, resp, size = 1200, fit = 'pad', background = '#f1f1f1') {
  const headers = { 'content-type': 'image/jpeg', 'cache-control': 'public, max-age=3600' };
  if (env.IMAGES) {
    try {
      const out = await env.IMAGES.input(resp.clone().body).transform({ width: size, height: size, fit, background }).output({ format: 'image/jpeg', quality: 85 });
      return new Response(out.image(), { headers });
    } catch (e) { /* Original ausliefern */ }
  }
  return new Response(resp.body, { headers: { ...headers, 'content-type': resp.headers.get('content-type') || 'image/jpeg' } });
}

async function logo(env, req) {
  return env.ASSETS.fetch(new Request(new URL('/icons/icon-512.png', req.url)));
}

async function ogImage(env, req, kind, user, id) {
  if (kind === 'u') {
    const av = await rpc('profile_avatar', { p_username: user });
    const m = typeof av === 'string' && /^data:image\/jpeg;base64,([A-Za-z0-9+/=]+)$/.exec(av);
    if (m) {
      const bin = Uint8Array.from(atob(m[1]), (c) => c.charCodeAt(0));
      return asCard(env, new Response(bin, { headers: { 'content-type': 'image/jpeg' } }), 180, 'cover');
    }
    return env.ASSETS.fetch(new Request(new URL('/icons/apple-touch-icon.png', req.url))); // kein (oder animiertes) Profilbild: kleines Zeichen
  }
  let path = null, bg = '#ffffff';
  if (kind === 'i') {
    const d = await rpc('public_profile', { p_username: user });
    const it = d && (d.items || []).find((x) => x.id === id);
    path = it && it.path;
  } else {
    const o = await rpc('public_outfit', { p_username: user, p_id: id });
    path = o && o.path;
    if (o && /^#[0-9a-f]{6}$/i.test(o.bg)) bg = o.bg; // Hintergrundfarbe des Outfits (Migration 0106), sonst Weiß
  }
  if (!path) return null;
  const img = await storageImage(path);
  if (!img) return logo(env, req);
  return kind === 'o' ? asCard(env, img, 1200, 'pad', bg) : asCard(env, img);
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const p = decodeURIComponent(url.pathname);
    let m;
    try {
      let res = null;
      if ((m = /^\/og\/(i|o)\/([^/]+)\/([^/]+)\.jpg$/.exec(p)) && NAME.test(m[2]) && ID.test(m[3])) {
        const cache = caches.default, key = new Request(url.origin + url.pathname + url.search);
        const hit = await cache.match(key);
        if (hit) return hit;
        res = await ogImage(env, req, m[1], m[2], m[3]);
        if (res && res.status === 200) ctx.waitUntil(cache.put(key, res.clone()));
      } else if ((m = /^\/og\/u\/([^/]+)\.jpg$/.exec(p)) && NAME.test(m[1])) res = await ogImage(env, req, 'u', m[1]);
      else if ((m = /^\/items\/([^/]+)\/([^/]+)\/?$/.exec(p)) && NAME.test(m[1]) && ID.test(m[2])) res = await itemPage(m[1], m[2]);
      else if ((m = /^\/outfits\/([^/]+)\/([^/]+)\/?$/.exec(p)) && NAME.test(m[1]) && ID.test(m[2])) res = await outfitPage(m[1], m[2]);
      else if ((m = /^\/@([^/]+)\/?$/.exec(p)) && NAME.test(m[1])) res = await profilePage(m[1]);
      // nicht gefunden, privat oder Fehler: einfach die App öffnen
      return res || Response.redirect(SITE + '/', 302);
    } catch (e) {
      return Response.redirect(SITE + '/', 302);
    }
  },
};
