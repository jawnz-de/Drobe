// Zustellung erkennen (Etappe 2, Migration 0087): fragt bei DHL nach den Sendungen, die unterwegs sind.
// Ist eine zugestellt, wird der Kauf „zugestellt“, der JAWNZ Bot meldet es im Chat, und 2 Tage später gibt die Datenbank
// das Geld frei.
//
// Nur der Zeitplan der Datenbank darf sie aufrufen (alle 15 Minuten): Er schickt im Kopf „x-zeitplan“ ein Kennwort mit,
// das die Datenbank selbst ausgewürfelt hat (Tabelle zeitplan_geheim, Migration 0088). Alles andere wird abgewiesen.
// „Verify JWT“ ist dafür ausgeschaltet. Jede Sendung wird höchstens alle 3 Stunden geprüft (DHL: 250 Abfragen am Tag).
//
// Geheimnis: DHL_API_KEY (developer.dhl.com, „Shipment Tracking - Unified“).
import { createClient } from 'jsr:@supabase/supabase-js@2';

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const ABSTAND = 3 * 3600 * 1000; // je Sendung
const JE_LAUF = 8, PAUSE = 5200;  // DHL: am Anfang höchstens eine Abfrage alle 5 Sekunden

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'Nur POST' }, 405);
  const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!);
  // Ohne das Kennwort des Zeitplans passiert nichts (auch nicht, wenn es die Tabelle noch nicht gibt)
  const { data: geheim } = await db.from('zeitplan_geheim').select('wert').eq('name', 'versand').maybeSingle();
  if (!geheim || !geheim.wert || req.headers.get('x-zeitplan') !== geheim.wert) return json({ error: 'Kein Zugriff' }, 401);
  const key = Deno.env.get('DHL_API_KEY') || '';
  if (!key) return json({ error: 'DHL_API_KEY fehlt' }, 500);

  const alt = new Date(Date.now() - ABSTAND).toISOString();
  const faellig = `versand_geprueft_at.is.null,versand_geprueft_at.lt.${alt}`;
  const { data: offen, error } = await db.from('kauf').select('id').eq('status', 'versendet').eq('carrier', 'DHL')
    .or(faellig).order('versand_geprueft_at', { ascending: true, nullsFirst: true }).limit(JE_LAUF);
  if (error) return json({ error: error.message }, 500);

  let geprueft = 0, zugestellt = 0;
  for (const { id } of offen || []) {
    // Erst vormerken: ein zweiter Aufruf zur selben Zeit fragt nicht nochmal
    const { data: k } = await db.from('kauf').update({ versand_geprueft_at: new Date().toISOString() })
      .eq('id', id).eq('status', 'versendet').or(faellig).select('id, thread_id, seller, tracking, paid_at').maybeSingle();
    if (!k) continue;
    if (geprueft) await new Promise((r) => setTimeout(r, PAUSE));
    geprueft++;
    try {
      const res = await fetch('https://api-eu.dhl.com/track/shipments?trackingNumber=' + encodeURIComponent(k.tracking), { headers: { 'DHL-API-Key': key } });
      if (res.status === 429) break; // Kontingent erschöpft: beim nächsten Mal weiter
      if (!res.ok) { if (res.status !== 404) console.log('versand DHL', res.status); continue; } // 404: DHL kennt die Nummer noch nicht
      const s = ((await res.json()).shipments || [])[0];
      if (!s || !s.status || s.status.statusCode !== 'delivered' || s.returnFlag === true) continue;
      // Eine Zustellung von vor der Bezahlung gehört nicht zu diesem Kauf (alte Sendungsnummer)
      const t = Date.parse(s.status.timestamp);
      if (!Number.isFinite(t) || (k.paid_at && t < Date.parse(k.paid_at))) continue;
      const jetzt = new Date();
      const { data: neu } = await db.from('kauf').update({ status: 'zugestellt', delivered_at: new Date(Math.min(t, jetzt.getTime())).toISOString(), updated_at: jetzt.toISOString() })
        .eq('id', k.id).eq('status', 'versendet').eq('tracking', k.tracking).select('id');
      if (!neu || !neu.length) continue;
      zugestellt++;
      if (k.thread_id) {
        await db.from('message').insert({ thread_id: k.thread_id, sender: k.seller, kind: 'system',
          body: 'Laut DHL ist das Paket zugestellt. Passt alles? Dann bestätige den Erhalt. Sonst wird das Geld 2 Tage nach der Zustellung freigegeben.' });
      }
    } catch (e) {
      console.log('versand', (e as Error).message);
    }
  }
  return json({ geprueft, zugestellt });
});
