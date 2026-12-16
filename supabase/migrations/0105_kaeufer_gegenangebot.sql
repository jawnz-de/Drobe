-- 0105: Der Käufer kann auf ein Gegenangebot des Verkäufers selbst wieder ein Gegenangebot schicken (hin und her, bis einer annimmt).
-- Im Supabase-Dashboard unter "SQL Editor" ausführen (nach 0104).
--
--   send_buyer_counter : nur auf ein offenes Gegenangebot; unter dem Preis des Verkäufers; Steht das Teil zum Verkauf, höchstens 25 % unter dem
--                        Verkaufspreis, sonst mindestens 50 % vom ersten Preis des Verkäufers; höchstens 10 am Tag je Unterhaltung.
--                        Der Verkäufer selbst ist an die Grenze nicht gebunden.
--   buyer_floor        : diese Untergrenze in Cent (eine Stelle für Prüfung und Anzeige)
--   thread_offer       : liefert zusätzlich „can_reply“ und „min“ (sonst unverändert gegenüber 0067)
--   push_on_message    : eigener Text, wenn das Gegenangebot vom Käufer kommt (sonst unverändert gegenüber 0066)

create or replace function public.buyer_floor(p_thread uuid) returns integer
language sql stable security definer set search_path = public as $$
  select ceil(coalesce(
      -- zum Verkauf: höchstens 25 % unter dem Verkaufspreis
      (select l.price_cents * 0.75 from public.thread t join public.listing l on l.item_id = t.item_id and l.user_id = t.to_user and l.status = 'active' where t.id = p_thread),
      -- ohne Verkaufspreis: mindestens die Hälfte vom ersten Preis des Verkäufers
      (select o.amount_cents * 0.5 from public.offer o where o.thread_id = p_thread and o.by_seller order by o.created_at, o.id limit 1)
    ))::integer
$$;

