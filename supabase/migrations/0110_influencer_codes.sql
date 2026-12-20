-- 0110: 100 Zugangscodes für den Early Access, die man einzelnen Influencern zuordnen kann.
-- Der bisherige Code in early_access gilt weiter. Die neuen Codes entstehen zufällig erst beim Einspielen,
-- sie stehen nirgends im Repo (es ist öffentlich). Nochmal ausführen schadet nicht.
--
-- Zuordnen:     update public.early_codes set fuer = 'Name' where code = 'ABC234';
-- Sperren:      update public.early_codes set aktiv = false where code = 'ABC234';
-- Auswertung:   select * from public.early_codes_stand order by registriert desc, fuer, code;

create table if not exists public.early_codes (
  code text primary key,
  fuer text,                            -- Influencer
  aktiv boolean not null default true
);
alter table public.early_codes enable row level security; -- keine Regeln: von außen nicht lesbar
revoke all on public.early_codes from anon, authenticated;

-- wer sich mit welchem Code registriert hat; verschwindet mit dem Konto
create table if not exists public.early_signup (
  user_id uuid primary key references auth.users(id) on delete cascade deferrable initially deferred,
  code text not null references public.early_codes(code) on delete cascade,
  at timestamptz not null default now()
);
alter table public.early_signup enable row level security;
revoke all on public.early_signup from anon, authenticated;

-- Ansichten umgehen die Zeilensperre, deshalb ausdrücklich für die App gesperrt
create or replace view public.early_codes_stand as
  select c.code, c.fuer, c.aktiv,
         count(s.user_id) as registriert,
         count(u.email_confirmed_at) as bestaetigt
    from public.early_codes c
    left join public.early_signup s on s.code = c.code
    left join auth.users u on u.id = s.user_id
   group by c.code;
revoke all on public.early_codes_stand from anon, authenticated;

-- 100 Codes mit 6 Zeichen, ohne I, O, 0 und 1 (verwechselbar)
do $$
declare
  abc constant text := 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  b bytea;
  c text;
begin
  while (select count(*) from public.early_codes) < 100 loop
    b := extensions.gen_random_bytes(6);
    c := '';
    for i in 0..5 loop c := c || substr(abc, get_byte(b, i) % 32 + 1, 1); end loop;
    insert into public.early_codes (code) values (c) on conflict do nothing;
  end loop;
end $$;

-- wie 0099, nimmt zusätzlich die neuen Codes (Groß- oder Kleinschreibung egal)
create or replace function public.early_code_ok(p_code text)
returns boolean language plpgsql volatile security definer set search_path = '' as $$
declare
  h json := nullif(current_setting('request.headers', true), '')::json;
  wer text := left(coalesce(h ->> 'cf-connecting-ip', h ->> 'x-forwarded-for', 'unbekannt'), 100);
begin
  perform pg_advisory_xact_lock(hashtextextended('early_code_ok', 0));
  delete from public.early_fail where at < now() - interval '1 hour';
  if (select count(*) from public.early_fail where ip = wer) >= 10
     or (select count(*) from public.early_fail) >= 100 then
    return false; -- auch der richtige Code geht erst nach einer Pause wieder
  end if;
  if exists (select 1 from public.early_access e where e.code is not null and e.code = btrim(p_code))
     or exists (select 1 from public.early_codes c where c.aktiv and c.code = upper(btrim(p_code))) then
    return true;
  end if;
  insert into public.early_fail (ip) values (wer);
  return false;
end $$;
revoke all on function public.early_code_ok(text) from public;
grant execute on function public.early_code_ok(text) to anon, authenticated;

create or replace function public.early_access_pruefen()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  eingabe text := btrim(new.raw_user_meta_data ->> 'early_code');
  neu text;
begin
  select c.code into neu from public.early_codes c where c.aktiv and c.code = upper(eingabe);
  if neu is not null then
    insert into public.early_signup (user_id, code) values (new.id, neu) on conflict (user_id) do nothing;
  elsif exists (select 1 from public.early_access e where e.aktiv
                and (e.code is null or e.code is distinct from eingabe)) then
    raise exception 'early_access';
  end if;
  new.raw_user_meta_data := new.raw_user_meta_data - 'early_code'; -- nicht am Konto speichern
  return new;
end;
$$;
revoke all on function public.early_access_pruefen() from public, anon, authenticated;

notify pgrst, 'reload schema';
