-- 0108: Kurze Frage „Hat sich etwas geändert?“ für den Abgleich.
-- Die offene App rief bisher jede Minute sync_pull() auf und bekam jedes Mal den ganzen Schrank (hoher Datenverbrauch).
-- sync_state() gibt nur eine Prüfsumme (32 Zeichen) über genau die Einträge zurück, die sync_pull() liefern würde.
-- Ist sie gleich wie beim letzten Mal, holt die App nichts. Ändert nichts an bestehenden Daten oder Funktionen.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create or replace function public.sync_state() returns text
language sql stable security definer set search_path = public as $$
  select md5(coalesce(string_agg(x.s, ',' order by x.s), '')) from (
    select 'items/' || id || '/' || md5(data::text) as s
      from public.items where user_id = auth.uid() and data <> '{}'::jsonb
    union all
    select 'outfits/' || id || '/' || md5(data::text)
      from public.outfits where user_id = auth.uid() and data <> '{}'::jsonb
  ) x
$$;
revoke all on function public.sync_state() from public, anon;
grant execute on function public.sync_state() to authenticated;
