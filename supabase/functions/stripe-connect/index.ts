// Bezahlen mit Stripe, Etappe 1 (Migration 0082): Verkäufer richten ihre Auszahlungen ein.
// Die App ruft die Funktion mit dem Anmelde-Token des Nutzers auf und schickt { action }. Verify JWT ist aus, die Funktion prüft das Token selbst:
//   status    : Stand des Stripe-Kontos frisch von Stripe holen und in stripe_konto speichern
//   link      : Konto anlegen, falls es noch keins gibt, und den Link zur Einrichtung bei Stripe liefern
//   dashboard : Link zur Stripe-Übersicht (Express) für fertig eingerichtete Konten
//
// Aufbau, so wie mit Finn entschieden (Gedächtnis „Bezahlen mit Stripe“):
//   Express-Konto, Stripe nimmt seine Gebühr pro Verkauf beim Verkäufer (fees payer = account, keine Monatsgebühr für JAWNZ),
//   Stripe trägt Verluste (losses = stripe), Auszahlungen stehen auf „manuell“: JAWNZ gibt das Geld erst nach Zustellung + 2 Tagen frei.
//
// Geheimnis (Edge Functions → Secrets): STRIPE_SECRET_KEY. Ein Live-Schlüssel (sk_live_…) wird nur benutzt,
// wenn zusätzlich STRIPE_LIVE=ja gesetzt ist. So kann niemand aus Versehen mit echtem Geld starten.
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

// Stripe erwartet Formulardaten mit Klammern für verschachtelte Felder: controller[fees][payer]=account
function form(obj: Record<string, unknown>, prefix = '', out = new URLSearchParams()) {
  for (const [k, v] of Object.entries(obj)) {
    if (v === undefined || v === null) continue;
    const key = prefix ? `${prefix}[${k}]` : k;
    if (typeof v === 'object') form(v as Record<string, unknown>, key, out);
    else out.append(key, String(v));
  }
  return out;
}

