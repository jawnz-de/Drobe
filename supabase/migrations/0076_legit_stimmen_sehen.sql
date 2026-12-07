-- 0076: Legit-Check: angemeldete Mitglieder sehen, wer „echt“ und wer „fake“ gestimmt hat. Voraussetzung: 0052.
-- Gesperrte Personen (in beide Richtungen) tauchen füreinander nicht auf; die Zahlen aus legit_info zählen weiter alle.
-- Im Supabase-Dashboard unter "SQL Editor" ausführen.

create or replace function public.legit_voters(p_username text, p_id text, p_verdict text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare me uuid := auth.uid(); o uuid;
begin
  if me is null then raise exception 'Bitte melde dich an.'; end if;
  select user_id into o from public.profiles where username = lower(p_username);
  if o is null or not exists (select 1 from public.items where user_id = o and id = p_id and not deleted and visibility = 'public' and not mod_hidden) then
    raise exception 'Dieses Teil ist nicht mehr verfügbar.';
  end if;
  return coalesce((
    select jsonb_agg(p.username order by v.created_at desc)
    from public.legit_vote v join public.profiles p on p.user_id = v.voter
    where v.owner = o and v.item_id = p_id and v.verdict = p_verdict
      and not exists (select 1 from public.blocks b where (b.blocker = me and b.blocked = v.voter) or (b.blocker = v.voter and b.blocked = me))
  ), '[]'::jsonb);
end $$;

revoke all on function public.legit_voters(text, text, text) from public, anon;
grant execute on function public.legit_voters(text, text, text) to authenticated;
notify pgrst, 'reload schema';
