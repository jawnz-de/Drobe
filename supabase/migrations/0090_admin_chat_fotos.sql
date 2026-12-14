-- 0090: Der Support sieht die Fotos im Chat eines Kaufs (z. B. aus „Problem melden“). Im SQL Editor ausführen.
-- Nur Admins, und nur Fotos aus Unterhaltungen, zu denen es einen Kauf in der App gibt. Nochmal ausführen schadet nicht.

-- Die Prüfung läuft als Funktion, weil App-Nutzer die Tabellen message und kauf nicht direkt lesen
create or replace function public.admin_darf_chatfoto(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_admin() and exists (select 1 from public.message m join public.kauf k on k.thread_id = m.thread_id
                                        where m.image_path = p_name and k.status <> 'offen')
$$;
revoke all on function public.admin_darf_chatfoto(text) from public, anon;
grant execute on function public.admin_darf_chatfoto(text) to authenticated;

drop policy if exists "admin liest kauf chatfotos" on storage.objects;
create policy "admin liest kauf chatfotos" on storage.objects for select to authenticated
  using (bucket_id = 'chat' and public.admin_darf_chatfoto(name));

-- Die Verwaltung bekommt zusätzlich den Pfad des Fotos
create or replace function public.admin_order_chat(p_offer uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare o public.offer; pb text; ps text;
begin
  if not public.is_admin() then raise exception 'Kein Zugriff.'; end if;
  select * into o from public.offer where id = p_offer;
  if not found then raise exception 'Angebot nicht gefunden.'; end if;
  select username into pb from public.profiles where user_id = o.from_user;
  select username into ps from public.profiles where user_id = o.to_user;
  insert into public.admin_log (admin_id, action, target, detail)
  values (auth.uid(), 'chat gelesen', ps, 'Bestellung von ' || coalesce(pb, '?') || ' (' || left(o.id::text, 8) || ')');
  return coalesce((
    select jsonb_agg(jsonb_build_object('sender', sp.username, 'body', m.body, 'system', m.kind = 'system', 'photo', m.image_path is not null,
                                        'image', m.image_path, 'at', m.created_at) order by m.created_at)
    from public.message m left join public.profiles sp on sp.user_id = m.sender where m.thread_id = o.thread_id
  ), '[]'::jsonb);
end $$;

notify pgrst, 'reload schema';
