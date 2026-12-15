-- 0100: Admins dürfen ein GIF als Profilbild haben und bekommen einen roten Namen.
-- 1) set_my_avatar: wie bisher (kleines JPEG), zusätzlich ein GIF bis ca. 420 KB, aber nur für Admins.
-- 2) admin_names(): öffentliche Liste der Admin-Namen, damit alle den roten Namen sehen.
-- Erneutes Ausführen ändert nichts.

create or replace function public.set_my_avatar(p_avatar text) returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  if p_avatar is not null and p_avatar <> '' then
    if p_avatar ~ '^data:image/gif;base64,[A-Za-z0-9+/=]+$' then
      if not public.is_admin() then raise exception 'Ein GIF als Profilbild ist nur für Admins möglich.'; end if;
      if length(p_avatar) > 600000 then raise exception 'Das GIF ist zu groß.'; end if;
    elsif p_avatar !~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$' or length(p_avatar) > 80000 then
      raise exception 'Ungültiges Bild.';
    end if;
  end if;
  update public.profiles set avatar = nullif(p_avatar, '') where user_id = auth.uid();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.admin_names() returns text[]
language sql stable security definer set search_path = public as $$
  select coalesce(array_agg(p.username), '{}') from public.user_role r join public.profiles p on p.user_id = r.user_id where r.role = 'admin'
$$;

revoke all on function public.admin_names() from public;
grant execute on function public.admin_names() to anon, authenticated;
notify pgrst, 'reload schema';
