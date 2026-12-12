-- 0084: Checkout mit Plattformgebühr (Pflicht) und freiwilligem Käuferschutz, Zustimmungen je Bestellung (Etappe 2).
-- Im Supabase-Dashboard unter "SQL Editor" ausführen, danach die Edge Function "kauf" neu bereitstellen.
--
--   kauf.platform_fee_cents   : Plattformgebühr, Pflicht, gleich bei jeder Zahlart (1,5 % + 0,25 € vom Gesamtbetrag)
--   kauf.protection_cents     : Käuferschutz (1,3 % + 0,47 € vom Artikelpreis, mindestens 1 €), 0 wenn nicht gebucht
--   kauf.schutz               : Käuferschutz gebucht ja/nein, dazu Zeitpunkt der Zustimmung und Version des Haken-Texts
--   kauf.agb_zustimmung_at    : Zustimmung zu AGB und Widerrufsbelehrung (Pflicht-Haken), dazu die Textversion
--   kauf_antrag_moeglich(k)   : ob der Käufer für diesen Kauf einen Käuferschutz-Antrag stellen darf. Nur mit gebuchtem Schutz,
--                               nach dem Bezahlen und bevor das Geld freigegeben oder erstattet ist. Der Antrag selbst kommt in Schritt 3.
--
-- Nochmal ausführen schadet nicht.

alter table public.kauf add column if not exists platform_fee_cents   int not null default 0;
alter table public.kauf add column if not exists schutz               boolean not null default false;
alter table public.kauf add column if not exists schutz_zustimmung_at timestamptz;
alter table public.kauf add column if not exists schutz_text_version  text;
alter table public.kauf add column if not exists agb_zustimmung_at    timestamptz;
alter table public.kauf add column if not exists agb_text_version     text;

-- Käufe aus dem ersten Test (vor dieser Migration): dort war der Käuferschutz immer dabei und musste angehakt werden
update public.kauf
   set schutz = true, schutz_zustimmung_at = coalesce(schutz_zustimmung_at, created_at), schutz_text_version = coalesce(schutz_text_version, 'vor-0084')
 where not schutz and protection_cents > 0 and status <> 'offen';
update public.kauf set protection_cents = 0 where not schutz and status = 'offen';
update public.kauf
   set agb_zustimmung_at = coalesce(agb_zustimmung_at, created_at), agb_text_version = coalesce(agb_text_version, 'vor-0084')
 where status <> 'offen' and agb_zustimmung_at is null;

alter table public.kauf drop constraint if exists kauf_platform_fee_check;
alter table public.kauf add constraint kauf_platform_fee_check check (platform_fee_cents >= 0);
-- Käuferschutz nur mit Zustimmung, ohne Zustimmung kein Betrag
alter table public.kauf drop constraint if exists kauf_schutz_check;
alter table public.kauf add constraint kauf_schutz_check check (
  (schutz and protection_cents > 0 and schutz_zustimmung_at is not null and schutz_text_version is not null)
  or (not schutz and protection_cents = 0));
-- Bezahlt wird nur mit Zustimmung zu AGB und Widerrufsbelehrung
alter table public.kauf drop constraint if exists kauf_agb_check;
alter table public.kauf add constraint kauf_agb_check check (status = 'offen' or (agb_zustimmung_at is not null and agb_text_version is not null));

create or replace function public.kauf_antrag_moeglich(p_kauf uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.kauf
                  where id = p_kauf and buyer = auth.uid() and schutz and status in ('bezahlt', 'versendet', 'zugestellt'))
$$;
revoke all on function public.kauf_antrag_moeglich(uuid) from public, anon;
grant execute on function public.kauf_antrag_moeglich(uuid) to authenticated;

-- kauf_moeglich (aus 0083) meldet jetzt auch, ob Käuferschutz gebucht ist
create or replace function public.kauf_moeglich(p_offer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bezahlbar', o.id is not null and o.status = 'accepted' and o.from_user = auth.uid() and public.is_admin()
                 and l.status in ('active', 'reserved') and coalesce(k.charges_enabled, false),
    'kauf', (select jsonb_build_object('id', x.id, 'status', x.status, 'total', x.total_cents, 'schutz', x.schutz, 'carrier', x.carrier, 'tracking', x.tracking,
                                       'paid_at', x.paid_at, 'shipped_at', x.shipped_at, 'delivered_at', x.delivered_at, 'released_at', x.released_at)
             from public.kauf x where x.offer_id = p_offer and auth.uid() in (x.buyer, x.seller))
  )
  from (select 1) d
  left join public.offer o on o.id = p_offer and auth.uid() in (o.from_user, o.to_user)
  left join public.listing l on l.id = o.listing_id
  left join public.stripe_konto k on k.user_id = o.to_user
$$;
revoke all on function public.kauf_moeglich(uuid) from public, anon;
grant execute on function public.kauf_moeglich(uuid) to authenticated;