async function stripe(path: string, body?: Record<string, unknown>, idem?: string, account?: string) {
  const headers: Record<string, string> = { authorization: 'Bearer ' + Deno.env.get('STRIPE_SECRET_KEY') };
  if (body) headers['content-type'] = 'application/x-www-form-urlencoded';
  if (idem) headers['idempotency-key'] = idem;
  if (account) headers['stripe-account'] = account;
  const res = await fetch('https://api.stripe.com/v1/' + path, { method: body ? 'POST' : 'GET', headers, body: body ? form(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Stripe ' + res.status);
  return data;
}

// Konten und Einrichtungs-Links laufen über Accounts v2 (JSON). Stripe nimmt neue Plattformen über v1 nicht mehr an.
const V2_VERSION = '2026-11-18.endive';
async function stripeV2(path: string, body?: Record<string, unknown>, idem?: string) {
  const headers: Record<string, string> = { authorization: 'Bearer ' + Deno.env.get('STRIPE_SECRET_KEY'), 'stripe-version': V2_VERSION };
  if (body) headers['content-type'] = 'application/json';
  if (idem) headers['idempotency-key'] = idem;
  const res = await fetch('https://api.stripe.com/v2/' + path, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
  const data = await res.json();
  if (!res.ok) throw new Error((data && data.error && data.error.message) || 'Stripe ' + res.status);
  return data;
}
const INCLUDE = ['configuration.merchant', 'requirements', 'defaults'];

// Zurück in die App: auf jawnz.de, beim Testen am Computer auf die lokale Vorschau
function baseUrl(req: Request) {
  const o = req.headers.get('origin') || '';
  return /^http:\/\/localhost(:\d+)?$/.test(o) || o === 'https://jawnz.de' ? o + '/' : 'https://jawnz.de/';
}

// Kurzer Stand für die App, gleichzeitig das, was in stripe_konto gespeichert wird (Account v2)
const stand = (a: any) => {
  const caps = (a.configuration && a.configuration.merchant && a.configuration.merchant.capabilities) || {};
  const active = (c: any) => !!(c && c.status === 'active');
  const offen = ((a.requirements && a.requirements.entries) || [])
    .filter((e: any) => e.minimum_deadline && ['currently_due', 'past_due'].includes(e.minimum_deadline.status)
      && (e.awaiting_action_from || 'user') === 'user').length;
  const charges = active(caps.card_payments);
  const payouts = caps.stripe_balance && caps.stripe_balance.payouts ? active(caps.stripe_balance.payouts) : charges;
  return { details_submitted: offen === 0, charges_enabled: charges, payouts_enabled: payouts, faellig: offen };
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405);
  const key = Deno.env.get('STRIPE_SECRET_KEY') || '';
  if (!/^(sk|rk)_(test|live)_/.test(key)) return json({ error: 'STRIPE_SECRET_KEY fehlt' }, 500);
  const livemode = /^(sk|rk)_live_/.test(key);
  if (livemode && Deno.env.get('STRIPE_LIVE') !== 'ja') return json({ error: 'Echtgeld ist noch nicht freigegeben' }, 403);

  // Wer ruft an? Das Anmelde-Token prüft der Auth-Dienst. Verify JWT ist abgeschaltet, die Prüfung passiert hier.
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = token ? await db.auth.getUser(token) : { data: null };
  const user = who && who.user;
  if (!user) return json({ error: 'Nicht angemeldet' }, 401);
  // Wie stripe_konto_status → sichtbar (Migration 0082): solange Bezahlen getestet wird, nur Admins
  const { data: admin } = await db.from('user_role').select('user_id').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
  if (!admin) return json({ error: 'Noch nicht freigeschaltet' }, 403);

  let action = 'status';
  try { action = String((await req.json()).action || 'status'); } catch (_e) { /* ohne Inhalt: Stand */ }

  const { data: row } = await db.from('stripe_konto').select('account_id, livemode').eq('user_id', user.id).maybeSingle();
  // Ein Testkonto passt nicht zu einem Live-Schlüssel (und umgekehrt): dann wird es wie „kein Konto“ behandelt
  let accountId: string | null = row && row.livemode === livemode ? row.account_id : null;

  const save = async (a: any) => {
    const s = stand(a);
    await db.from('stripe_konto').upsert({ user_id: user.id, account_id: a.id, livemode, ...s, updated_at: new Date().toISOString() });
    return s;
  };

  try {
    if (action === 'status') {
      if (!accountId) return json({ konto: false });
      return json({ konto: true, ...(await save(await stripeV2('core/accounts/' + accountId + '?' + INCLUDE.map((i) => 'include=' + i).join('&')))) });
    }

    if (action === 'link') {
      if (!accountId) {
        const { data: prof } = await db.from('profiles').select('username').eq('user_id', user.id).maybeSingle();
        const a = await stripeV2('core/accounts', {
          contact_email: user.email,
          display_name: prof && prof.username ? prof.username : undefined,
          dashboard: 'express',
          identity: { country: 'de', entity_type: 'individual' },
          defaults: {
            currency: 'eur',
            locales: ['de-DE'],
            responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
            profile: {
              business_url: prof && prof.username ? 'https://jawnz.de/#/u/' + encodeURIComponent(prof.username) : 'https://jawnz.de/',
              product_description: 'Privatverkauf gebrauchter Kleidung über JAWNZ',
            },
          },
          configuration: { merchant: { mcc: '5931', capabilities: { card_payments: { requested: true } } } }, // 5931: Gebrauchtwaren
          metadata: { jawnz_user: user.id },
          include: INCLUDE,
        }, `jawnz-konto-v2-${user.id}-${livemode ? 'live' : 'test'}`);
        await save(a);
        accountId = a.id;
      }
      // Auszahlungen auf „manuell“: JAWNZ gibt das Geld erst nach Zustellung + 2 Tagen frei.
      // Bei jedem Einrichtungs-Link nochmal gesetzt, damit es auch nach einem abgebrochenen ersten Versuch sicher stimmt.
      await stripe('balance_settings', { payments: { payouts: { schedule: { interval: 'manual' } } } }, undefined, accountId!);
      const base = baseUrl(req);
      const l = await stripeV2('core/account_links', {
        account: accountId,
        use_case: {
          type: 'account_onboarding',
          account_onboarding: {
            refresh_url: base + '?auszahlung=neu',
            return_url: base + '?auszahlung=zurueck',
          },
        },
      });
      return json({ url: l.url });
    }

    if (action === 'dashboard') {
      if (!accountId) return json({ error: 'Kein Konto' }, 400);
      // Accounts v2: Dashboard-Link über account_links. Klappt das nicht, der alte Weg über login_links.
      const base = baseUrl(req);
      let url = '';
      try {
        url = (await stripeV2('core/account_links', {
          account: accountId,
          use_case: { type: 'account_dashboard', account_dashboard: { refresh_url: base + '?auszahlung=uebersicht' } },
        })).url;
      } catch (e) {
        console.log('stripe-connect dashboard v2', (e as Error).message);
        url = (await stripe('accounts/' + accountId + '/login_links', {})).url;
      }
      return json({ url });
    }

    return json({ error: 'Unbekannte Aktion' }, 400);
  } catch (e) {
    console.log('stripe-connect', action, (e as Error).message);
    return json({ error: (e as Error).message }, 502);
  }
});
