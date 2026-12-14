-- 0097: Sofort kaufen. Der Käufer kauft zum vollen Preis direkt über die Kasse, der Verkäufer muss nichts annehmen.
-- Es wird nichts reserviert: wer zuerst bezahlt, bekommt das Teil. Wer danach bezahlt, bekommt sein Geld automatisch
-- zurück (Funktion kauf, Schritt „bestaetigen“).
-- Im SQL Editor ausführen. Nochmal ausführen schadet nicht.

-- Angebote, die aus „Kaufen“ entstehen: gleich angenommen, aber ohne Reservierung
alter table public.offer add column if not exists sofort boolean not null default false;

create or replace function public.sofort_kaufen(p_to text, p_item text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); target public.profiles; lst public.listing; tid uuid; oid uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  -- Solange Bezahlen getestet wird, nur Admins als Käufer (wie kauf_moeglich)
  if not public.is_admin() then raise exception 'Sofort kaufen ist noch nicht freigeschaltet.'; end if;
  select * into target from public.profiles where username = lower(p_to);
  if not found then raise exception 'Profil nicht gefunden.'; end if;
  if target.user_id = me then raise exception 'Das bist du selbst.'; end if;
  if exists (select 1 from public.blocks where blocker = me and blocked = target.user_id) then raise exception 'Du hast diese Person gesperrt.'; end if;
  if exists (select 1 from public.blocks where blocker = target.user_id and blocked = me) then raise exception 'Das ist gerade nicht möglich.'; end if;
  perform 1 from public.items where user_id = target.user_id and id = p_item and not deleted and visibility = 'public' and not mod_hidden;
  if not found then raise exception 'Dieser Eintrag ist nicht mehr verfügbar.'; end if;
  select * into lst from public.listing where item_id = p_item and user_id = target.user_id and status = 'active';
  if not found then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
  if not exists (select 1 from public.stripe_konto k where k.user_id = target.user_id and k.charges_enabled) then
    raise exception 'Der Verkäufer kann noch keine Zahlungen annehmen.';
  end if;
  if (select count(*) from public.offer where from_user = me and sofort and created_at > now() - interval '1 day') >= 30 then
    raise exception 'Für heute ist das Limit erreicht.';
  end if;

  -- Dieselbe Unterhaltung wie bei einer Kaufanfrage. Ohne Nachricht taucht sie im Posteingang erst nach dem Bezahlen auf.
  insert into public.thread (from_user, to_user, kind, item_id)
  values (me, target.user_id, 'interest', p_item)
  on conflict (from_user, to_user, kind, item_id) do nothing;
  select id into tid from public.thread where from_user = me and to_user = target.user_id and kind = 'interest' and item_id = p_item;

  -- Schon einmal auf „Kaufen“ getippt und der Preis ist gleich: dasselbe Angebot weiterverwenden
  select id into oid from public.offer
   where thread_id = tid and listing_id = lst.id and sofort and status = 'accepted' and amount_cents = lst.price_cents;
  if oid is null then
    -- offene Angebote in dieser Unterhaltung sind damit erledigt
    update public.offer set status = case when by_seller then 'declined' else 'withdrawn' end, decided_at = now()
     where thread_id = tid and status = 'open';
    insert into public.offer (thread_id, listing_id, from_user, to_user, amount_cents, currency, status, decided_at, sofort)
    values (tid, lst.id, me, target.user_id, lst.price_cents, lst.currency, 'accepted', now(), true) returning id into oid;
    insert into public.offer_item (offer_id, item_id) values (oid, p_item);
  end if;
  return jsonb_build_object('offer', oid, 'thread', tid);
end $$;
revoke all on function public.sofort_kaufen(text, text) from public, anon;
grant execute on function public.sofort_kaufen(text, text) to authenticated;

-- kauf_moeglich: ein Sofort-Kauf geht nur, solange das Teil frei ist (nicht für jemand anderen reserviert)
create or replace function public.kauf_moeglich(p_offer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bezahlbar', o.id is not null and o.status = 'accepted' and o.from_user = auth.uid() and public.is_admin()
                 and (l.status = 'active' or (l.status = 'reserved' and not o.sofort)) and coalesce(k.charges_enabled, false),
    'kauf', (select jsonb_build_object('id', x.id, 'status', x.status, 'total', x.total_cents, 'schutz', x.schutz, 'carrier', x.carrier, 'tracking', x.tracking,
                                       'paid_at', x.paid_at, 'shipped_at', x.shipped_at, 'delivered_at', x.delivered_at, 'released_at', x.released_at,
                                       'problem_at', x.problem_at)
             from public.kauf x where x.offer_id = p_offer and auth.uid() in (x.buyer, x.seller))
  )
  from (select 1) d
  left join public.offer o on o.id = p_offer and auth.uid() in (o.from_user, o.to_user)
  left join public.listing l on l.id = o.listing_id
  left join public.stripe_konto k on k.user_id = o.to_user
$$;
revoke all on function public.kauf_moeglich(uuid) from public, anon;
grant execute on function public.kauf_moeglich(uuid) to authenticated;

notify pgrst, 'reload schema';
