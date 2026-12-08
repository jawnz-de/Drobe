-- Ordner für Gemerktes (wie Pinnwände bei Pinterest): eigene Ordner anlegen, benennen,
-- gemerkte Teile und Outfits hineinschieben. Jedes Gemerkte liegt in höchstens einem Ordner;
-- ohne Ordner steht es nur unter „Alle“. Wird ein Ordner gelöscht, bleibt das Gemerkte erhalten.
create table if not exists public.save_boards (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  created_at timestamptz not null default now()
);
create index if not exists save_boards_user on public.save_boards (user_id);
alter table public.save_boards enable row level security;
revoke all on public.save_boards from anon, authenticated;

alter table public.saves        add column if not exists board_id uuid references public.save_boards(id) on delete set null;
alter table public.outfit_saves add column if not exists board_id uuid references public.save_boards(id) on delete set null;

-- Meine Ordner und welches Gemerkte in welchem Ordner liegt („i:name/id“ für Teile, „o:name/id“ für Outfits)
create or replace function public.my_boards() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'boards', coalesce((select jsonb_agg(jsonb_build_object('id', b.id, 'name', b.name) order by b.created_at desc)
                        from public.save_boards b where b.user_id = auth.uid()), '[]'::jsonb),
    'map', coalesce((select jsonb_object_agg(k, v) from (
        select 'i:' || p.username || '/' || s.item_id as k, to_jsonb(s.board_id) as v
          from public.saves s join public.profiles p on p.user_id = s.owner_id
          where s.user_id = auth.uid() and s.board_id is not null
        union all
        select 'o:' || p.username || '/' || s.outfit_id, to_jsonb(s.board_id)
          from public.outfit_saves s join public.profiles p on p.user_id = s.owner_id
          where s.user_id = auth.uid() and s.board_id is not null) m), '{}'::jsonb))
$$;

-- Ordner anlegen (p_id leer) oder umbenennen; gibt die Nummer des Ordners zurück
create or replace function public.board_save(p_name text, p_id uuid default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); n text := btrim(coalesce(p_name, '')); res uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if n = '' then raise exception 'Bitte gib dem Ordner einen Namen.'; end if;
  if char_length(n) > 40 then raise exception 'Der Name ist zu lang (höchstens 40 Zeichen).'; end if;
  if p_id is null then
    if (select count(*) from public.save_boards where user_id = me) >= 100 then raise exception 'Du hast schon 100 Ordner.'; end if;
    insert into public.save_boards (user_id, name) values (me, n) returning id into res;
  else
    update public.save_boards set name = n where id = p_id and user_id = me returning id into res;
    if res is null then raise exception 'Ordner nicht gefunden.'; end if;
  end if;
  return res;
end $$;

-- Ordner löschen; das Gemerkte darin bleibt unter „Alle“
create or replace function public.board_delete(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Bitte melde dich an.'; end if;
  delete from public.save_boards where id = p_id and user_id = auth.uid();
end $$;

-- Gemerktes Teil (p_kind 'item') oder Outfit ('outfit') in einen Ordner schieben; p_board leer = aus dem Ordner nehmen
create or replace function public.save_to_board(p_kind text, p_username text, p_id text, p_board uuid) returns void
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); target uuid; n int;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if p_board is not null and not exists (select 1 from public.save_boards where id = p_board and user_id = me) then
    raise exception 'Ordner nicht gefunden.';
  end if;
  select user_id into target from public.profiles where username = lower(p_username);
  if target is null then raise exception 'Profil nicht gefunden.'; end if;
  if p_kind = 'outfit' then
    update public.outfit_saves set board_id = p_board where user_id = me and owner_id = target and outfit_id = p_id;
  else
    update public.saves set board_id = p_board where user_id = me and owner_id = target and item_id = p_id;
  end if;
  get diagnostics n = row_count;
  if n = 0 then raise exception 'Das ist nicht mehr gemerkt.'; end if;
end $$;

revoke all on function public.my_boards(), public.board_save(text, uuid), public.board_delete(uuid),
  public.save_to_board(text, text, text, uuid) from public, anon;
grant execute on function public.my_boards(), public.board_save(text, uuid), public.board_delete(uuid),
  public.save_to_board(text, text, text, uuid) to authenticated;
notify pgrst, 'reload schema';
