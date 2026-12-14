-- 0085: Bot-Nachricht nach „Angebot angenommen“: Wenn der Käufer in der App bezahlen kann, sagt sie das auch
-- (statt „Die Bezahlung läuft direkt zwischen euch.“). Im Supabase-Dashboard unter "SQL Editor" ausführen.
--
-- Gleiche Bedingung wie kauf_moeglich (0083): Der Verkäufer kann Zahlungen annehmen, und solange getestet wird,
-- ist der Käufer Admin. Fällt die Admin-Beschränkung weg, muss auch diese Funktion angepasst werden.
-- Die Nachricht schreibt weiter answer_offer; hier wird nur ihr Text vor dem Speichern ausgetauscht.
-- Nochmal ausführen schadet nicht.

create or replace function public.message_bezahlen_hinweis() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.body in ('Angebot angenommen. Die Bezahlung läuft direkt zwischen euch.', 'Gegenangebot angenommen. Die Bezahlung läuft direkt zwischen euch.')
     and exists (select 1 from public.offer o
                   join public.stripe_konto k on k.user_id = o.to_user and k.charges_enabled
                   join public.user_role r on r.user_id = o.from_user and r.role = 'admin'
                  where o.thread_id = new.thread_id and o.status = 'accepted')
  then
    new.body := replace(new.body, 'Die Bezahlung läuft direkt zwischen euch.', 'Jetzt kann sicher in der App bezahlt werden.');
  end if;
  return new;
end $$;
revoke all on function public.message_bezahlen_hinweis() from public, anon, authenticated;
drop trigger if exists message_bezahlen_hinweis on public.message;
create trigger message_bezahlen_hinweis before insert on public.message for each row execute function public.message_bezahlen_hinweis();

-- Schon geschriebene Nachrichten nur beim Testkonto anpassen (noch nicht bezahlte Angebote). Andere Chats bleiben, wie sie sind.
update public.message m
   set body = replace(m.body, 'Die Bezahlung läuft direkt zwischen euch.', 'Jetzt kann sicher in der App bezahlt werden.')
 where m.body in ('Angebot angenommen. Die Bezahlung läuft direkt zwischen euch.', 'Gegenangebot angenommen. Die Bezahlung läuft direkt zwischen euch.')
   and exists (select 1 from public.offer o
                 join public.stripe_konto k on k.user_id = o.to_user and k.charges_enabled
                 join public.user_role r on r.user_id = o.from_user and r.role = 'admin'
                where o.thread_id = m.thread_id and o.status = 'accepted'
                  and o.from_user in (select user_id from public.profiles where username = 'test')
                  and not exists (select 1 from public.kauf x where x.offer_id = o.id and x.status <> 'offen'));
