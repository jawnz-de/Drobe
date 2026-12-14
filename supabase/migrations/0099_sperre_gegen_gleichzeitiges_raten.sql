-- 0099: Die Sperren gegen Raten zählen auch bei gleichzeitigen Anfragen richtig.
-- Vorher sah eine Anfrage die noch nicht gespeicherten Fehlversuche der anderen nicht: viele auf einmal kamen an der Grenze vorbei.

-- Anmelden mit Benutzername: je Name läuft nur ein Versuch zur selben Zeit. Weitere bekommen sofort null
-- (nicht warten, sonst hielte jede wartende Anfrage eine Verbindung zur Datenbank fest).
create or replace function public.login_email(p_name text, p_pass text) returns text
language plpgsql security definer set search_path = public, auth, extensions as $$
declare u auth.users; uname text := lower(trim(coalesce(p_name, '')));
begin
  if not pg_try_advisory_xact_lock(hashtextextended('login_email:' || uname, 0)) then
    return null;
  end if;
  delete from public.login_fail where at < now() - interval '1 day';
  if (select count(*) from public.login_fail where username = uname and at > now() - interval '15 minutes') >= 5 then
    perform pg_sleep(1);
    return null;
  end if;
  select a.* into u from auth.users a join public.profiles p on p.user_id = a.id
   where p.username = uname and a.deleted_at is null;
  if u.id is not null and u.encrypted_password = crypt(p_pass, u.encrypted_password) then
    delete from public.login_fail where username = uname;
    return u.email;
  end if;
  insert into public.login_fail (username) values (uname);
  perform pg_sleep(1);
  return null;
end $$;
revoke all on function public.login_email(text, text) from public;
grant execute on function public.login_email(text, text) to anon, authenticated;

-- Early-Access-Code: die Prüfungen laufen nacheinander (jede dauert nur Millisekunden).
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
  if exists (select 1 from public.early_access e where e.code is not null and e.code = btrim(p_code)) then
    return true;
  end if;
  insert into public.early_fail (ip) values (wer);
  return false;
end $$;
revoke all on function public.early_code_ok(text) from public;
grant execute on function public.early_code_ok(text) to anon, authenticated;
notify pgrst, 'reload schema';
