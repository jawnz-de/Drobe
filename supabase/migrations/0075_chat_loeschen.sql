-- 0075: Chat löschen (nur für mich). Voraussetzung: 0044, 0048, 0063.
-- Gelöscht wird nichts: Für die Person, die löscht, verschwinden alle bisherigen Nachrichten, die andere behält sie.
-- Kommt danach eine neue Nachricht, taucht der Chat wieder auf, nur mit dem Neuen.
-- Solange ein angenommenes Angebot auf die Bestätigung des Erhalts wartet, bleibt der Chat stehen.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create table if not exists public.thread_hidden (
  thread_id uuid not null references public.thread(id) on delete cascade,
  user_id   uuid not null references auth.users(id) on delete cascade,
  hidden_at timestamptz not null default clock_timestamp(),
  primary key (thread_id, user_id)
);
alter table public.thread_hidden enable row level security;
revoke all on public.thread_hidden from anon, authenticated; -- nur über die Funktionen

create or replace function public.delete_thread(p_thread uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_thread and me in (from_user, to_user);
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  if exists (select 1 from public.offer o where o.thread_id = t.id and o.status = 'accepted' and o.confirmed_at is null) then
    raise exception 'Hier läuft noch ein Kauf. Du kannst den Chat löschen, sobald er abgeschlossen ist.';
  end if;
  update public.message set read_at = now() where thread_id = t.id and sender <> me and read_at is null;
  insert into public.thread_hidden (thread_id, user_id) values (t.id, me)
  on conflict (thread_id, user_id) do update set hidden_at = clock_timestamp();
  return jsonb_build_object('ok', true);
end $$;

-- Die eigene Unterhaltung zu einem Teil, auch wenn sie gelöscht ist (damit eine neue Nachricht dort angehängt wird)
create or replace function public.interest_thread(p_to text, p_record_id text) returns uuid
language sql stable security definer set search_path = public as $$
  select t.id from public.thread t join public.profiles p on p.user_id = t.to_user
  where t.from_user = auth.uid() and p.username = lower(p_to) and t.kind = 'interest' and t.item_id = p_record_id
$$;

create or replace function public.my_threads() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(x.j order by x.last_at desc), '[]'::jsonb)
  from (
    select lm.created_at as last_at, jsonb_build_object(
      'id', t.id, 'other', p.username, 'mine', t.from_user = auth.uid(), 'kind', t.kind,
      'record_name', case t.kind when 'interest' then (select it.name from public.items it where it.user_id = t.to_user and it.id = t.item_id) end,
      'record_id', case when t.kind = 'direct' then null else t.item_id end,
      'record_brand', case t.kind when 'interest' then (select it.brand from public.items it where it.user_id = t.to_user and it.id = t.item_id) end,
      'record_path', case t.kind when 'interest' then t.to_user::text || '/items-' || t.item_id end,
      'ref_name', (select it.name from public.items it where it.user_id = t.from_user and it.id = t.ref_item),
      'last_text', coalesce(nullif(lm.body, ''), case when lm.image_path is not null then 'Foto' end),
      'last_mine', lm.sender = auth.uid(), 'last_at', lm.created_at,
      'unread', exists (select 1 from public.message x where x.thread_id = t.id and x.sender <> auth.uid() and x.read_at is null)
    ) as j
    from public.thread t
    join public.profiles p on p.user_id = case when t.from_user = auth.uid() then t.to_user else t.from_user end
    left join public.thread_hidden h on h.thread_id = t.id and h.user_id = auth.uid()
    join lateral (select * from public.message x where x.thread_id = t.id and (h.hidden_at is null or x.created_at > h.hidden_at)
                  order by x.created_at desc limit 1) lm on true
    where auth.uid() in (t.from_user, t.to_user)
    order by lm.created_at desc limit 100
  ) x
$$;

create or replace function public.thread_messages(p_interest uuid) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); t public.thread; res jsonb; since timestamptz;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select * into t from public.thread where id = p_interest and me in (from_user, to_user);
  if not found then raise exception 'Unterhaltung nicht gefunden.'; end if;
  select hidden_at into since from public.thread_hidden where thread_id = t.id and user_id = me;
  update public.message set read_at = now() where thread_id = t.id and sender <> me and read_at is null;
  select coalesce(jsonb_agg(jsonb_build_object('mine', m.sender = me and m.kind <> 'system', 'system', m.kind = 'system', 'text', m.body, 'at', m.created_at, 'image', m.image_path) order by m.created_at), '[]'::jsonb)
    into res from public.message m where m.thread_id = t.id and (since is null or m.created_at > since) and not (m.kind = 'request' and m.body = '' and m.image_path is null);
  return res;
end $$;

revoke all on function public.delete_thread(uuid), public.interest_thread(text, text), public.my_threads(), public.thread_messages(uuid) from public, anon;
grant execute on function public.delete_thread(uuid), public.interest_thread(text, text), public.my_threads(), public.thread_messages(uuid) to authenticated;
notify pgrst, 'reload schema';
