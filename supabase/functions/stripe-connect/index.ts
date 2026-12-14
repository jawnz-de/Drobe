// Bezahlen mit Stripe, Etappe 1 (Migration 0082): Verkäufer richten ihre Auszahlungen ein, komplett in der App.
// Die App ruft die Funktion mit dem Anmelde-Token des Nutzers auf und schickt { action }. Verify JWT ist aus, die Funktion prüft das Token selbst:
//   status  : Stand des Stripe-Kontos frisch von Stripe holen und in stripe_konto speichern, dazu das Guthaben in Cent
//             (verfuegbar / ausstehend, ohne Konto beides 0)
//   session : Konto anlegen, falls es noch keins gibt, und eine Account Session für die eingebetteten Stripe-Bausteine liefern
//             (Einrichtung, Kontoangaben samt IBAN ändern, Hinweise). Niemand wird zu Stripe weitergeleitet.
//             Beim ersten Mal schickt die App { angaben } aus dem eigenen JAWNZ-Formular (Name, Geburtsdatum, Adresse, Handynummer).
//             Damit wird das Konto vorausgefüllt, und Stripe fragt danach nur noch, was fehlt (IBAN, Zustimmung, falls nötig Ausweis).
//   auszahlen: { betrag (Cent), schluessel } überweist vom verfügbaren Guthaben auf das Bankkonto des Verkäufers (Stripe Payout).
//             Nie mehr als verfügbar; der schluessel verhindert, dass ein doppelter Tipp zweimal auszahlt.
//
// Aufbau, so wie mit Finn entschieden (Gedächtnis „Bezahlen mit Stripe“):
//   Express-Konto über Accounts v2, Stripe nimmt seine Gebühr pro Verkauf beim Verkäufer (fees_collector = stripe, keine Monatsgebühr),
//   Stripe trägt Verluste (losses_collector = stripe), Auszahlungen stehen auf „manuell“: JAWNZ gibt das Geld erst nach Zustellung + 2 Tagen frei.
//   Guthaben und Auszahlen baut JAWNZ selbst (Etappe 2): ausgezahlt wird höchstens, was JAWNZ freigegeben hat.
//
// Geheimnisse (Edge Functions → Secrets): STRIPE_SECRET_KEY und STRIPE_PUBLISHABLE_KEY (pk_…, gehört zum selben Modus).
// Ein Live-Schlüssel (sk_live_…) wird nur benutzt, wenn zusätzlich STRIPE_LIVE=ja gesetzt ist. So kann niemand aus Versehen mit echtem Geld starten.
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
const INCLUDE = ['configuration.merchant', 'configuration.recipient', 'requirements', 'defaults'];
// Damit die Zahlung des Käufers an den Verkäufer weitergeleitet werden kann (Destination Charge), braucht das Konto „transfers“
const EMPFAENGER = { capabilities: { stripe_balance: { stripe_transfers: { requested: true } } } };
const empfaengt = (a: any) => a?.configuration?.recipient?.capabilities?.stripe_balance?.stripe_transfers;

// Angaben aus dem JAWNZ-Formular prüfen und in Stripes Form bringen. Unvollständiges wird abgelehnt statt halb übernommen.
type Angaben = { vorname: string; nachname: string; geburtsdatum: string; strasse: string; plz: string; ort: string; telefon: string };
function angabenPruefen(raw: any): Angaben | string {
  if (!raw || typeof raw !== 'object') return 'Angaben fehlen';
  const t = (k: string, max = 100) => String(raw[k] ?? '').trim().replace(/\s+/g, ' ').slice(0, max);
  const a = { vorname: t('vorname'), nachname: t('nachname'), geburtsdatum: t('geburtsdatum', 10), strasse: t('strasse', 200), plz: t('plz', 5), ort: t('ort'), telefon: t('telefon', 30) };
  if (!a.vorname || !a.nachname) return 'Name fehlt';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(a.geburtsdatum);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!m || !d || d.getUTCDate() !== +m[3] || d > new Date() || +m[1] < new Date().getUTCFullYear() - 120) return 'Geburtsdatum stimmt nicht';
  if (!a.strasse || !a.ort || !/^\d{5}$/.test(a.plz)) return 'Adresse unvollständig';
  a.telefon = telefonE164(a.telefon);
  if (!/^\+\d{8,15}$/.test(a.telefon)) return 'Handynummer stimmt nicht';
  return a;
}
// 0151 2345678 → +491512345678, 0049… → +49…, +49 (0) 151 … → +49151…
function telefonE164(t: string) {
  let n = t.replace(/[\s\-\/().]/g, '');
  if (n.startsWith('00')) n = '+' + n.slice(2);
  else if (n.startsWith('0')) n = '+49' + n.slice(1);
  return n.replace(/^\+490/, '+49');
}

