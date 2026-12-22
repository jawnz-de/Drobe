-- 0114: Influencer im Reiter "Codes" bearbeiten und löschen. Baut auf 0113 auf. Nur für Admins.
-- Löschen entfernt die Person mit allen Angaben. Der Code bleibt bestehen: ohne Anmeldungen ist er wieder frei,
-- mit Anmeldungen wird er gesperrt, damit alte Anmeldungen nie einer neuen Person zugerechnet werden.
-- Nochmal ausführen schadet nicht.

create or replace function public.admin_code_speichern(p_code text, p_daten jsonb)
returns void language plpgsql security definer set search_path = '' as $$
declare
  n text := btrim(coalesce(p_daten ->> 'name', ''));
  k text := nullif(p_daten ->> 'kategorie', '');
  tt text := nullif(btrim(coalesce(p_daten ->> 'tiktok', '')), '');
  ig text := nullif(btrim(coalesce(p_daten ->> 'instagram', '')), '');
  mail text := nullif(btrim(coalesce(p_daten ->> 'email', '')), '');
  fol text := nullif(btrim(coalesce(p_daten ->> 'followers', '')), '');
  note text := nullif(btrim(coalesce(p_daten ->> 'notiz', '')), '');
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung'; end if;
  if n = '' or length(n) > 60 then raise exception 'Der Name braucht 1 bis 60 Zeichen.'; end if;
  if length(coalesce(tt, '')) > 500 or length(coalesce(ig, '')) > 500 or length(coalesce(mail, '')) > 500 or length(coalesce(note, '')) > 500 then
    raise exception 'Der Text ist zu lang.';
  end if;
  if mail is not null and mail !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'Diese E-Mail-Adresse sieht nicht richtig aus.'; end if;
  if fol is not null and fol !~ '^\d{1,9}$' then raise exception 'Follower brauchen eine ganze Zahl.'; end if;
  if exists (select 1 from public.early_codes where lower(fuer) = lower(n) and code <> p_code) then
    raise exception 'Diese Person hat schon einen Code.';
  end if;
  update public.early_codes set fuer = n, kategorie = k, tiktok = tt, instagram = ig, email = mail,
         followers = coalesce(fol::int, 0), notiz = note
   where code = p_code and fuer is not null;
  if not found then raise exception 'Dieser Code gehört niemandem.'; end if;
  insert into public.admin_log (admin_id, action, target, detail) values (auth.uid(), 'code_bearbeiten', p_code, null);
end $$;
revoke all on function public.admin_code_speichern(text, jsonb) from public, anon;
grant execute on function public.admin_code_speichern(text, jsonb) to authenticated;

create or replace function public.admin_code_loeschen(p_code text)
returns void language plpgsql security definer set search_path = '' as $$
declare benutzt boolean := exists (select 1 from public.early_signup where code = p_code);
begin
  if not public.is_admin() then raise exception 'Keine Berechtigung'; end if;
  update public.early_codes set fuer = null, kategorie = null, tiktok = null, instagram = null, email = null,
         followers = 0, notiz = null, gemeldet = false, crm_status = 'offen', aktiv = aktiv and not benutzt
   where code = p_code and fuer is not null;
  if not found then raise exception 'Dieser Code gehört niemandem.'; end if;
  insert into public.admin_log (admin_id, action, target, detail) values (auth.uid(), 'code_loeschen', p_code, null);
end $$;
revoke all on function public.admin_code_loeschen(text) from public, anon;
grant execute on function public.admin_code_loeschen(text) to authenticated;

notify pgrst, 'reload schema';
