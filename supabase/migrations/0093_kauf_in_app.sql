-- 0093: Sagt der App, ob zwischen zwei Personen in der App bezahlt werden kann, damit die Texte dazu passen.
-- Im SQL Editor ausführen. Nochmal ausführen schadet nicht. Nur lesen.
-- Gleiche Bedingung wie kauf_moeglich: Käufer ist in der Testphase Admin, Verkäufer kann Zahlungen annehmen.
create or replace function public.kauf_in_app(p_other text, p_ich_verkaufe boolean) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((
    select exists (select 1 from public.user_role r
                   where r.user_id = case when p_ich_verkaufe then p.user_id else auth.uid() end and r.role = 'admin')
       and exists (select 1 from public.stripe_konto k
                   where k.user_id = case when p_ich_verkaufe then auth.uid() else p.user_id end and k.charges_enabled)
    from public.profiles p where p.username = p_other and auth.uid() is not null limit 1
  ), false)
$$;
revoke all on function public.kauf_in_app(text, boolean) from public, anon;
grant execute on function public.kauf_in_app(text, boolean) to authenticated;
notify pgrst, 'reload schema';
