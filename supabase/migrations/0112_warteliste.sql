-- Warteliste während Early Access: nur die E-Mail-Adresse und der Zeitpunkt.
-- Niemand kann die Liste über die App lesen; eingetragen wird nur über warteliste_eintragen().
create table if not exists public.warteliste (
  email text primary key check (char_length(email) between 5 and 120),
  at timestamptz not null default now()
);
alter table public.warteliste enable row level security;
revoke all on public.warteliste from anon, authenticated;

create or replace function public.warteliste_eintragen(p_email text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare m text := lower(btrim(coalesce(p_email, '')));
begin
  if char_length(m) > 120 or m !~ '^[^\s@<>,;]+@[^\s@<>,;]+\.[a-z]{2,}$' then return false; end if;
  -- Bremse gegen Massen-Einträge
  if (select count(*) from public.warteliste where at > now() - interval '1 hour') >= 200 then return false; end if;
  insert into public.warteliste (email) values (m) on conflict (email) do nothing;
  return true; -- auch bei bekannter Adresse, damit niemand prüfen kann, wer auf der Liste steht
end $$;
revoke all on function public.warteliste_eintragen(text) from public;
grant execute on function public.warteliste_eintragen(text) to anon, authenticated;
