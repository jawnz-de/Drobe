-- Bildschutz beim Abgleich: ein Teil oder Outfit kann nicht mehr „lebendig“ ohne Bild in der Datenbank stehen.
-- Anlass: „Saint Laurent Baby Cat“ stand als nicht gelöscht in der Datenbank, aber alle Bilddateien fehlten (Hauptbild, Vorschau, Ausgangsfoto, weitere Fotos).
-- Das Muster passt zum Löschen: erst „gelöscht“ markieren, dann alle Dateien entfernen, und später kam derselbe Eintrag von einem zweiten/alten Gerät wieder als „nicht gelöscht“.
--
-- Zwei Sicherungen in sync_push (sonst unverändert gegenüber 0045):
--   1. Ein als gelöscht markierter Eintrag wird nicht mehr „lebendig“ gemacht. Die Anfrage wird angenommen und verworfen (ignored = 'gelöscht'),
--      damit ein altes Gerät den Abgleich nicht blockiert; beim nächsten Abgleich räumt es lokal auf.
--   2. Ein nicht gelöschter Eintrag mit Bild (data.fp gesetzt) wird nur gespeichert, wenn das Hauptbild im Speicher liegt
--      (images/<Nutzer>/<items|outfits>-<ID>). Sonst wird die Anfrage angenommen und verworfen (ignored = 'bild fehlt');
--      die Selbstreparatur der App (v542) lädt das Bild vom Gerät neu hoch und der nächste Abgleich geht durch.
-- Bewusst NICHT geändert: das Löschen von Dateien im Speicher (die Konto-Löschung räumt zuerst alle Bilder weg und darf nicht blockiert werden).

create or replace function public.sync_push(p_kind text, p_id text, p_data jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); known boolean; was_deleted boolean;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  if p_kind = 'wishlist' then return jsonb_build_object('ok', true); end if;
  if p_kind not in ('items', 'outfits') then raise exception 'Ungültige Art.'; end if;
  if p_id is null or p_id !~ '^[A-Za-z0-9_-]{1,40}$' then raise exception 'Ungültige ID.'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or octet_length(p_data::text) > 150000 then
    raise exception 'Eintrag ungültig oder zu groß.';
  end if;
  if p_kind = 'items' and exists (select 1 from public.item_transfer where from_user = me and item_id = p_id) then
    return jsonb_build_object('ok', true, 'ignored', 'übergeben'); -- gehört jetzt dem Käufer
  end if;
  known := case p_kind
    when 'items' then exists (select 1 from public.items where user_id = me and id = p_id)
    else exists (select 1 from public.outfits where user_id = me and id = p_id) end;

  if coalesce(p_data->>'deleted', 'false') <> 'true' then
    -- 1. Gelöscht bleibt gelöscht
    if known then
      was_deleted := case p_kind
        when 'items' then (select deleted from public.items where user_id = me and id = p_id)
        else (select deleted from public.outfits where user_id = me and id = p_id) end;
      if coalesce(was_deleted, false) then
        return jsonb_build_object('ok', true, 'ignored', 'gelöscht');
      end if;
    end if;
    -- 2. Kein lebendiger Eintrag mit Bild, dessen Hauptbild fehlt
    if coalesce(p_data->>'fp', '') <> ''
       and not exists (select 1 from storage.objects o where o.bucket_id = 'images' and o.name = me::text || '/' || p_kind || '-' || p_id) then
      return jsonb_build_object('ok', true, 'ignored', 'bild fehlt');
    end if;
  end if;

  if not known and (select (select count(*) from public.items where user_id = me)
                         + (select count(*) from public.outfits where user_id = me)) >= 2000 then
    raise exception 'Du hast die Obergrenze von 2000 Einträgen erreicht.';
  end if;
  perform public.apply_row(me, p_kind, p_id, p_data, now());
  return jsonb_build_object('ok', true);
end $$;

notify pgrst, 'reload schema';
