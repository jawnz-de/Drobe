-- 0113: Creator-Verwaltung im Reiter "Codes": Follower, Links, E-Mail, "gemeldet" und Status je Influencer.
-- Baut auf 0111 auf. Die Daten selbst stehen absichtlich nicht hier (das Repo ist öffentlich), sie werden einmalig
-- per SQL eingespielt. Sichtbar und änderbar nur für Admins. Nochmal ausführen schadet nicht.

alter table public.early_codes add column if not exists tiktok text;
alter table public.early_codes add column if not exists instagram text;
alter table public.early_codes add column if not exists email text;
alter table public.early_codes add column if not exists followers integer not null default 0 check (followers >= 0);
alter table public.early_codes add column if not exists notiz text;
alter table public.early_codes add column if not exists gemeldet boolean not null default false;
alter table public.early_codes add column if not exists crm_status text not null default 'offen'
  check (crm_status in ('offen','angeschrieben','gespraech','zugesagt','keine','abgelehnt'));

-- wie 0111, dazu die Creator-Felder (nur Admins, die Funktion prüft is_admin())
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
        'tiktok', c.tiktok, 'instagram', c.instagram, 'email', c.email, 'followers', c.followers, 'notiz', c.notiz,
        'gemeldet', c.gemeldet, 'status', c.crm_status,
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

-- ein Feld eines Influencers ändern (nur diese Felder; leer = löschen). Im Protokoll steht nur das Feld, nie der Wert.
create or replace function public.admin_code_pflegen(p_code text, p_feld text, p_wert text)
returns void language plpgsql security definer set search_path = '' as $$
declare w text := nullif(btrim(coalesce(p_wert, '')), '');
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung'; end if;
  if w is not null and length(w) > 500 then raise exception 'Der Text ist zu lang.'; end if;
  if p_feld = 'tiktok' then update public.early_codes set tiktok = w where code = p_code and fuer is not null;
  elsif p_feld = 'instagram' then update public.early_codes set instagram = w where code = p_code and fuer is not null;
  elsif p_feld = 'email' then
    if w is not null and w !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Diese E-Mail-Adresse sieht nicht richtig aus.'; end if;
    update public.early_codes set email = w where code = p_code and fuer is not null;
  elsif p_feld = 'followers' then
    if w is not null and w !~ '^\d{1,9}$' then raise exception 'Follower brauchen eine ganze Zahl.'; end if;
    update public.early_codes set followers = coalesce(w::int, 0) where code = p_code and fuer is not null;
  elsif p_feld = 'notiz' then update public.early_codes set notiz = w where code = p_code and fuer is not null;
  elsif p_feld = 'gemeldet' then update public.early_codes set gemeldet = (w = 'true') where code = p_code and fuer is not null;
  elsif p_feld = 'status' then
    if w is null or w not in ('offen','angeschrieben','gespraech','zugesagt','keine','abgelehnt') then raise exception 'Unbekannter Status.'; end if;
    update public.early_codes set crm_status = w where code = p_code and fuer is not null;
  else raise exception 'Dieses Feld gibt es nicht.';
  end if;
  if not found then raise exception 'Dieser Code gehört niemandem.'; end if;
  insert into public.admin_log (admin_id, action, target, detail) values (auth.uid(), 'code_pflege', p_code, p_feld);
end $$;
revoke all on function public.admin_code_pflegen(text, text, text) from public, anon;
grant execute on function public.admin_code_pflegen(text, text, text) to authenticated;

notify pgrst, 'reload schema';
