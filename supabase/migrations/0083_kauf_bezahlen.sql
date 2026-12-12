-- 0083: Bezahlen mit Stripe, Etappe 2 Schritt 1: Der Käufer bezahlt ein angenommenes Angebot in der App (Checkout wie Vinted).
-- Im Supabase-Dashboard unter "SQL Editor" ausführen. Danach die Edge Function "kauf" bereitstellen (supabase/functions/kauf).
--
--   kauf              : ein Kauf je Angebot. Schreibt nur die Edge Function (Dienstschlüssel). Käufer und Verkäufer dürfen ihn lesen.
--                       Geldbeträge in Cent. Das Geld liegt nach dem Bezahlen beim Verkäufer bei Stripe, Auszahlungen stehen dort auf
--                       „manuell“: freigegeben wird erst nach Zustellung + 2 Tagen oder wenn der Käufer „Alles okay“ tippt (Schritt 2).
--   kauf_moeglich(o)  : ob der Käufer dieses Angebot in der App bezahlen kann, und der Stand eines schon angelegten Kaufs.
--                       Solange Bezahlen getestet wird, nur für Admins als Käufer, und nur wenn der Verkäufer Zahlungen annehmen kann.
--
-- Datensätze bleiben erhalten, auch wenn der Chat oder ein Konto gelöscht wird (Buchhaltung): Verweise werden dann leer.
-- Nochmal ausführen schadet nicht.

create table if not exists public.kauf (
  id               uuid primary key default gen_random_uuid(),
  offer_id         uuid unique references public.offer(id) on delete set null,
  thread_id        uuid references public.thread(id) on delete set null,
  listing_id       uuid references public.listing(id) on delete set null,
  item_id          text not null,
  buyer            uuid references auth.users(id) on delete set null,
  seller           uuid references auth.users(id) on delete set null,
  seller_account   text not null,                    -- Stripe-Konto des Verkäufers (Direct Charge)
  livemode         boolean not null default false,
  price_cents      int not null check (price_cents between 100 and 10000000),
  shipping_cents   int not null default 0 check (shipping_cents between 0 and 10000),
  protection_cents int not null check (protection_cents >= 0),   -- Käuferschutz: 2,8 % + 0,72 €, mindestens 1 €
  total_cents      int not null check (total_cents > 0),
  fee_cents        int not null default 0 check (fee_cents >= 0), -- application fee an JAWNZ (Käuferschutz minus geschätzte Stripe-Gebühr)
  payment_intent   text unique,
  status           text not null default 'offen'
                   check (status in ('offen', 'bezahlt', 'versendet', 'zugestellt', 'freigegeben', 'erstattet', 'abgebrochen')),
  address          jsonb,                             -- Lieferadresse: name, strasse, plz, ort
  carrier          text,
  tracking         text,
  paid_at          timestamptz,
  shipped_at       timestamptz,
  delivered_at     timestamptz,
  released_at      timestamptz,
  refunded_at      timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists kauf_buyer_idx  on public.kauf (buyer);
create index if not exists kauf_seller_idx on public.kauf (seller);
alter table public.kauf enable row level security;
revoke all on public.kauf from anon, authenticated;
grant select on public.kauf to authenticated;
drop policy if exists kauf_own on public.kauf;
create policy kauf_own on public.kauf for select to authenticated using (auth.uid() in (buyer, seller));

create or replace function public.kauf_moeglich(p_offer uuid) returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'bezahlbar', o.id is not null and o.status = 'accepted' and o.from_user = auth.uid() and public.is_admin()
                 and l.status in ('active', 'reserved') and coalesce(k.charges_enabled, false),
    'kauf', (select jsonb_build_object('id', x.id, 'status', x.status, 'total', x.total_cents, 'carrier', x.carrier, 'tracking', x.tracking,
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
