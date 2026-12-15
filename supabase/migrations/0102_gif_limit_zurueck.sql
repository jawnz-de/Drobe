-- 0102: GIF-Profilbild für Admins wieder höchstens ca. 420 KB (Grenze von 0100, 600000 Zeichen).
-- Nur die Größenprüfung ändert sich gegenüber 0101. Erneutes Ausführen ändert nichts.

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

notify pgrst, 'reload schema';
