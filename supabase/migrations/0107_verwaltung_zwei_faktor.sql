-- 0107: Zwei-Faktor für Verwaltung und Team-Seite. Hat ein Konto einen bestätigten zweiten Faktor (Authenticator-App),
-- zählt es dort nur noch als Admin, Helfer oder Teammitglied, wenn die Sitzung mit Code bestätigt ist (aal2).
-- Die Prüfung sitzt in is_admin(), has_role(), staff_can() und is_team(), gilt also für jede Funktion und Tabelle dahinter.
-- Neu: aal2_ok() und is_admin_role() (nur die Rolle, ohne Code, für Stellen außerhalb der Verwaltung).
-- Geändert: is_admin, has_role, staff_can, is_team, set_my_avatar (GIF-Profilbild prüft nur die Rolle, wie bisher).
-- Konten ohne zweiten Faktor verhalten sich wie bisher; die Verwaltungsseite verlangt das Einrichten.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create or replace function public.aal2_ok() returns boolean
language sql stable security definer set search_path = public, auth as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (select 1 from auth.mfa_factors f where f.user_id = auth.uid() and f.status = 'verified')
$$;
revoke all on function public.aal2_ok() from public, anon, authenticated;

create or replace function public.is_admin_role() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_role where user_id = auth.uid() and role = 'admin')
$$;
revoke all on function public.is_admin_role() from public, anon, authenticated;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_role where user_id = auth.uid() and role = 'admin') and public.aal2_ok()
$$;

create or replace function public.has_role(p_role text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_role where user_id = auth.uid() and role = p_role) and public.aal2_ok()
$$;

create or replace function public.staff_can() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_role where user_id = auth.uid() and role in ('admin', 'moderator')) and public.aal2_ok()
$$;

create or replace function public.is_team() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team_user(auth.uid()) and public.aal2_ok()
$$;

-- GIF-Profilbild: weiter nur eine Frage der Rolle, auch in der App-Sitzung ohne Code
create or replace function public.set_my_avatar(p_avatar text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  if p_avatar is not null and p_avatar <> '' then
    if p_avatar ~ '^data:image/gif;base64,[A-Za-z0-9+/=]+$' then
      if not public.is_admin_role() then raise exception 'Ein GIF als Profilbild ist nur für Admins möglich.'; end if;
      if length(p_avatar) > 600000 then raise exception 'Das GIF ist zu groß.'; end if;
    elsif p_avatar !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or length(p_avatar) > 80000 then
      raise exception 'Ungültiges Bild.';
    end if;
  end if;
  update public.profiles set avatar = nullif(p_avatar, '') where user_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

notify pgrst, 'reload schema';
