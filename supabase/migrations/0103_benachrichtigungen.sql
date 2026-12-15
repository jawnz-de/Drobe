-- 0103: Benachrichtigungen (Glocke im Profil): wer dir folgt und wenn etwas verkauft wurde.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen. Nochmal ausführen schadet nicht.
--
--   notification                 : eine Zeile je Ereignis, nur für die Person, der sie gehört. Keine Rechte für Clients (nur über die Funktionen unten).
--   my_notifications()           : die letzten Einträge der angemeldeten Person (höchstens 100, nicht älter als 60 Tage), neueste zuerst
--   my_notification_unread()     : Zahl der ungelesenen Einträge
--   mark_notifications_read()    : alle eigenen Einträge als gelesen markieren
--
-- Ereignisse (Auslöser, schreiben nie selbst Fehler zurück, ein Fehler hier verhindert nie das Folgen oder den Kauf):
--   neuer Follower      -> Person, der gefolgt wird
--   Kauf bezahlt        -> Verkäufer: „@käufer hat „Teil“ gekauft.“
--   Als verkauft markiert -> Käufer in der Nachricht: „@verkäufer hat „Teil“ als verkauft an dich markiert.“
-- Kaufanfragen, Angebote, Bewertungen und Nachrichten bleiben im Nachrichten-Reiter.
-- Alte Follower der letzten 60 Tage werden einmalig als „gelesen“ nachgetragen.

create table if not exists public.notification (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('follow', 'sold')),
  title      text not null,
  body       text not null default '',
  link       text,
  created_at timestamptz not null default now(),
  read_at    timestamptz
);
create index if not exists notification_user_idx on public.notification (user_id, created_at desc);
alter table public.notification enable row level security;
revoke all on public.notification from anon, authenticated;

-- Eintrag anlegen und aufräumen (60 Tage, höchstens 100 je Person)
create or replace function public.notify_add(p_user uuid, p_kind text, p_title text, p_body text, p_link text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_user is null then return; end if;
  insert into public.notification (user_id, kind, title, body, link) values (p_user, p_kind, left(p_title, 80), left(coalesce(p_body, ''), 160), left(p_link, 200));
  delete from public.notification
   where user_id = p_user
     and (created_at < now() - interval '60 days'
          or id in (select id from public.notification where user_id = p_user order by created_at desc offset 100));
end $$;
revoke all on function public.notify_add(uuid, text, text, text, text) from public, anon, authenticated;

-- Neuer Follower
create or replace function public.notify_on_follow() returns trigger
language plpgsql security definer set search_path = public as $$
declare fname text;
begin
  begin
    select username into fname from public.profiles where user_id = new.follower;
    perform public.notify_add(new.followee, 'follow', 'Neuer Follower', '@' || coalesce(fname, 'Jemand') || ' folgt dir jetzt.', '#/u/' || coalesce(fname, ''));
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.notify_on_follow() from public, anon, authenticated;
drop trigger if exists notify_follow on public.follows;
create trigger notify_follow after insert on public.follows for each row execute function public.notify_on_follow();

-- Kauf bezahlt: der Verkäufer erfährt es
create or replace function public.notify_on_kauf() returns trigger
language plpgsql security definer set search_path = public as $$
declare bname text; iname text;
begin
  begin
    if new.status = 'bezahlt' and (tg_op = 'INSERT' or old.status is distinct from 'bezahlt') and new.seller is not null then
      select username into bname from public.profiles where user_id = new.buyer;
      select name into iname from public.items where user_id = new.seller and id = new.item_id;
      perform public.notify_add(new.seller, 'sold', 'Verkauft',
        '@' || coalesce(bname, 'Jemand') || ' hat „' || coalesce(nullif(iname, ''), 'dein Teil') || '“ gekauft.', 'messages');
    end if;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.notify_on_kauf() from public, anon, authenticated;
drop trigger if exists notify_kauf on public.kauf;
create trigger notify_kauf after insert or update of status on public.kauf for each row execute function public.notify_on_kauf();

-- „Als verkauft markiert“: der Käufer erfährt es (die Nachricht geht an ihn)
create or replace function public.notify_on_message() returns trigger
language plpgsql security definer set search_path = public as $$
declare t public.thread; rcpt uuid; sname text; iname text;
begin
  begin
    if coalesce(new.body, '') like 'Als verkauft markiert%' then
      select * into t from public.thread where id = new.thread_id;
      if t.id is null or t.kind = 'team' then return null; end if;
      rcpt := case when new.sender = t.from_user then t.to_user else t.from_user end;
      if rcpt is null or rcpt = new.sender then return null; end if;
      select username into sname from public.profiles where user_id = new.sender;
      select name into iname from public.items where user_id = t.to_user and id = t.item_id;
      perform public.notify_add(rcpt, 'sold', 'Als verkauft markiert',
        '@' || coalesce(sname, 'Jemand') || ' hat „' || coalesce(nullif(iname, ''), 'ein Teil') || '“ als verkauft an dich markiert.', 'messages');
    end if;
  exception when others then null;
  end;
  return null;
end $$;
revoke all on function public.notify_on_message() from public, anon, authenticated;
drop trigger if exists notify_message on public.message;
create trigger notify_message after insert on public.message for each row execute function public.notify_on_message();

-- App: lesen, zählen, als gelesen markieren (nur die eigenen)
create or replace function public.my_notifications() returns jsonb
language sql stable security definer set search_path = public as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', n.id, 'kind', n.kind, 'title', n.title, 'body', n.body, 'link', n.link,
                                               'created_at', n.created_at, 'unread', n.read_at is null) order by n.created_at desc), '[]'::jsonb)
  from (select * from public.notification where user_id = auth.uid() and created_at > now() - interval '60 days' order by created_at desc limit 100) n
$$;
create or replace function public.my_notification_unread() returns int
language sql stable security definer set search_path = public as $$
  select count(*)::int from public.notification where user_id = auth.uid() and read_at is null and created_at > now() - interval '60 days'
$$;
create or replace function public.mark_notifications_read() returns void
language sql security definer set search_path = public as $$
  update public.notification set read_at = now() where user_id = auth.uid() and read_at is null
$$;
revoke all on function public.my_notifications(), public.my_notification_unread(), public.mark_notifications_read() from public, anon;
grant execute on function public.my_notifications(), public.my_notification_unread(), public.mark_notifications_read() to authenticated;

-- Einmalig: Follower der letzten 60 Tage nachtragen (als gelesen, damit nicht alles auf einmal aufleuchtet)
insert into public.notification (user_id, kind, title, body, link, created_at, read_at)
select f.followee, 'follow', 'Neuer Follower', '@' || p.username || ' folgt dir jetzt.', '#/u/' || p.username, f.created_at, now()
from public.follows f join public.profiles p on p.user_id = f.follower
where f.created_at > now() - interval '60 days'
  and not exists (select 1 from public.notification);
