-- 0111: Code-Tracking. Je Influencer genau ein Code, Auswertung nur für Admins (nur Zahlen).
-- Baut auf 0110 auf. Ein Code ohne Namen ist „frei“ und wird nicht angenommen.
-- Namen und Codes stehen absichtlich nicht hier (das Repo ist öffentlich). Nochmal ausführen schadet nicht.

alter table public.early_codes add column if not exists kategorie text check (kategorie in ('A','B','C'));
alter table public.early_codes add column if not exists erstellt_am timestamptz not null default now();
alter table public.early_codes add column if not exists status text
  generated always as (case when fuer is null then 'frei' else 'zugeordnet' end) stored;
create unique index if not exists early_codes_fuer on public.early_codes (lower(fuer));

-- Ist die Registrierung gerade nur mit Code möglich? Die App zeigt danach das Pflichtfeld oder „Code (optional)“.
create or replace function public.early_gate()
returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select aktiv from public.early_access), false);
$$;
revoke all on function public.early_gate() from public;
grant execute on function public.early_gate() to anon, authenticated;

-- wie 0110, aber nur zugeordnete Codes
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
     or exists (select 1 from public.early_codes c where c.aktiv and c.fuer is not null and c.code = upper(btrim(p_code))) then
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
  select c.code into neu from public.early_codes c where c.aktiv and c.fuer is not null and c.code = upper(eingabe);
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

-- der gespeicherte Code eines Kontos ändert sich nie
create or replace function public.early_signup_fest()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'Der Code einer Anmeldung wird nicht mehr geändert.';
end $$;
revoke all on function public.early_signup_fest() from public, anon, authenticated;
drop trigger if exists early_signup_fest on public.early_signup;
create trigger early_signup_fest before update on public.early_signup
  for each row execute function public.early_signup_fest();

-- Auswertung: gezählt werden bestätigte Konten, nach dem Tag der Anmeldung (deutsche Zeit). Keine Nutzerdaten.
create or replace function public.admin_code_stats(p_von date default null, p_bis date default null)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r jsonb;
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung'; end if;
  with konten as (
    select u.created_at, (u.created_at at time zone 'Europe/Berlin')::date as tag, s.code
      from auth.users u
      left join public.early_signup s on s.user_id = u.id
     where u.email_confirmed_at is not null and u.deleted_at is null
  ), zeit as (
    select * from konten where (p_von is null or tag >= p_von) and (p_bis is null or tag <= p_bis)
  )
  select jsonb_build_object(
    'codes', coalesce((select jsonb_agg(jsonb_build_object('code', c.code, 'name', c.fuer, 'kategorie', c.kategorie, 'aktiv', c.aktiv,
        'anzahl', (select count(*) from zeit z where z.code = c.code),
        'letzte', (select max(z.created_at) from zeit z where z.code = c.code)) order by c.fuer)
      from public.early_codes c where c.fuer is not null), '[]'::jsonb),
    'frei', coalesce((select jsonb_agg(c.code order by c.code) from public.early_codes c where c.fuer is null and c.aktiv), '[]'::jsonb),
    'tage', coalesce((select jsonb_agg(jsonb_build_object('tag', t.tag, 'code', t.code, 'n', t.n) order by t.tag)
      from (select tag, code, count(*) as n from zeit group by tag, code) t), '[]'::jsonb)
  ) into r;
  return r;
end $$;
revoke all on function public.admin_code_stats(date, date) from public, anon;
grant execute on function public.admin_code_stats(date, date) to authenticated;

create or replace function public.admin_code_zuweisen(p_code text, p_name text, p_kategorie text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare n text := btrim(coalesce(p_name, ''));
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung'; end if;
  if n = '' or length(n) > 60 then raise exception 'Der Name braucht 1 bis 60 Zeichen.'; end if;
  if exists (select 1 from public.early_codes where lower(fuer) = lower(n)) then
    raise exception 'Diese Person hat schon einen Code.';
  end if;
  update public.early_codes set fuer = n, kategorie = nullif(p_kategorie, '') where code = p_code and fuer is null;
  if not found then raise exception 'Dieser Code ist nicht mehr frei.'; end if;
  insert into public.admin_log (admin_id, action, target, detail) values (auth.uid(), 'code_assign', n, p_code);
end $$;
revoke all on function public.admin_code_zuweisen(text, text, text) from public, anon;
grant execute on function public.admin_code_zuweisen(text, text, text) to authenticated;

notify pgrst, 'reload schema';
