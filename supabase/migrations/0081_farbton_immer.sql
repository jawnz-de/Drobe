-- 0081: Der genaue Farbton (Hex-Code) ist bei jedem Teil zu sehen, auch wenn er automatisch erkannt wurde.
-- 0069 lieferte `shade` nur für selbst gewählte Töne (data.pick). Jetzt liefern Feed, Suche, Profile und
-- Anzeigen immer den gespeicherten Ton. Tabellen und Daten bleiben unverändert. Die App läuft mit und ohne.
--
-- Wie 0069: Die Funktionen werden nicht neu abgeschrieben. Der Block nimmt die Fassung, die gerade in der
-- Datenbank läuft, und ersetzt dort nur die Bedingung. Nochmal ausführen schadet nicht.

do $$
declare
  v_old constant text := $q$'shade', case when i.data->>'pick' = 'true' then i.hex end,$q$;
  v_new constant text := $q$'shade', i.hex,$q$;
  v_fn regprocedure;
  v_done int := 0;
begin
  for v_fn in
    select p.oid::regprocedure from pg_proc p
    where p.pronamespace = 'public'::regnamespace and p.prokind = 'f' and position(v_old in p.prosrc) > 0
  loop
    execute replace(pg_get_functiondef(v_fn), v_old, v_new);
    v_done := v_done + 1;
    raise notice 'geändert: %', v_fn;
  end loop;
  raise notice '% Funktionen geändert', v_done;
end $$;

notify pgrst, 'reload schema';
