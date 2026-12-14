-- 0087: Geld freigeben (Etappe 2). Im Supabase-Dashboard unter "SQL Editor" ausführen, danach die Edge Functions
-- "versand" (neu, Verify JWT aus) und "stripe-connect" (neu bereitstellen).
--
-- Freigegeben ist das Geld eines Kaufs,
--   * sobald der Käufer den Erhalt bestätigt („alles passt“), oder
--   * 2 Tage nach der Zustellung (die erkennt die Funktion "versand" bei DHL).
-- Bis dahin lässt "stripe-connect" den Verkäufer diesen Betrag nicht auszahlen.
--
-- Braucht pg_cron und pg_net. Nochmal ausführen schadet nicht.

create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;

alter table public.kauf add column if not exists versand_geprueft_at timestamptz; -- wann zuletzt bei DHL nachgefragt

-- „Erhalt bestätigt, alles passt“ (confirm_receipt) gibt das Geld sofort frei
create or replace function public.kauf_freigeben_bei_erhalt() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update public.kauf set status = 'freigegeben', released_at = now(), updated_at = now()
   where offer_id = new.id and status in ('bezahlt', 'versendet', 'zugestellt');
  return new;
end $$;
revoke all on function public.kauf_freigeben_bei_erhalt() from public, anon, authenticated;
drop trigger if exists kauf_freigeben_bei_erhalt on public.offer;
create trigger kauf_freigeben_bei_erhalt after update of confirmed_at on public.offer
  for each row when (old.confirmed_at is null and new.confirmed_at is not null) execute function public.kauf_freigeben_bei_erhalt();

-- 2 Tage nach der Zustellung: freigeben und im Chat melden
create or replace function public.kauf_freigeben_faellig() returns int
language plpgsql security definer set search_path = public as $$
declare k public.kauf; n int := 0;
begin
  for k in update public.kauf set status = 'freigegeben', released_at = now(), updated_at = now()
            where status = 'zugestellt' and delivered_at < now() - interval '2 days' returning * loop
    n := n + 1;
    if k.thread_id is not null then
      insert into public.message (thread_id, sender, kind, body)
      values (k.thread_id, k.buyer, 'system', 'Die 2 Tage nach der Zustellung sind vorbei. Das Geld ist für den Verkäufer freigegeben.');
    end if;
  end loop;
  return n;
end $$;
revoke all on function public.kauf_freigeben_faellig() from public, anon, authenticated;

-- Alle 15 Minuten: Sendungen bei DHL prüfen lassen und Fälliges freigeben
select cron.unschedule('jawnz-freigabe') where exists (select 1 from cron.job where jobname = 'jawnz-freigabe');
select cron.schedule('jawnz-freigabe', '*/15 * * * *', $$select public.kauf_freigeben_faellig()$$);
select cron.unschedule('jawnz-versand') where exists (select 1 from cron.job where jobname = 'jawnz-versand');
select cron.schedule('jawnz-versand', '7,22,37,52 * * * *', $job$
  select net.http_post(
    url := 'https://elffmxtoxvygziiztjhd.supabase.co/functions/v1/versand',
    headers := '{"Content-Type": "application/json", "Authorization": "Bearer sb_publishable_3goVqjFm8wKraIugwDH5pw_QZGH23tM", "apikey": "sb_publishable_3goVqjFm8wKraIugwDH5pw_QZGH23tM"}'::jsonb,
    body := '{}'::jsonb
  ) where exists (select 1 from public.kauf where status = 'versendet')
$job$);