// Kurzer Stand für die App, gleichzeitig das, was in stripe_konto gespeichert wird (Account v2)
const stand = (a: any) => {
  const caps = (a.configuration && a.configuration.merchant && a.configuration.merchant.capabilities) || {};
  const active = (c: any) => !!(c && c.status === 'active');
  const offen = ((a.requirements && a.requirements.entries) || [])
    .filter((e: any) => e.minimum_deadline && ['currently_due', 'past_due'].includes(e.minimum_deadline.status)
      && (e.awaiting_action_from || 'user') === 'user').length;
  // Bezahlen geht erst, wenn Karten angenommen UND Geld an das Konto weitergeleitet werden kann
  const charges = active(caps.card_payments) && active(empfaengt(a));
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

  let action = 'status', body: any = {};
  try { body = (await req.json()) || {}; action = String(body.action || 'status'); } catch (_e) { /* ohne Inhalt: Stand */ }

  const { data: row } = await db.from('stripe_konto').select('account_id, livemode').eq('user_id', user.id).maybeSingle();
  // Ein Testkonto passt nicht zu einem Live-Schlüssel (und umgekehrt): dann wird es wie „kein Konto“ behandelt
  let accountId: string | null = row && row.livemode === livemode ? row.account_id : null;

  // Was noch zu nicht freigegebenen Käufen gehört (Preis + Versand), darf der Verkäufer nicht auszahlen (Migration 0087).
  // Frei wird es, wenn der Käufer den Erhalt bestätigt oder 2 Tage nach der Zustellung.
  const gesperrt = async () => {
    const { data, error } = await db.from('kauf').select('price_cents, shipping_cents')
      .eq('seller', user.id).eq('livemode', livemode).in('status', ['bezahlt', 'versendet', 'zugestellt']);
    if (error) throw new Error(error.message); // lieber nichts auszahlen als zu viel
    return (data || []).reduce((n, k) => n + k.price_cents + k.shipping_cents, 0);
  };
  const eur = (l: any[]) => (l || []).filter((b) => b.currency === 'eur').reduce((n, b) => n + (b.amount || 0), 0);

  const save = async (a: any) => {
    const s = stand(a);
    await db.from('stripe_konto').upsert({ user_id: user.id, account_id: a.id, livemode, ...s, updated_at: new Date().toISOString() });
    return s;
  };

  // Konten, die vor der Weiterleitung angelegt wurden, bekommen sie nachträglich
  const nachruesten = async (a: any) => {
    if (empfaengt(a)) return a;
    return await stripeV2('core/accounts/' + a.id, { configuration: { recipient: EMPFAENGER }, include: INCLUDE });
  };

  try {
    if (action === 'status') {
      if (!accountId) return json({ konto: false, guthaben: { verfuegbar: 0, ausstehend: 0 } });
      const [a, bal, bank] = await Promise.all([
        stripeV2('core/accounts/' + accountId + '?' + [...INCLUDE, 'identity'].map((i) => 'include=' + i).join('&')),
        stripe('balance', undefined, undefined, accountId),
        // Für die kurze Übersicht in der App: nur Bankname und letzte 4 Ziffern. Klappt das nicht, fehlt die Zeile einfach.
        stripe('accounts/' + accountId + '/external_accounts?object=bank_account&limit=1').catch(() => null),
      ]);
      // Klappt das Nachrüsten nicht, bleibt die Seite trotzdem benutzbar (Bezahlen dann gesperrt)
      const konto = await nachruesten(a).catch((e) => { console.log('stripe-connect nachruesten', (e as Error).message); return a; });
      const ind = (a.identity && a.identity.individual) || {};
      const b = bank && bank.data && bank.data[0];
      const angaben = {
        name: [ind.given_name, ind.surname].filter(Boolean).join(' ') || null,
        bank: b && b.last4 ? { name: b.bank_name || null, last4: b.last4 } : null,
      };
      // „Verfügbar“ ist Stripes Guthaben ohne die noch nicht freigegebenen Käufe, der Rest zählt als ausstehend
      const verfuegbar = Math.max(0, eur(bal.available) - (await gesperrt()));
      return json({ konto: true, ...(await save(konto)), guthaben: { verfuegbar, ausstehend: Math.max(0, eur(bal.available) + eur(bal.pending) - verfuegbar) }, angaben });
    }

    if (action === 'auszahlen') {
      if (!accountId) return json({ error: 'Kein Konto' }, 400);
      const betrag = Number(body.betrag);
      const schluessel = String(body.schluessel || '');
      if (!Number.isInteger(betrag) || betrag < 100) return json({ error: 'Mindestens 1 €' }, 400);
      if (!/^[a-zA-Z0-9-]{16,64}$/.test(schluessel)) return json({ error: 'Schlüssel fehlt' }, 400);
      // Höchstens Stripes verfügbares Guthaben ohne die noch nicht freigegebenen Käufe
      const bal = await stripe('balance', undefined, undefined, accountId);
      const frei = Math.max(0, eur(bal.available) - (await gesperrt()));
      if (betrag > frei) return json({ error: 'Mehr als verfügbar' }, 400);
      const p = await stripe('payouts', { amount: betrag, currency: 'eur', description: 'JAWNZ Auszahlung', metadata: { jawnz_user: user.id } },
        `jawnz-auszahlung-${user.id}-${schluessel}`, accountId);
      return json({ ok: true, betrag: p.amount, ankunft: p.arrival_date || null });
    }

    if (action === 'session') {
      let angaben: Angaben | null = null;
      if (!accountId && body.angaben) {
        const a = angabenPruefen(body.angaben);
        if (typeof a === 'string') return json({ error: a }, 400);
        angaben = a;
      }
      const pk = Deno.env.get('STRIPE_PUBLISHABLE_KEY') || '';
      if (!new RegExp('^pk_' + (livemode ? 'live' : 'test') + '_').test(pk)) return json({ error: 'STRIPE_PUBLISHABLE_KEY fehlt' }, 500);
      if (!accountId) {
        const { data: prof } = await db.from('profiles').select('username').eq('user_id', user.id).maybeSingle();
        const a = await stripeV2('core/accounts', {
          contact_email: user.email,
          display_name: prof && prof.username ? prof.username : undefined,
          dashboard: 'express',
          contact_phone: angaben ? angaben.telefon : undefined,
          identity: {
            country: 'de', entity_type: 'individual',
            individual: angaben ? {
              given_name: angaben.vorname, surname: angaben.nachname,
              date_of_birth: { year: +angaben.geburtsdatum.slice(0, 4), month: +angaben.geburtsdatum.slice(5, 7), day: +angaben.geburtsdatum.slice(8, 10) },
              address: { country: 'de', line1: angaben.strasse, postal_code: angaben.plz, city: angaben.ort },
              phone: angaben.telefon, email: user.email,
            } : undefined,
          },
          defaults: {
            currency: 'eur',
            locales: ['de-DE'],
            responsibilities: { fees_collector: 'stripe', losses_collector: 'stripe' },
            profile: {
              business_url: prof && prof.username ? 'https://jawnz.de/#/u/' + encodeURIComponent(prof.username) : 'https://jawnz.de/',
              product_description: 'Privatverkauf gebrauchter Kleidung über JAWNZ',
            },
          },
          configuration: { recipient: EMPFAENGER, merchant: {
            mcc: '5931', // Gebrauchtwaren
            capabilities: { card_payments: { requested: true } },
            // Privatverkäufer haben keine Support-Hotline: die eigene Handynummer reicht, damit Stripe nicht extra danach fragt
            support: angaben ? { phone: angaben.telefon, email: user.email } : undefined,
          } },
          metadata: { jawnz_user: user.id },
          include: INCLUDE,
        }, `jawnz-konto-v3-${user.id}-${livemode ? 'live' : 'test'}`);
        await save(a);
        accountId = a.id;
      }
      // Auszahlungen auf „manuell“: JAWNZ gibt das Geld erst nach Zustellung + 2 Tagen frei.
      // Bei jeder Sitzung nochmal gesetzt, damit es auch nach einem abgebrochenen ersten Versuch sicher stimmt.
      await stripe('balance_settings', { payments: { payouts: { schedule: { interval: 'manual' } } } }, undefined, accountId!);
      const iban = { external_account_collection: true };
      const s = await stripe('account_sessions', {
        account: accountId,
        components: {
          account_onboarding: { enabled: true, features: iban },
          account_management: { enabled: true, features: iban },
          notification_banner: { enabled: true, features: iban },
          // Guthaben und Auszahlen zeigt JAWNZ selbst (wie Vinted, Etappe 2); Stripes payouts-Baustein bleibt deshalb aus
        },
      });
      return json({ client_secret: s.client_secret, publishable_key: pk });
    }

    return json({ error: 'Unbekannte Aktion' }, 400);
  } catch (e) {
    console.log('stripe-connect', action, (e as Error).message);
    return json({ error: (e as Error).message }, 502);
  }
});
