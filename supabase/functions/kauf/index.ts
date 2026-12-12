// Bezahlen mit Stripe, Etappe 2 Schritt 1 (Migration 0083): Der Käufer bezahlt ein angenommenes Angebot in der App.
// Die App ruft die Funktion mit dem Anmelde-Token des Käufers auf und schickt { action, offer, … }. Verify JWT aus, die Funktion prüft selbst.
//   vorschau   : alles für den Checkout (Teil, Preis, Versand, Käuferschutz, Gesamt, letzte Lieferadresse, Stripe-Schlüssel)
//   zahlen     : { adresse } legt den Kauf an und eine Zahlung (PaymentIntent) direkt auf dem Stripe-Konto des Verkäufers (Direct Charge).
//                JAWNZ bekommt als application fee den Käuferschutz minus die geschätzte Stripe-Gebühr, der Verkäufer Preis + Versand.
//   bestaetigen: fragt Stripe, ob bezahlt ist. Wenn ja: Kauf „bezahlt“, Teil verkauft, andere offene Angebote abgelehnt, Nachricht im Chat.
// Das Geld bleibt beim Verkäufer bei Stripe liegen (Auszahlungen „manuell“) bis zur Freigabe (Schritt 2).
//
// Geheimnisse wie bei stripe-connect: STRIPE_SECRET_KEY, STRIPE_PUBLISHABLE_KEY (STRIPE_LIVE=ja nur für Echtgeld).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type',
  'access-control-allow-methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...CORS, 'content-type': 'application/json' } });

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

// Käuferschutz laut Business-Plan: 2,8 % des Artikelpreises + 0,72 €, mindestens 1 € (Versand zählt nicht mit)
const schutz = (preis: number) => Math.max(100, Math.round(preis * 0.028) + 72);
// Stripe nimmt seine Gebühr beim Verkäufer (fees_collector = stripe). Damit der Verkäufer trotzdem Preis + Versand bekommt,
// trägt JAWNZ sie aus dem Käuferschutz. Schätzung für Karten aus dem EWR (1,5 % + 0,25 €); andere Karten kosten etwas mehr.
const stripeGebuehr = (gesamt: number) => Math.round(gesamt * 0.015) + 25;