create or replace function public.send_buyer_counter(p_thread uuid, p_amount numeric) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread; o public.offer; l public.listing; cents int; oid uuid; floor_cents int;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and from_user = me and kind = 'interest' for update;
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  if public.blocked_pair(me, t.to_user) then raise exception 'Das ist gerade nicht möglich.'; end if;
  select * into o from public.offer where thread_id = t.id order by created_at desc limit 1 for update;
  if o.id is null or o.status <> 'open' or not o.by_seller then raise exception 'Das Angebot ist nicht mehr offen.'; end if;
  select * into l from public.listing where item_id = t.item_id and user_id = t.to_user for update;
  if l.id is not null and l.status <> 'active' then raise exception 'Das Teil ist gerade reserviert, verkauft oder nicht mehr im Angebot.'; end if;
  perform 1 from public.items where user_id = t.to_user and id = t.item_id and not deleted and visibility = 'public' and not mod_hidden and legit_status is distinct from 'frozen';
  if not found then raise exception 'Dieser Eintrag ist nicht mehr verfügbar.'; end if;
  if p_amount is null or p_amount < 1 then raise exception 'Bitte gib deinen Preis ein (mindestens 1 €).'; end if;
  if p_amount > 100000 then raise exception 'Der Preis darf höchstens 100.000 € sein.'; end if;
  cents := round(p_amount * 100);
  if cents >= o.amount_cents then raise exception 'Dein Preis muss unter dem Gegenangebot liegen. Sonst nimm es an.'; end if;
  floor_cents := public.buyer_floor(t.id);
  if cents < floor_cents then
    raise exception 'Dein Angebot muss mindestens % € betragen.', to_char(floor_cents / 100.0, 'FM999990.00');
  end if;
  if (select count(*) from public.offer where thread_id = t.id and not by_seller and created_at > now() - interval '1 day') >= 10 then raise exception 'Für heute ist das Limit erreicht.'; end if;
  update public.offer set status = 'declined', decided_at = now() where thread_id = t.id and status = 'open';
  insert into public.offer (thread_id, listing_id, from_user, to_user, amount_cents, currency, by_seller)
  values (t.id, l.id, me, t.to_user, cents, 'EUR', false) returning id into oid;
  insert into public.offer_item (offer_id, item_id) values (oid, t.item_id);
  insert into public.message (thread_id, sender, kind, body) values (t.id, me, 'text', 'Gegenangebot: ' || replace(to_char(cents / 100.0, 'FM999990.00'), '.', ',') || ' €.');
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.thread_offer(p_thread uuid) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread; o public.offer; ls text; price int; can boolean; reply boolean;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and me in (from_user, to_user);
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  select * into o from public.offer where thread_id = t.id order by created_at desc limit 1;
  if o.id is null then
    ls := null;
  else
    select status, price_cents into ls, price from public.listing where id = o.listing_id;
  end if;
  -- Der Verkäufer einer Kaufanfrage kann ein Angebot machen, solange das Teil frei und öffentlich ist (auch ohne Verkaufseintrag)
  can := me = t.to_user and t.kind = 'interest'
     and exists (select 1 from public.items i where i.user_id = t.to_user and i.id = t.item_id and not i.deleted and i.visibility = 'public' and not i.mod_hidden)
     and not exists (select 1 from public.listing l where l.item_id = t.item_id and l.user_id = t.to_user and l.status <> 'active');
  -- Der Käufer kann auf ein offenes Gegenangebot selbst wieder eines schicken, solange das Teil frei und öffentlich ist
  reply := me = t.from_user and t.kind = 'interest' and o.id is not null and o.status = 'open' and o.by_seller
     and exists (select 1 from public.items i where i.user_id = t.to_user and i.id = t.item_id and not i.deleted and i.visibility = 'public' and not i.mod_hidden)
     and not exists (select 1 from public.listing l where l.item_id = t.item_id and l.user_id = t.to_user and l.status <> 'active');
  if o.id is null then
    if not can then return null; end if;
    select price_cents into price from public.listing where item_id = t.item_id and user_id = t.to_user;
    return jsonb_build_object('none', true, 'seller', true, 'buyer', false, 'item_id', t.item_id, 'can_offer', true,
      'price', case when price is null then null else round(price / 100.0, 2) end);
  end if;
  if o.listing_id is null then
    select price_cents into price from public.listing where item_id = t.item_id and user_id = t.to_user and status = 'active';
  end if;
  return jsonb_build_object('id', o.id, 'status', o.status, 'amount', round(o.amount_cents / 100.0, 2),
    'buyer', o.from_user = me, 'seller', o.to_user = me, 'item_id', t.item_id, 'listing', ls,
    'by_seller', o.by_seller, 'price', case when price is null then null else round(price / 100.0, 2) end,
    'can_offer', can, 'can_reply', coalesce(reply, false),
    'min', case when coalesce(reply, false) then round(public.buyer_floor(t.id) / 100.0, 2) end,
    'confirmed', o.confirmed_at is not null,
    'reviewed', exists (select 1 from public.review r where r.offer_id = o.id and r.reviewer = me));
end $$;

create or replace function public.push_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  t public.thread; rcpt uuid; sname text; iname text; k text; ttl text; bd text; lnk text := 'messages';
  b text := coalesce(new.body, '');
