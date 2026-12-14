-- 0088: „Problem melden“ und Support nach 14 Tagen (Etappe 2). Im Supabase-Dashboard unter "SQL Editor" ausführen.
--
--   kauf_problem_melden(offer, grund, text): Nur der Käufer und nur mit gebuchtem Käuferschutz, solange das Geld nicht
--   freigegeben ist. Hält die automatische Freigabe an, legt eine Meldung fürs JAWNZ-Team an und schreibt in den Chat.
--   Bestätigt der Käufer später doch den Erhalt, wird trotzdem freigegeben (Migration 0087).
--
--   kauf_support_faellig(): Ist 14 Tage nach dem Versand (ohne Versand: nach dem Bezahlen) weder zugestellt noch
--   bestätigt, bekommt das Team eine Meldung und schaut selbst drüber. Es wird nichts automatisch freigegeben.
--
-- Nochmal ausführen schadet nicht.

alter table public.kauf add column if not exists problem_at    timestamptz;
alter table public.kauf add column if not exists problem_grund text;
alter table public.kauf add column if not exists problem_text  text;
alter table public.kauf add column if not exists support_at    timestamptz; -- wann wegen 14 Tagen gemeldet

create or replace function public.kauf_problem_melden(p_offer uuid, p_grund text, p_text text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); k public.kauf; was text; txt text := nullif(left(trim(coalesce(p_text, '')), 200), '');
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  was := case p_grund when 'fehlt' then 'Paket nicht angekommen' when 'anders' then 'Nicht wie beschrieben' when 'kaputt' then 'Beschädigt angekommen' end;
  if was is null then raise exception 'Bitte wähle, was nicht passt.'; end if;
  select * into k from public.kauf where offer_id = p_offer and buyer = me for update;
  if not found then raise exception 'Kauf nicht gefunden.'; end if;
  if not k.schutz then raise exception 'Für diesen Kauf ist kein Käuferschutz gebucht.'; end if;
  if k.status not in ('bezahlt', 'versendet', 'zugestellt') then raise exception 'Für diesen Kauf kann kein Problem mehr gemeldet werden.'; end if;
  if k.problem_at is not null then return jsonb_build_object('ok', true); end if;
  update public.kauf set problem_at = now(), problem_grund = p_grund, problem_text = txt, updated_at = now() where id = k.id;
  insert into public.reports (reporter, target_user, reason, note)
  values (me, k.seller, 'sonstiges', left('Problem beim Kauf: ' || was || coalesce('. ' || txt, '') || ' (Kauf ' || k.id || ')', 300));
  if k.thread_id is not null then
    insert into public.message (thread_id, sender, kind, body)
    values (k.thread_id, me, 'system', 'Problem gemeldet: ' || was || '. Das Geld bleibt festgehalten, das JAWNZ-Team schaut sich das an.');
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.kauf_problem_melden(uuid, text, text) from public, anon;
grant execute on function public.kauf_problem_melden(uuid, text, text) to authenticated;

-- Die automatische Freigabe lässt gemeldete Käufe aus
create or replace function public.kauf_freigeben_faellig() returns int
language plpgsql security definer set search_path = public as $$
declare k public.kauf; n int := 0;
begin
  for k in update public.kauf set status = 'freigegeben', released_at = now(), updated_at = now()
            where status = 'zugestellt' and problem_at is null and delivered_at < now() - interval '2 days' returning * loop
    n := n + 1;
    if k.thread_id is not null then
      insert into public.message (thread_id, sender, kind, body)
      values (k.thread_id, k.buyer, 'system', 'Die 2 Tage nach der Zustellung sind vorbei. Das Geld ist für den Verkäufer freigegeben.');
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.kauf_freigeben_faellig() from public, anon, authenticated;

create or replace function public.kauf_support_faellig() returns int
language plpgsql security definer set search_path = public as $$
declare k public.kauf; n int := 0;
begin
  for k in update public.kauf set support_at = now()
            where status in ('bezahlt', 'versendet') and support_at is null and problem_at is null
              and coalesce(shipped_at, paid_at) < now() - interval '14 days' returning * loop
    n := n + 1;
    insert into public.reports (reporter, target_user, reason, note)
    values (k.buyer, k.seller, 'sonstiges', 'Automatisch: Kauf seit 14 Tagen ohne Zustellung oder Bestätigung, bitte prüfen (Kauf ' || k.id || ')');
  end loop;
  return n;
end $$;
revoke all on function public.kauf_support_faellig() from public, anon, authenticated;
select cron.unschedule('jawnz-support') where exists (select 1 from cron.job where jobname = 'jawnz-support');
select cron.schedule('jawnz-support', '23 9 * * *', $$select public.kauf_support_faellig()$$);

-- kauf_moeglich meldet jetzt auch, ob ein Problem gemeldet ist
create or replace function public.kauf_moeglich(p_offer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bezahlbar', o.id is not null and o.status = 'accepted' and o.from_user = auth.uid() and public.is_admin()
                 and l.status in ('active', 'reserved') and coalesce(k.charges_enabled, false),
    'kauf', (select jsonb_build_object('id', x.id, 'status', x.status, 'total', x.total_cents, 'schutz', x.schutz, 'carrier', x.carrier, 'tracking', x.tracking,
                                       'paid_at', x.paid_at, 'shipped_at', x.shipped_at, 'delivered_at', x.delivered_at, 'released_at', x.released_at,
                                       'problem_at', x.problem_at)
             from public.kauf x where x.offer_id = p_offer and auth.uid() in (x.buyer, x.seller))
  )
  from (select 1) d
  left join public.offer o on o.id = p_offer and auth.uid() in (o.from_user, o.to_user)
  left join public.listing l on l.id = o.listing_id
  left join public.stripe_konto k on k.user_id = o.to_user
$$;
revoke all on function public.kauf_moeglich(uuid) from public, anon;
grant execute on function public.kauf_moeglich(uuid) to authenticated;

-- Die Funktion „versand“ nimmt nur Aufrufe an, die das Kennwort des Zeitplans mitschicken. Die Datenbank würfelt es
-- selbst aus; es steht in keiner Datei und niemand muss es abtippen. Lesen können es nur die Datenbank und die Funktion.
create table if not exists public.zeitplan_geheim (
  name text primary key,
  wert text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '')
);
alter table public.zeitplan_geheim enable row level security; -- ohne Regel: kein Zugriff für App-Nutzer
revoke all on public.zeitplan_geheim from anon, authenticated;
grant select on public.zeitplan_geheim to service_role;
insert into public.zeitplan_geheim (name) values ('versand') on conflict (name) do nothing;

select cron.unschedule('jawnz-versand') where exists (select 1 from cron.job where jobname = 'jawnz-versand');
select cron.schedule('jawnz-versand', '7,22,37,52 * * * *', $job$
  select net.http_post(
    url := 'https://elffmxtoxvygziiztjhd.supabase.co/functions/v1/versand',
    headers := jsonb_build_object('Content-Type', 'application/json',
      'x-zeitplan', (select wert from public.zeitplan_geheim where name = 'versand')),
    body := '{}'::jsonb
  ) where exists (select 1 from public.kauf where status = 'versendet')
$job$);
