-- 0077: Team-Seite, Ideen: Personen hinterlegen und aus einer Idee eine Aufgabe machen. Voraussetzung: 0071–0073.
-- Nur zwei neue Tabellen und zwei neue Funktionen; an vorhandenen Tabellen und Funktionen ändert sich nichts.
-- Lesen nur für das Team (RLS), geschrieben wird nur über die Funktionen hier.

create table if not exists public.team_idea_person (
  idea_id       uuid not null references public.team_idea(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  added_by      uuid references auth.users(id) on delete set null,
  added_by_name text,
  added_at      timestamptz not null default clock_timestamp(),
  primary key (idea_id, user_id)
);

-- Welche Aufgabe aus welcher Idee entstanden ist (höchstens eine je Idee)
create table if not exists public.team_idea_task (
  idea_id uuid primary key references public.team_idea(id) on delete cascade,
  task_id uuid not null references public.team_task(id) on delete cascade
);

alter table public.team_idea_person enable row level security;
alter table public.team_idea_task enable row level security;
revoke all on public.team_idea_person, public.team_idea_task from anon, authenticated;
grant select on public.team_idea_person, public.team_idea_task to authenticated;
drop policy if exists "Team liest Personen an Ideen" on public.team_idea_person;
create policy "Team liest Personen an Ideen" on public.team_idea_person for select to authenticated using (public.is_team());
drop policy if exists "Team liest Aufgaben aus Ideen" on public.team_idea_task;
create policy "Team liest Aufgaben aus Ideen" on public.team_idea_task for select to authenticated using (public.is_team());

create or replace function public.team_idea_person_set(p_idea uuid, p_user uuid, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.team_idea; who text; changed int;
begin
  perform public.team_need();
  select * into i from public.team_idea where id = p_idea for update;
  if i.id is null then raise exception 'Idee nicht gefunden.'; end if;
  if p_on then
    if not public.is_team_user(p_user) then raise exception 'Die Person gehört nicht zum Team.'; end if;
    insert into public.team_idea_person (idea_id, user_id, added_by, added_by_name)
    values (p_idea, p_user, auth.uid(), public.team_me()) on conflict do nothing;
  else
    delete from public.team_idea_person where idea_id = p_idea and user_id = p_user;
  end if;
  get diagnostics changed = row_count;
  if changed > 0 then
    select username into who from public.profiles where user_id = p_user;
    perform public.team_log(case when p_on then 'hat ' || coalesce(who, '?') || ' bei einer Idee eingetragen'
                                 else 'hat ' || coalesce(who, '?') || ' bei einer Idee ausgetragen' end, 'idee', i.id::text, i.title);
  end if;
  return jsonb_build_object('ok', true);
end $$;

-- Die Idee bleibt stehen. Ist genau eine Person eingetragen, bekommt sie die Aufgabe, sonst ist die Aufgabe frei.
create or replace function public.team_idea_to_task(p_id uuid) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare i public.team_idea; t uuid; who uuid; many int; names text;
begin
  perform public.team_need();
  select * into i from public.team_idea where id = p_id for update;
  if i.id is null then raise exception 'Idee nicht gefunden.'; end if;
  select task_id into t from public.team_idea_task where idea_id = p_id;
  if t is not null then return jsonb_build_object('ok', true, 'id', t, 'new', false); end if;
  select count(*), (array_agg(ip.user_id))[1], string_agg(coalesce(p.username, '?'), ', ' order by ip.added_at)
    into many, who, names
    from public.team_idea_person ip left join public.profiles p on p.user_id = ip.user_id
   where ip.idea_id = p_id and public.is_team_user(ip.user_id);
  t := (public.team_task_create(i.title, 'offen', case when many = 1 then who end) -> 'task' ->> 'id')::uuid;
  update public.team_task set description = left(
           case when trim(i.body) in ('', i.title) then '' else i.body || E'\n\n' end
           || 'Aus den Ideen, von ' || coalesce(i.created_by_name, '?') || ' am ' || to_char(i.created_at at time zone 'Europe/Berlin', 'DD.MM.YYYY')
           || coalesce(E'\nDabei: ' || names, ''), 5000)
   where id = t;
  insert into public.team_idea_task (idea_id, task_id) values (p_id, t);
  perform public.team_log('hat aus einer Idee eine Aufgabe gemacht', 'idee', i.id::text, i.title);
  return jsonb_build_object('ok', true, 'id', t, 'new', true);
end $$;

revoke all on function public.team_idea_person_set(uuid, uuid, boolean), public.team_idea_to_task(uuid) from public, anon;
grant execute on function public.team_idea_person_set(uuid, uuid, boolean), public.team_idea_to_task(uuid) to authenticated;