type Adresse = { name: string; strasse: string; plz: string; ort: string };
function adressePruefen(raw: any): Adresse | string {
  if (!raw || typeof raw !== 'object') return 'Adresse fehlt';
  const t = (k: string, max = 100) => String(raw[k] ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  const a = { name: t('name'), strasse: t('strasse', 200), plz: t('plz', 5), ort: t('ort') };
  if (!a.name) return 'Name fehlt';
  if (!a.strasse || !a.ort || !/^\d{5}$/.test(a.plz)) return 'Adresse unvollständig';
  return a;
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405);
  const key = Deno.env.get('STRIPE_SECRET_KEY') || '';
  if (!/^(sk|rk)_(test|live)_/.test(key)) return json({ error: 'STRIPE_SECRET_KEY fehlt' }, 500);
  const livemode = /^(sk|rk)_live_/.test(key);
  if (livemode && Deno.env.get('STRIPE_LIVE') !== 'ja') return json({ error: 'Echtgeld ist noch nicht freigegeben' }, 403);
  const pk = Deno.env.get('STRIPE_PUBLISHABLE_KEY') || '';
  if (!new RegExp('^pk_' + (livemode ? 'live' : 'test') + '_').test(pk)) return json({ error: 'STRIPE_PUBLISHABLE_KEY fehlt' }, 500);

  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  const token = (req.headers.get('authorization') || '').replace(/^Bearer\s+/i, '');
  const { data: who } = token ? await db.auth.getUser(token) : { data: null };
  const user = who && who.user;
  if (!user) return json({ error: 'Nicht angemeldet' }, 401);
  // Solange Bezahlen getestet wird, nur Admins als Käufer (wie kauf_moeglich in Migration 0083)
  const { data: admin } = await db.from('user_role').select('user_id').eq('user_id', user.id).eq('role', 'admin').maybeSingle();
  if (!admin) return json({ error: 'Noch nicht freigeschaltet' }, 403);

  let body: any = {};
  try { body = (await req.json()) || {}; } catch (_e) { /* leer */ }
  const action = String(body.action || '');
  const offerId = String(body.offer || '');
  if (!/^[0-9a-f-]{36}$/.test(offerId)) return json({ error: 'Angebot fehlt' }, 400);

  try {
    // Angebot, Verkaufseintrag, Teil und Stripe-Konto des Verkäufers: nur der Käufer eines angenommenen Angebots kommt weiter
    const { data: o } = await db.from('offer').select('id, thread_id, listing_id, from_user, to_user, amount_cents, status').eq('id', offerId).maybeSingle();
    if (!o || o.from_user !== user.id) return json({ error: 'Angebot nicht gefunden' }, 404);
    const { data: kauf } = await db.from('kauf').select('*').eq('offer_id', offerId).maybeSingle();

    if (action === 'bestaetigen') {
      if (!kauf || !kauf.payment_intent) return json({ error: 'Kein Kauf' }, 404);
      if (kauf.status !== 'offen') return json({ status: kauf.status });
      const pi = await stripe('payment_intents/' + kauf.payment_intent, undefined, undefined, kauf.seller_account);
      if (pi.status !== 'succeeded') return json({ status: 'offen', zahlung: pi.status });
      const jetzt = new Date().toISOString();
      // Nur einmal: wer zuerst auf „bezahlt“ setzt, schreibt auch die Nachricht
      const { data: neu } = await db.from('kauf').update({ status: 'bezahlt', paid_at: jetzt, updated_at: jetzt })
        .eq('id', kauf.id).eq('status', 'offen').select('id');
      if (neu && neu.length) {
        if (kauf.listing_id) {
          await db.from('listing').update({ status: 'sold', updated_at: jetzt }).eq('id', kauf.listing_id);
          await db.from('offer').update({ status: 'declined', decided_at: jetzt }).eq('listing_id', kauf.listing_id).eq('status', 'open');
        }
        if (kauf.thread_id) {
          const eur = (c: number) => (c / 100).toLocaleString('de-DE', { style: 'currency', currency: 'EUR' });
          await db.from('message').insert({ thread_id: kauf.thread_id, sender: user.id, kind: 'system',
            body: `Bezahlt: ${eur(kauf.total_cents)} über JAWNZ. Bitte verschicke das Teil innerhalb von 5 Tagen und trag die Sendungsnummer hier ein. `
              + 'Das Geld wird freigegeben, sobald der Käufer bestätigt, dass alles passt, oder 2 Tage nach der Zustellung.'
              + (kauf.address ? `\nLieferadresse: ${kauf.address.name}, ${kauf.address.strasse}, ${kauf.address.plz} ${kauf.address.ort}` : '') });
        }
      }
      return json({ status: 'bezahlt' });
    }

    if (o.status !== 'accepted') return json({ error: 'Das Angebot ist nicht angenommen' }, 400);
    if (kauf && kauf.status !== 'offen') return json({ error: 'Schon bezahlt', status: kauf.status }, 409);
    const { data: l } = await db.from('listing').select('id, item_id, status').eq('id', o.listing_id).maybeSingle();
    if (!l || !['active', 'reserved'].includes(l.status)) return json({ error: 'Das Teil ist nicht mehr verfügbar' }, 409);
    const { data: it } = await db.from('items').select('id, name, brand, size, data').eq('user_id', o.to_user).eq('id', l.item_id).eq('deleted', false).maybeSingle();
    if (!it) return json({ error: 'Das Teil ist nicht mehr verfügbar' }, 409);
    const { data: konto } = await db.from('stripe_konto').select('account_id, livemode, charges_enabled').eq('user_id', o.to_user).maybeSingle();
    if (!konto || !konto.charges_enabled || konto.livemode !== livemode) return json({ error: 'Der Verkäufer kann noch keine Zahlungen annehmen' }, 409);

    const preis = o.amount_cents;
    const vs = Number(it.data && it.data.shipping);
    const versand = Number.isFinite(vs) && vs >= 0 && vs <= 100 ? Math.round(vs * 100) : 0;
    const kschutz = schutz(preis);
    const gesamt = preis + versand + kschutz;
    const gebuehr = Math.max(0, kschutz - stripeGebuehr(gesamt));

    if (action === 'vorschau') {
      const { data: prof } = await db.from('profiles').select('username').eq('user_id', o.to_user).maybeSingle();
      // Foto: erst das kleine Vorschaubild, sonst das große
      let bild: string | null = null;
      for (const p of [`${o.to_user}/items-${it.id}-t`, `${o.to_user}/items-${it.id}`]) {
        const { data: s } = await db.storage.from('images').createSignedUrl(p, 3600);
        if (s && s.signedUrl) { bild = s.signedUrl; break; }
      }
      const { data: letzte } = await db.from('kauf').select('address').eq('buyer', user.id).not('address', 'is', null)
        .order('created_at', { ascending: false }).limit(1).maybeSingle();
      return json({
        teil: { name: it.name || (it.data && it.data.name) || 'Teil', brand: it.brand || null, size: it.size || null, bild },
        verkaeufer: prof ? prof.username : null,
        preis, versand, schutz: kschutz, gesamt,
        adresse: (kauf && kauf.address) || (letzte && letzte.address) || null,
        publishable_key: pk, konto: konto.account_id,
      });
    }

    if (action === 'zahlen') {
      const a = adressePruefen(body.adresse);
      if (typeof a === 'string') return json({ error: a }, 400);
      const felder = { listing_id: l.id, item_id: l.item_id, seller_account: konto.account_id, livemode, price_cents: preis, shipping_cents: versand,
        protection_cents: kschutz, total_cents: gesamt, fee_cents: gebuehr, address: a, updated_at: new Date().toISOString() };
      let k = kauf;
      if (k) await db.from('kauf').update(felder).eq('id', k.id);
      else {
        const { data: neu, error } = await db.from('kauf').insert({ offer_id: o.id, thread_id: o.thread_id, buyer: user.id, seller: o.to_user, ...felder })
          .select('*').single();
        if (error) throw new Error(error.message);
        k = neu;
      }
      const versandAn = { name: a.name, address: { line1: a.strasse, postal_code: a.plz, city: a.ort, country: 'DE' } };
      // Schon eine offene Zahlung mit gleichem Betrag: weiterverwenden (nur die Adresse aktualisieren)
      if (k.payment_intent && k.seller_account === konto.account_id) {
        const alt = await stripe('payment_intents/' + k.payment_intent, undefined, undefined, konto.account_id);
        if (alt.amount === gesamt && ['requires_payment_method', 'requires_confirmation', 'requires_action'].includes(alt.status)) {
          await stripe('payment_intents/' + alt.id, { shipping: versandAn }, undefined, konto.account_id);
          return json({ client_secret: alt.client_secret, publishable_key: pk, konto: konto.account_id, gesamt });
        }
        if (alt.status === 'succeeded') return json({ error: 'Schon bezahlt' }, 409);
        if (alt.status !== 'canceled') await stripe('payment_intents/' + alt.id + '/cancel', {}, undefined, konto.account_id).catch(() => null);
      }
      const pi = await stripe('payment_intents', {
        amount: gesamt, currency: 'eur', application_fee_amount: gebuehr,
        // Schritt 1: Karte (dazu gehören Apple Pay und Google Pay). PayPal & Co. kommen später; der Checkout fragt dasselbe ab.
        payment_method_types: ['card'],
        description: 'JAWNZ: ' + String(it.name || 'Teil').slice(0, 200),
        shipping: versandAn,
        metadata: { kauf: k.id, offer: o.id, buyer: user.id, seller: o.to_user, item: l.item_id },
      }, `jawnz-kauf-${k.id}-${gesamt}-${Date.now() >> 16}`, konto.account_id);
      await db.from('kauf').update({ payment_intent: pi.id }).eq('id', k.id);
      return json({ client_secret: pi.client_secret, publishable_key: pk, konto: konto.account_id, gesamt });
    }

    return json({ error: 'Unbekannte Aktion' }, 400);
  } catch (e) {
    console.log('kauf', action, (e as Error).message);
    return json({ error: (e as Error).message }, 502);
  }
});
