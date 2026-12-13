-- 0095: „Für dich“ zeigt nur noch Teile. Outfits haben ihren eigenen Reiter.
-- Wie bei 0094 wird die gerade laufende Fassung von feed_rank_core ergänzt. Passt die Stelle nicht, bricht alles ab.
-- Nochmal ausführen schadet nicht.
do $mig$
declare
  v_def text := pg_get_functiondef('public.feed_rank_core(uuid, integer, integer)'::regprocedure);
  v_pat text := '(from public\.outfits o join public\.profiles p on p\.user_id = o\.user_id\s+where )(not o\.deleted)';
begin
  if v_def ~ 'where false and not o\.deleted' then return; end if; -- schon eingespielt
  if regexp_count(v_def, v_pat) <> 1 then raise exception 'Outfit-Stelle: erwartet 1, gefunden %', regexp_count(v_def, v_pat); end if;
  execute regexp_replace(v_def, v_pat, '\1false and \2');
end $mig$;

notify pgrst, 'reload schema';
