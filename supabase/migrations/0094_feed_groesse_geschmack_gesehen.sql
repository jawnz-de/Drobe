-- 0094: „Für dich“ überarbeitet.
--  1. „Für dich“ und der persönliche Geschmack gelten ab sofort, nicht erst ab 10 bzw. 100 aktiven Nutzern.
--  2. Teile in der eigenen Größe rücken nach oben. Die Größe kommt vor allem aus den eigenen hochgeladenen Teilen,
--     dazu aus Gemerktem und Anfragen; getrennt nach Oberteilen, Hosen und Schuhen. Nichts wird ausgeblendet.
--  3. Schon Angesehenes rutscht nach unten.
-- Wie bei 0062 wird die gerade laufende Fassung von feed_rank_core ergänzt. Passt eine Stelle nicht, bricht alles ab.
-- Stärke jederzeit änderbar in feed_settings (w_size, w_seen). Nochmal ausführen schadet nicht.

insert into public.feed_settings (key, value, note) values
  ('w_size', 0.6, 'Bonus für Teile in der eigenen Größe'),
  ('w_seen', 0.4, 'Abzug für schon Angesehenes (30 Tage)')
on conflict (key) do nothing;
update public.feed_settings set value = 0 where key = 'stage1_users';

create or replace function public.size_group(p_category text) returns text
language sql immutable as $$
  select case when p_category in ('Jacken', 'Pullover', 'Shirts') then 'oben'
              when p_category = 'Hosen' then 'hose'
              when p_category = 'Schuhe' then 'schuh' end
$$;
-- „w 32“, „W32“ und „32“ sind dieselbe Größe; „One Size“ sagt nichts über den Nutzer
create or replace function public.size_norm(p_size text) returns text
language sql immutable as $$
  select nullif(nullif(regexp_replace(regexp_replace(upper(coalesce(p_size, '')), '\s', '', 'g'), '^W(?=\d)', ''), ''), 'ONESIZE')
$$;
revoke all on function public.size_group(text), public.size_norm(text) from public, anon, authenticated;

do $mig$
declare
  v_def text := pg_get_functiondef('public.feed_rank_core(uuid, integer, integer)'::regprocedure);
  v_old text[];
  v_new text[];
  v_i int;
  v_hits int;
begin
  if position('v_siz' in v_def) > 0 then return; end if; -- schon eingespielt

  v_old := array[
    $q$v_max int;$q$,
    $q$v_max  := greatest($q$,
    $q$where p_stage >= 2 and e.user_id = p_user$q$,
    $q$item_taste as ($q$,
    $q$where p_stage >= 2 and p_user is not null and not i.deleted$q$,
    $q$+ case when p_stage >= 2 then v_tas * coalesce(it.t, ot.t, 0) else 0 end as score$q$,
    $q$) ot on true$q$
  ];
  v_new := array[
    $q$v_max int; v_siz float8; v_seen float8;$q$,
    $q$v_siz  := coalesce((v_cfg->>'w_size')::float8, 0.6);
  v_seen := coalesce((v_cfg->>'w_seen')::float8, 0.4);
  v_max  := greatest($q$,
    $q$where e.user_id = p_user$q$,
    $q$size_sig as (
    select public.size_group(i.category) as grp, public.size_norm(i.size) as sz, 1.0::float8 as w
    from public.items i where i.user_id = p_user and not i.deleted
    union all
    select public.size_group(i.category), public.size_norm(i.size), 0.3
    from public.events e join public.items i on i.user_id = e.owner_id and i.id = e.target_id
    where e.user_id = p_user and e.kind in ('save_item', 'interest') and e.created_at > now() - interval '180 days'
  ),
  size_sum as (select grp, sz, sum(w) as w from size_sig where grp is not null and sz is not null group by 1, 2),
  size_pref as (select grp, sz, w / max(w) over (partition by grp) as sh from size_sum),
  item_size as (
    select i.user_id, i.id, s.sh
    from public.items i join size_pref s on s.grp = public.size_group(i.category) and s.sz = public.size_norm(i.size)
    where not i.deleted and i.visibility = 'public'
  ),
  item_taste as ($q$,
    $q$where p_user is not null and not i.deleted$q$,
    $q$+ v_tas * coalesce(it.t, ot.t, 0)
           + v_siz * coalesce(sf.sh, osf.sh, 0)
           - case when exists (select 1 from public.events v where v.user_id = p_user and v.owner_id = c.owner and v.target_id = c.id
                   and v.kind = case c.cls when 'o' then 'view_outfit' else 'view_item' end
                   and v.created_at > now() - interval '30 days') then v_seen else 0 end as score$q$,
    $q$) ot on true
    left join item_size sf on c.cls = 'i' and sf.user_id = c.owner and sf.id = c.id
    left join lateral (
      select avg(s2.sh) as sh from public.outfit_items oi
      join item_size s2 on s2.user_id = oi.user_id and s2.id = oi.item_id
      where c.cls = 'o' and oi.user_id = c.owner and oi.outfit_id = c.id
    ) osf on true$q$
  ];

  for v_i in 1..array_length(v_old, 1) loop
    v_hits := (length(v_def) - length(replace(v_def, v_old[v_i], ''))) / length(v_old[v_i]);
    if v_hits <> 1 then raise exception 'Stelle %: erwartet 1, gefunden %', v_i, v_hits; end if;
    v_def := replace(v_def, v_old[v_i], v_new[v_i]);
  end loop;
  execute v_def;
end $mig$;

notify pgrst, 'reload schema';
