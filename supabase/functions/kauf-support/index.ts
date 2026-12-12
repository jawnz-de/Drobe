// Erstattung eines Kaufs durch den Support (Migration 0089). Nur für Admins, aufgerufen aus der Verwaltung mit
// { kauf, grund, wiederVerkaufen }. „Verify JWT“ aus, die Funktion prüft die Anmeldung selbst.
// Der Käufer bekommt den ganzen Betrag zurück (auch Gebühren), Preis + Versand werden vom Konto des Verkäufers
// zurückgeholt (reverse_transfer). Geht nur, solange das Geld noch nicht freigegeben ist.
// Geheimnisse: STRIPE_SECRET_KEY (STRIPE_LIVE=ja nur für Echtgeld).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });
const eur = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405);
  const key = Deno.env.get('STRIPE_SECRET_KEY') || '';
  if (!/^(sk|rk)_(test|live)_/.test(key)) return json({ error: 'STRIPE_SECRET_KEY fehlt' }, 500);
  const livemode = /^(sk|rk)_live_/.test(key);
  if (livemode && Deno.env.get('STRIPE_LIVE') !== 'ja') return json({ error: 'Echtgeld ist noch nicht freigegeben' }, 403);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = token ? await db.auth.getUser(token) : { data: null };
  const user = who && who.user;
  if (!user) return json({ error: 'Nicht angemeldet' }, 401);
  const { data: admin } = await db.from('user_role').select('user_id').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
  if (!admin) return json({ error: 'Kein Zugriff' }, 403);

  let body: any = {};
  try { body = (await req.json()) || {}; } catch (_e) { /* leer */ }
  const id = String(body.kauf || '');
  if (!/^[0-9a-f-]{36}$/.test(id)) return json({ error: 'Kauf fehlt' }, 400);
  const grund = String(body.grund || '').trim().slice(0, 200);

  const { data: k } = await db.from('kauf').select('*').eq('id', id).maybeSingle();
  if (!k || !k.payment_intent || k.livemode !== livemode) return json({ error: 'Kauf nicht gefunden' }, 404);
  // „erstattet“ ohne Zeitpunkt: ein früherer Versuch blieb hängen, derselbe Schlüssel erstattet nicht doppelt
  const haengt = k.status === 'erstattet' && !k.refunded_at;
  if (!haengt && !['bezahlt', 'versendet', 'zugestellt'].includes(k.status)) return json({ error: 'Das Geld ist schon freigegeben oder erstattet' }, 409);
  if (!haengt) {
    // Erst sperren, damit die automatische Freigabe nicht dazwischenkommt
    const { data: neu } = await db.from('kauf').update({ status: 'erstattet', updated_at: new Date().toISOString() })
      .eq('id', id).eq('status', k.status).select('id');
    if (!neu || !neu.length) return json({ error: 'Der Kauf hat sich gerade geändert, bitte neu laden' }, 409);
  }

  const res = await fetch('https://api.stripe.com/v1/refunds', {
    method: 'POST',
    headers: { authorization: 'Bearer ' + key, 'content-type': 'application/x-www-form-urlencoded', 'idempotency-key': 'jawnz-erstattung-' + id },
    body: new URLSearchParams({ payment_intent: k.payment_intent, reverse_transfer: 'true', 'metadata[kauf]': id }),
  });
  const data = await res.json();
  if (!res.ok && data?.error?.code !== 'charge_already_refunded') {
    if (!haengt) await db.from('kauf').update({ status: k.status }).eq('id', id);
    console.log('kauf-support', data?.error?.message);
    return json({ error: data?.error?.message || 'Stripe ' + res.status }, 502);
  }

  const jetzt = new Date().toISOString();
  await db.from('kauf').update({ refunded_at: jetzt, updated_at: jetzt }).eq('id', id);
  // Der Verkauf ist damit rückgängig; das Teil geht nur auf Wunsch wieder in den Verkauf
  if (k.offer_id) await db.from('offer').update({ status: 'withdrawn', decided_at: jetzt }).eq('id', k.offer_id).eq('status', 'accepted');
  if (body.wiederVerkaufen === true && k.listing_id) await db.from('listing').update({ status: 'active', updated_at: jetzt }).eq('id', k.listing_id).eq('status', 'sold');
  if (k.thread_id && k.seller) {
    await db.from('message').insert({ thread_id: k.thread_id, sender: k.seller, kind: 'system',
      body: `Das JAWNZ-Team hat entschieden: Der Käufer bekommt ${eur(k.total_cents)} zurück. Je nach Bank dauert das ein paar Tage.` });
  }
  await db.from('reports').update({ resolved_at: jetzt, outcome: 'done' }).is('resolved_at', null).like('note', `%(Kauf ${id})%`);
  const { data: prof } = await db.from('profiles').select('username').eq('user_id', k.buyer).maybeSingle();
  await db.from('admin_log').insert({ admin_id: user.id, action: 'erstattet', target: prof?.username ?? null,
    detail: `Kauf ${id.slice(0, 8)} · ${eur(k.total_cents)}${grund ? ' · ' + grund : ''}`.slice(0, 300) });
  return json({ ok: true });
});