begin
  begin
    select * into t from public.thread where id = new.thread_id;
    if t.id is null then return null; end if;
    rcpt := case when new.sender = t.from_user then t.to_user else t.from_user end;
    if rcpt is null or rcpt = new.sender then return null; end if;
    select username into sname from public.profiles where user_id = new.sender;
    sname := coalesce(sname, 'Jemand');
    -- Name des Teils, um das es geht (gehört dem Empfänger der Anfrage)
    select name into iname from public.items where user_id = t.to_user and id = t.item_id;
    iname := coalesce(nullif(iname, ''), 'dein Teil');
    if t.kind = 'team' then
      if new.kind = 'request' then return null; end if;
      k := 'team'; ttl := 'JAWNZ'; bd := b;
    elsif new.kind = 'request' then
      if exists (select 1 from public.listing where user_id = t.to_user and item_id = t.item_id and status = 'active') then
        k := 'requests'; ttl := 'Neue Kaufanfrage'; bd := '@' || sname || ' interessiert sich für „' || iname || '“.';
      else -- Teil nicht im Verkauf: das ist nur eine Nachricht dazu
        k := 'messages'; ttl := '@' || sname; bd := 'Zu „' || iname || '“' || case when b <> '' then ': ' || b else '' end;
      end if;
    elsif new.kind = 'system' and b like 'Gegenangebot: %' and new.sender = t.from_user then
      k := 'offers'; ttl := 'Neues Gegenangebot'; bd := '@' || sname || ' bietet für „' || iname || '“ ' || rtrim(substr(b, 15), '.') || '.';
    elsif new.kind = 'system' and b like 'Gegenangebot: %' then
      k := 'offers'; ttl := 'Neues Gegenangebot'; bd := '@' || sname || ' bietet dir „' || iname || '“ für ' || rtrim(substr(b, 15), '.') || ' an.';
    elsif new.kind = 'system' and b like 'Gegenangebot angenommen%' then
      k := 'offers'; ttl := 'Gegenangebot angenommen'; bd := '@' || sname || ' hat dein Gegenangebot für „' || iname || '“ angenommen.';
    elsif new.kind = 'system' and b like 'Gegenangebot abgelehnt%' then
      k := 'offers'; ttl := 'Gegenangebot abgelehnt'; bd := '@' || sname || ' hat dein Gegenangebot für „' || iname || '“ abgelehnt.';
    elsif new.kind = 'system' and b like 'Gegenangebot zurückgezogen%' then
      k := 'offers'; ttl := 'Gegenangebot zurückgezogen'; bd := '@' || sname || ' hat das Gegenangebot für „' || iname || '“ zurückgezogen.';
    elsif b like 'Angebot angenommen%' then
      k := 'offers'; ttl := 'Angebot angenommen'; bd := '@' || sname || ' hat dein Angebot für „' || iname || '“ angenommen.';
    elsif b like 'Angebot abgelehnt%' then
      k := 'offers'; ttl := 'Angebot abgelehnt'; bd := '@' || sname || ' hat dein Angebot für „' || iname || '“ abgelehnt.';
    elsif b like 'Angebot zurückgezogen%' then
      k := 'offers'; ttl := 'Angebot zurückgezogen'; bd := '@' || sname || ' hat das Angebot für „' || iname || '“ zurückgezogen.';
    elsif b like 'Als verkauft markiert%' then
      k := 'orders'; ttl := 'Als verkauft markiert'; bd := 'Bestätige den Erhalt von „' || iname || '“, sobald es bei dir ist.';
    elsif b like 'Erhalt bestätigt%' then
      k := 'orders'; ttl := 'Erhalt bestätigt'; bd := '@' || sname || ' hat den Erhalt von „' || iname || '“ bestätigt. Ihr könnt euch jetzt bewerten.';
    elsif b like 'Die Reservierung wurde aufgehoben%' then
      k := 'orders'; ttl := 'Reservierung aufgehoben'; bd := '@' || sname || ' hat die Reservierung von „' || iname || '“ aufgehoben.';
    elsif b like 'Bewertung abgegeben%' then
      k := 'reviews'; ttl := 'Neue Bewertung'; bd := '@' || sname || ' hat dich bewertet. ' || substr(b, 22);
    else
      k := 'messages'; ttl := '@' || sname; bd := case when b <> '' then b when new.image_path is not null then 'Foto' else 'Neue Nachricht' end;
    end if;
    perform public.push_enqueue(rcpt, k, ttl, bd, lnk);
  exception when others then null; -- Mitteilungen dürfen das Senden nie verhindern
  end;
  return null;
end $$;

revoke all on function public.buyer_floor(uuid) from public, anon, authenticated;
revoke all on function public.send_buyer_counter(uuid, numeric), public.thread_offer(uuid) from public, anon;
grant execute on function public.send_buyer_counter(uuid, numeric), public.thread_offer(uuid) to authenticated;
revoke all on function public.push_on_message() from public, anon, authenticated;
notify pgrst, 'reload schema';
