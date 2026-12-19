-- 0109: Outfits mit gemerkten Teilen dürfen öffentlich sein; die öffentliche Outfit-Seite nennt dabei die Person, der das Teil gehört.
-- Gezeigt werden nur Teile, die bei dieser Person noch öffentlich sind (nicht gelöscht, nicht ausgeblendet, Konto nicht gesperrt).
-- Sonst unverändert gegenüber 0106. Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0108).

create or replace function public.public_outfit(p_username text, p_id text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  p public.profiles;
  o public.outfits;
  layers jsonb;
begin
  select * into p from public.profiles where username = lower(p_username);
  if not found then return null; end if;
  select * into o from public.outfits where user_id = p.user_id and id = p_id and not deleted and vis = 'public';
  if not found then return null; end if;
  layers := case when jsonb_typeof(o.data -> 'layers') = 'array' then o.data -> 'layers' else '[]'::jsonb end;

  return jsonb_build_object(
    'username', p.username,
    'id', o.id,
    'name', o.name,
    'bg', o.data ->> 'bg',
    'path', o.user_id::text || '/outfits-' || o.id,
    'total', (select count(distinct l ->> 'itemId') from jsonb_array_elements(layers) l where nullif(l ->> 'itemId', '') is not null),
    'items', coalesce((
      select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('owner', t.owner)) || jsonb_build_object(
        'id', t.id, 'path', t.user_id::text || '/items-' || t.id,
        'name', t.name, 'category', t.category, 'brand', t.brand, 'size', t.size,
        'cond', t.cond, 'color', t.color, 'vis', public.item_vis(t.id),
        'price', public.item_price(t.id)
      ) order by t.pos)
      from (
        -- eigene Teile
        select null::text as owner, i.user_id, i.id, i.name, i.category, i.brand, i.size, i.cond, i.color, min(a.pos) as pos
        from jsonb_array_elements(layers) with ordinality a(l, pos)
        join public.items i on i.user_id = o.user_id and i.id = a.l ->> 'itemId'
        where not i.deleted and i.visibility = 'public'
        group by i.user_id, i.id, i.name, i.category, i.brand, i.size, i.cond, i.color
        union all
        -- Teile anderer: über den Foto-Pfad gefunden (bleibt auch nach einem Namenswechsel richtig)
        select gp.username, i.user_id, i.id, i.name, i.category, i.brand, i.size, i.cond, i.color, min(a.pos)
        from jsonb_array_elements(layers) with ordinality a(l, pos)
        join public.items i on i.user_id::text || '/items-' || i.id = a.l -> 'g' ->> 'path'
        join public.profiles gp on gp.user_id = i.user_id
        where i.user_id <> o.user_id and not i.deleted and i.visibility = 'public' and not i.mod_hidden and gp.banned_at is null
        group by gp.username, i.user_id, i.id, i.name, i.category, i.brand, i.size, i.cond, i.color
      ) t
    ), '[]'::jsonb)
  );
end $$;
notify pgrst, 'reload schema';
