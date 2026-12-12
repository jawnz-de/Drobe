-- 0086: Sendungsnummer eintragen (Etappe 2 Schritt 2). Im Supabase-Dashboard unter "SQL Editor" ausführen.
--
--   kauf_versenden(offer, carrier, tracking): Nur der Verkäufer eines bezahlten Kaufs. Speichert Versandunternehmen und
--   Sendungsnummer, setzt den Kauf auf „versendet“ und lässt den JAWNZ Bot beides in den Chat schreiben.
--   Die Nummer darf man korrigieren, solange das Paket nicht als zugestellt gilt und das Geld nicht freigegeben ist.
--
-- Nochmal ausführen schadet nicht.

create or replace function public.kauf_versenden(p_offer uuid, p_carrier text, p_tracking text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k public.kauf; nr text := upper(regexp_replace(coalesce(p_tracking, ''), '[\s\-]', '', 'g'));
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if p_carrier is null or p_carrier not in ('DHL', 'Hermes', 'DPD', 'GLS') then raise exception 'Bitte wähle das Versandunternehmen.'; end if;
  if nr !~ '^[A-Z0-9]{8,35}$' then raise exception 'Die Sendungsnummer sieht nicht richtig aus.'; end if;
  select * into k from public.kauf where offer_id = p_offer and seller = me for update;
  if not found then raise exception 'Kauf nicht gefunden.'; end if;
  if k.status not in ('bezahlt', 'versendet') then raise exception 'Für diesen Kauf kann keine Sendungsnummer mehr eingetragen werden.'; end if;
  if k.status = 'versendet' and k.carrier = p_carrier and k.tracking = nr then return jsonb_build_object('ok', true); end if;
  update public.kauf set status = 'versendet', carrier = p_carrier, tracking = nr, shipped_at = coalesce(shipped_at, now()), updated_at = now()
   where id = k.id;
  if k.thread_id is not null then
    insert into public.message (thread_id, sender, kind, body) values (k.thread_id, me, 'system',
      case when k.status = 'bezahlt' then 'Verschickt mit ' else 'Sendungsnummer geändert: ' end || p_carrier || ', Sendungsnummer ' || nr || '.');
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.kauf_versenden(uuid, text, text) from public, anon;
grant execute on function public.kauf_versenden(uuid, text, text) to authenticated;
