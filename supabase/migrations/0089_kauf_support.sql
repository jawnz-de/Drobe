-- 0089: Support für Käufe in der Verwaltung: ansehen, freigeben, erstatten. Im Supabase-Dashboard unter "SQL Editor" ausführen.
--
--   admin_kaeufe(): alle bezahlten Käufe, gemeldete und ungeprüfte zuerst.
--   admin_kauf_freigeben(kauf, grund): gibt das festgehaltene Geld für den Verkäufer frei.
--   Erstatten läuft über die Funktion „kauf-support“ (sie spricht mit Stripe).
--   Außerdem: Ein in der App bezahlter Verkauf lässt sich nicht mehr ohne Erstattung zurücknehmen.
--
-- Nochmal ausführen schadet nicht.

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
      'problem_text', k.problem_text, 'support_at', k.support_at
    ) order by (k.problem_at is null and k.support_at is null), k.created_at desc)
    from (select * from public.kauf where status not in ('offen', 'abgebrochen') order by created_at desc limit 200) k
    left join public.profiles pb on pb.user_id = k.buyer
    left join public.profiles ps on ps.user_id = k.seller
    left join public.items i on i.user_id = k.seller and i.id = k.item_id
  ), '[]'::jsonb);
end $$;
revoke all on function public.admin_kaeufe() from public, anon;
grant execute on function public.admin_kaeufe() to authenticated;

create or replace function public.admin_kauf_freigeben(p_kauf uuid, p_grund text default null) returns jsonb
language plpgsql security definer set search_path = public as $$
declare k public.kauf; sellername text;
begin
  if not public.is_admin() then raise exception 'Kein Zugriff.'; end if;
  update public.kauf set status = 'freigegeben', released_at = now(), updated_at = now()
   where id = p_kauf and status in ('bezahlt', 'versendet', 'zugestellt') returning * into k;
  if not found then raise exception 'Dieser Kauf wartet nicht mehr auf eine Entscheidung.'; end if;
  if k.thread_id is not null and k.seller is not null then
    insert into public.message (thread_id, sender, kind, body)
    values (k.thread_id, k.seller, 'system', 'Das JAWNZ-Team hat entschieden: Das Geld ist für den Verkäufer freigegeben.');
  end if;
  update public.reports set resolved_at = now(), outcome = 'done' where resolved_at is null and note like '%(Kauf ' || k.id || ')%';
  select username into sellername from public.profiles where user_id = k.seller;
  insert into public.admin_log (admin_id, action, target, detail)
  values (auth.uid(), 'geld freigegeben', sellername, left('Kauf ' || left(k.id::text, 8) || coalesce(' · ' || nullif(trim(p_grund), ''), ''), 300));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.admin_kauf_freigeben(uuid, text) from public, anon;
grant execute on function public.admin_kauf_freigeben(uuid, text) to authenticated;

-- „Verkauf rückgängig“ oder „Wieder anbieten“ darf bezahltes Geld nicht in der Luft hängen lassen
create or replace function public.offer_bezahlt_schuetzen() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.kauf where offer_id = new.id and status in ('bezahlt', 'versendet', 'zugestellt', 'freigegeben')) then
    raise exception 'Für diesen Verkauf wurde in der App bezahlt. Er geht nur über eine Erstattung zurück.';
  end if;
  return new;
end $$;
revoke all on function public.offer_bezahlt_schuetzen() from public, anon, authenticated;
drop trigger if exists offer_bezahlt_schuetzen on public.offer;
create trigger offer_bezahlt_schuetzen before update of status on public.offer
  for each row when (old.status = 'accepted' and new.status <> 'accepted') execute function public.offer_bezahlt_schuetzen();

notify pgrst, 'reload schema';
