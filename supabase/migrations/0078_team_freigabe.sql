-- 0078: Wer ins Team kommt, entscheidet allein das geschützte Konto (Inhaber, siehe 0070).
-- Teammitglieder können andere vorschlagen; erst die Bestätigung des Inhabers lässt sie hinein.
-- Neu: Tabelle team_invite, Funktionen team_owner, team_invite_add, team_invite_decide.
-- Geändert: is_team_user (Admins sind nicht mehr automatisch dabei), team_enter, team_set_access.
-- Wer heute im Team ist, bleibt drin. Im Supabase-Dashboard unter "SQL Editor" ausführen.

-- Bisher Mitglieder kraft Admin-Rolle ausdrücklich eintragen, bevor sich die Regel ändert
update public.team_person set access = true
 where access is null and exists (select 1 from public.user_role r where r.user_id = team_person.user_id and r.role = 'admin');
insert into public.team_person (user_id, color, access)
select distinct r.user_id, public.team_free_color(), true from public.user_role r
 where r.role = 'admin' and not exists (select 1 from public.team_person t where t.user_id = r.user_id)
on conflict do nothing;

create or replace function public.is_team_user(p uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select p is not null
     and exists (select 1 from public.team_person t where t.user_id = p and t.access)
     and not exists (select 1 from public.profiles f where f.user_id = p and f.banned_at is not null)
$$;
revoke all on function public.is_team_user(uuid) from public, anon, authenticated;

create or replace function public.team_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_team() and exists (select 1 from public.protected_account where user_id = auth.uid())
$$;
revoke all on function public.team_owner() from public, anon;
grant execute on function public.team_owner() to authenticated;

create table if not exists public.team_invite (
  user_id         uuid primary key references auth.users(id) on delete cascade,
  invited_by      uuid references auth.users(id) on delete set null,
  invited_by_name text,
  invited_at      timestamptz not null default now()
);
alter table public.team_invite enable row level security;
revoke all on public.team_invite from anon, authenticated; -- gelesen wird über team_enter

create or replace function public.team_enter() returns jsonb
language plpgsql volatile security definer set search_path = public as $$
begin
  if not public.is_team() then raise exception 'Kein Zugriff.'; end if;
  return jsonb_build_object(
    'me', auth.uid(),
    'admin', public.is_admin(),
    'owner', public.team_owner(),
    'members', coalesce((
      select jsonb_agg(jsonb_build_object('id', t.user_id, 'username', p.username, 'color', t.color,
               'admin', exists (select 1 from public.user_role r where r.user_id = t.user_id and r.role = 'admin'),
               'owner', exists (select 1 from public.protected_account o where o.user_id = t.user_id)) order by p.username)
      from public.team_person t join public.profiles p on p.user_id = t.user_id
      where public.is_team_user(t.user_id)), '[]'::jsonb),
    'invites', coalesce((
      select jsonb_agg(jsonb_build_object('id', i.user_id, 'username', p.username, 'by', i.invited_by_name, 'at', i.invited_at) order by i.invited_at)
      from public.team_invite i join public.profiles p on p.user_id = i.user_id), '[]'::jsonb),
    'removed', case when public.team_owner() then coalesce((
      select jsonb_agg(jsonb_build_object('id', t.user_id, 'username', p.username) order by p.username)
      from public.team_person t join public.profiles p on p.user_id = t.user_id
      where t.access = false), '[]'::jsonb) else '[]'::jsonb end
  );
end $$;
revoke all on function public.team_enter() from public, anon;
grant execute on function public.team_enter() to authenticated;

-- Direkt hinzufügen oder herausnehmen: nur der Inhaber
create or replace function public.team_set_access(p_username text, p_access boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t uuid; name text;
begin
  if not public.team_owner() then raise exception 'Kein Zugriff.'; end if;
  if p_access is null then raise exception 'Ungültige Angabe.'; end if;
  select user_id, username into t, name from public.profiles where username = lower(trim(p_username));
  if t is null then raise exception 'Profil nicht gefunden.'; end if;
  if not p_access and t = auth.uid() then raise exception 'Du kannst dich nicht selbst aus dem Team nehmen.'; end if;
  if not p_access and public.protected_from_me(t::text) then raise exception 'Dieses Konto ist geschützt und lässt sich nicht aus dem Team nehmen.'; end if;
  if p_access and exists (select 1 from public.profiles where user_id = t and banned_at is not null) then raise exception 'Ein gesperrtes Konto kann nicht ins Team.'; end if;
  insert into public.team_person (user_id, color, access, changed_by) values (t, public.team_free_color(), p_access, auth.uid())
  on conflict (user_id) do update set access = excluded.access, changed_at = now(), changed_by = auth.uid();
  delete from public.team_invite where user_id = t;
  insert into public.admin_log (admin_id, action, target, detail)
  values (auth.uid(), case when p_access then 'ins team geholt' else 'aus dem team genommen' end, name, null);
  perform public.team_log(case when p_access then 'hat ins Team geholt' else 'hat aus dem Team genommen' end, 'team', t::text, name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_set_access(text, boolean) from public, anon;
grant execute on function public.team_set_access(text, boolean) to authenticated;

-- Jemanden vorschlagen (jedes Teammitglied)
create or replace function public.team_invite_add(p_username text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare t uuid; name text;
begin
  if not public.is_team() then raise exception 'Kein Zugriff.'; end if;
  select user_id, username into t, name from public.profiles where username = lower(trim(p_username));
  if t is null then raise exception 'Profil nicht gefunden.'; end if;
  if public.is_team_user(t) then raise exception 'Diese Person ist schon im Team.'; end if;
  if exists (select 1 from public.profiles where user_id = t and banned_at is not null) then raise exception 'Ein gesperrtes Konto kann nicht ins Team.'; end if;
  insert into public.team_invite (user_id, invited_by, invited_by_name)
  values (t, auth.uid(), (select username from public.profiles where user_id = auth.uid()))
  on conflict (user_id) do nothing;
  if found then perform public.team_log('hat fürs Team vorgeschlagen', 'team', t::text, name); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_invite_add(text) from public, anon;
grant execute on function public.team_invite_add(text) to authenticated;

-- Vorschlag bestätigen oder ablehnen: nur der Inhaber
create or replace function public.team_invite_decide(p_user uuid, p_ok boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare name text;
begin
  if not public.team_owner() then raise exception 'Kein Zugriff.'; end if;
  if p_ok is null then raise exception 'Ungültige Angabe.'; end if;
  if not exists (select 1 from public.team_invite where user_id = p_user) then raise exception 'Diesen Vorschlag gibt es nicht mehr.'; end if;
  select username into name from public.profiles where user_id = p_user;
  if p_ok then return public.team_set_access(name, true); end if;
  delete from public.team_invite where user_id = p_user;
  perform public.team_log('hat einen Vorschlag abgelehnt', 'team', p_user::text, name);
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.team_invite_decide(uuid, boolean) from public, anon;
grant execute on function public.team_invite_decide(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
