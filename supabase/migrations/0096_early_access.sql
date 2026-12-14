-- Early Access: Registrieren nur mit Zugangscode, geprüft in der Datenbank.
--
-- Reihenfolge beim Einschalten:
--   1. Diese Datei einspielen (die Sperre ist dabei noch aus).
--   2. Den Code setzen. Er steht absichtlich nicht hier, das Repo ist öffentlich:
--        update public.early_access set code = 'DEIN-CODE';
--   3. Die App veröffentlichen, die den Code mitschickt.
--   4. Erst dann die Sperre einschalten:
--        update public.early_access set aktiv = true;
--      Ältere App-Stände (auch die iPhone-App) können ab da niemanden mehr registrieren.
--      Auch „Nutzer anlegen“ im Supabase-Dashboard geht dann nur mit ausgeschalteter Sperre.
-- Wieder für alle öffnen: update public.early_access set aktiv = false;

create table if not exists public.early_access (
  id boolean primary key default true check (id), -- genau eine Zeile
  code text,
  aktiv boolean not null default false
);
alter table public.early_access enable row level security; -- keine Regeln: von außen nicht lesbar
revoke all on public.early_access from anon, authenticated;
insert into public.early_access (id) values (true) on conflict (id) do nothing;

create or replace function public.early_code_ok(p_code text)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.early_access e where e.code is not null and e.code = btrim(p_code));
$$;
revoke all on function public.early_code_ok(text) from public;
grant execute on function public.early_code_ok(text) to anon, authenticated;

create or replace function public.early_access_pruefen()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.early_access e where e.aktiv)
     and not public.early_code_ok(new.raw_user_meta_data ->> 'early_code') then
    raise exception 'early_access';
  end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'early_code'; -- nicht am Konto speichern
  return new;
end;
$$;
revoke all on function public.early_access_pruefen() from public, anon, authenticated;

drop trigger if exists early_access_pruefen on auth.users;
create trigger early_access_pruefen before insert on auth.users
  for each row execute function public.early_access_pruefen();

notify pgrst, 'reload schema';
