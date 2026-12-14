-- 0098: Den Early-Access-Code kann man nicht mehr beliebig oft raten.
-- Höchstens 10 falsche Versuche je Anschluss und 100 insgesamt pro Stunde.
-- Im SQL Editor ausführen. Nochmal ausführen schadet nicht.

create table if not exists public.early_fail (
  ip text not null,
  at timestamptz not null default now()
);
create index if not exists early_fail_at on public.early_fail (at);
alter table public.early_fail enable row level security; -- keine Regeln: von außen nicht lesbar
revoke all on public.early_fail from anon, authenticated;

-- schreibt jetzt Fehlversuche mit, deshalb nicht mehr „stable“
create or replace function public.early_code_ok(p_code text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  wer text := left(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-forwarded-for', 'unbekannt'), 100);
begin
  delete from public.early_fail where at < now() - interval '1 hour';
  if (select count(*) from public.early_fail where ip = wer) >= 10
     or (select count(*) from public.early_fail) >= 100 then
    return false; -- auch der richtige Code geht erst nach einer Pause wieder
  end if;
  if exists (select 1 from public.early_access e where e.code is not null and e.code = btrim(p_code)) then
    return true;
  end if;
  insert into public.early_fail (ip) values (wer);
  return false;
end $$;
revoke all on function public.early_code_ok(text) from public;
grant execute on function public.early_code_ok(text) to anon, authenticated;

-- Die Registrierung selbst vergleicht direkt: wer den richtigen Code hat, soll nicht an fremden Fehlversuchen scheitern.
-- Falsche Versuche auf diesem Weg bremst Supabases eigenes Limit für Registrierungen.
create or replace function public.early_access_pruefen()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.early_access e where e.aktiv
             and (e.code is null or e.code is distinct from btrim(new.raw_user_meta_data ->> 'early_code'))) then
    raise exception 'early_access';
  end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'early_code'; -- nicht am Konto speichern
  return new;
end;
$$;
revoke all on function public.early_access_pruefen() from public, anon, authenticated;

notify pgrst, 'reload schema';
