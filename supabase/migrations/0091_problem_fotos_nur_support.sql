-- 0091: Fotos aus „Problem melden“ sieht nur das JAWNZ-Team, nicht der Verkäufer. Im SQL Editor ausführen.
--
-- Eigener, nicht öffentlicher Speicher „problem“ (Ordner je Kauf). Hochladen darf nur der Käufer, der das Problem
-- gemeldet hat, höchstens 3 Fotos, solange noch nicht entschieden ist. Lesen dürfen nur Admins.
-- Nochmal ausführen schadet nicht.

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('problem', 'problem', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

alter table public.kauf add column if not exists problem_fotos text[] not null default '{}';

create or replace function public.problem_foto_erlaubt(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.kauf k where k.id::text = split_part(p_name, '/', 1) and k.buyer = auth.uid()
                  and k.problem_at is not null and k.status in ('bezahlt', 'versendet', 'zugestellt'))
     and (select count(*) from storage.objects o where o.bucket_id = 'problem' and split_part(o.name, '/', 1) = split_part(p_name, '/', 1)) < 3
$$;
revoke all on function public.problem_foto_erlaubt(text) from public, anon;
grant execute on function public.problem_foto_erlaubt(text) to authenticated;

drop policy if exists "problemfoto hochladen" on storage.objects;
create policy "problemfoto hochladen" on storage.objects for insert to authenticated
  with check (bucket_id = 'problem' and public.problem_foto_erlaubt(name));
drop policy if exists "problemfoto admin liest" on storage.objects;
create policy "problemfoto admin liest" on storage.objects for select to authenticated
  using (bucket_id = 'problem' and public.is_admin());

-- Das hochgeladene Foto am Kauf vermerken
create or replace function public.kauf_problem_foto(p_offer uuid, p_path text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.kauf;
begin
  select * into k from public.kauf where offer_id = p_offer and buyer = auth.uid() and problem_at is not null for update;
  if not found then raise exception 'Kauf nicht gefunden.'; end if;
  if p_path not like k.id::text || '/%' or p_path like '%..%' or char_length(p_path) > 120 or cardinality(k.problem_fotos) >= 3
     or not exists (select 1 from storage.objects o where o.bucket_id = 'problem' and o.name = p_path) then
    raise exception 'Das Foto wurde nicht gespeichert.';
  end if;
  if not p_path = any (k.problem_fotos) then
    update public.kauf set problem_fotos = problem_fotos || p_path where id = k.id;
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.kauf_problem_foto(uuid, text) from public, anon;
grant execute on function public.kauf_problem_foto(uuid, text) to authenticated;

create or replace function public.admin_kaeufe() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Kein Zugriff.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
      'id', k.id, 'offer', k.offer_id, 'status', k.status, 'buyer', pb.username, 'seller', ps.username,
      'item', coalesce(nullif(i.name, ''), nullif(i.data->>'name', ''), 'Teil'),
      'price', k.price_cents, 'shipping', k.shipping_cents, 'total', k.total_cents, 'schutz', k.schutz, 'test', not k.livemode,
      'carrier', k.carrier, 'tracking', k.tracking, 'paid_at', k.paid_at, 'shipped_at', k.shipped_at, 'delivered_at', k.delivered_at,
      'released_at', k.released_at, 'refunded_at', k.refunded_at, 'problem_at', k.problem_at, 'problem_grund', k.problem_grund,
      'problem_text', k.problem_text, 'problem_fotos', k.problem_fotos, 'support_at', k.support_at
    ) order by (k.problem_at is null and k.support_at is null), k.created_at desc)
    from (select * from public.kauf where status not in ('offen', 'abgebrochen') order by created_at desc limit 200) k
    left join public.profiles pb on pb.user_id = k.buyer
    left join public.profiles ps on ps.user_id = k.seller
    left join public.items i on i.user_id = k.seller and i.id = k.item_id
  ), '[]'::jsonb);
end $$;
revoke all on function public.admin_kaeufe() from public, anon;
grant execute on function public.admin_kaeufe() to authenticated;

notify pgrst, 'reload schema';
