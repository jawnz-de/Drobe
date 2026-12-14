-- 0082: Bezahlen mit Stripe, Etappe 1: Verkäufer richten ihre Auszahlungen ein (Stripe Connect, Express-Konto).
-- Im Supabase-Dashboard unter "SQL Editor" ausführen. Danach die Edge Function "stripe-connect" bereitstellen
-- (supabase/functions/stripe-connect) und das Geheimnis STRIPE_SECRET_KEY setzen (erst der Testschlüssel sk_test_…).
--
--   stripe_konto        : je Nutzer das verbundene Stripe-Konto und sein letzter bekannter Stand.
--                         Schreibt nur die Edge Function (Dienstschlüssel), die App liest über stripe_konto_status().
--   stripe_konto_status : Stand für die Einstellungen. `sichtbar` sagt, ob der Bereich „Auszahlungen“ gezeigt wird:
--                         solange Bezahlen noch getestet wird, nur für Admins. Zum Start wird daraus `true`.
--
-- Nochmal ausführen schadet nicht.

create table if not exists public.stripe_konto (
  user_id           uuid primary key references auth.users(id) on delete cascade,
  account_id        text not null unique,
  livemode          boolean not null default false,
  details_submitted boolean not null default false,
  charges_enabled   boolean not null default false,
  payouts_enabled   boolean not null default false,
  faellig           int not null default 0,          -- wie viele Angaben Stripe gerade noch verlangt
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.stripe_konto enable row level security;
revoke all on public.stripe_konto from anon, authenticated;

create or replace function public.stripe_konto_status() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'sichtbar', public.is_admin(),
    'konto', k.account_id is not null,
    'livemode', coalesce(k.livemode, false),
    'details_submitted', coalesce(k.details_submitted, false),
    'charges_enabled', coalesce(k.charges_enabled, false),
    'payouts_enabled', coalesce(k.payouts_enabled, false),
    'faellig', coalesce(k.faellig, 0)
  )
  from (select 1) x
  left join public.stripe_konto k on k.user_id = auth.uid()
$$;
revoke all on function public.stripe_konto_status() from public, anon;
grant execute on function public.stripe_konto_status() to authenticated;
