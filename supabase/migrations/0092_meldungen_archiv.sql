-- 0092: Archiv in der Verwaltung: die zuletzt erledigten Meldungen. Im SQL Editor ausführen. Nochmal ausführen schadet nicht.
-- Nur lesen, nur für Admins. Entschiedene Käufe kommen weiter aus admin_kaeufe().
create or replace function public.admin_reports_archiv() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'Kein Zugriff.'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object('id', r.id, 'reporter', rp.username, 'target', tp.username, 'reason', r.reason,
      'note', r.note, 'created_at', r.created_at, 'resolved_at', r.resolved_at, 'outcome', r.outcome) order by r.resolved_at desc)
    from (select * from public.reports where resolved_at is not null order by resolved_at desc limit 100) r
    left join public.profiles rp on rp.user_id = r.reporter
    left join public.profiles tp on tp.user_id = r.target_user
  ), '[]'::jsonb);
end $$;
revoke all on function public.admin_reports_archiv() from public, anon;
grant execute on function public.admin_reports_archiv() to authenticated;
notify pgrst, 'reload schema';
