-- GymTrack: subscriptions (docs/dev/ADMIN.md, step 3). Run once in Supabase after 0015:
-- SQL Editor > New query > paste > Run. Safe to run again. No data is changed or removed, and
-- everything stays free: the sale is closed until it is opened in the panel.

-- 1. The offer: one row.
create table if not exists public.pro_settings (
  id       integer primary key default 1 check (id = 1),
  open     boolean not null default false,
  month    numeric(8, 2) check (month is null or month >= 1),
  year     numeric(8, 2) check (year is null or year >= 1),
  trial    integer not null default 7 check (trial between 0 and 90),
  free     integer not null default 10 check (free between 0 and 1000),
  feats    text[] not null default '{coach,stats,nutrition,ads}',
  -- The owner's own checks before the sale can open.
  licence  boolean not null default false,
  status   boolean not null default false,
  -- People a day before the owner is told it is time; told once, looked at once a day.
  goal     integer not null default 100 check (goal > 0),
  told     boolean not null default false,
  goal_day date
);
insert into public.pro_settings (id) values (1) on conflict (id) do nothing;

-- 2. Access given by the owner, or paid by hand. No end: for life.
create table if not exists public.plans (
  uid   uuid primary key references auth.users (id) on delete cascade,
  kind  text not null check (kind in ('gift', 'hand')),
  until timestamptz,
  since timestamptz not null default now()
);

-- 3. Card subscriptions, as Stripe last described them. No card number is ever here.
create table if not exists public.stripe_subs (
  id       text primary key,
  uid      uuid not null references auth.users (id) on delete cascade,
  customer text not null,
  status   text not null,
  per      text not null check (per in ('month', 'year')),
  eur      numeric(8, 2) not null default 0,
  until    timestamptz,
  ending   boolean not null default false,
  live     boolean not null default true,
  since    timestamptz not null default now(),
  ended_at timestamptz
);
create index if not exists stripe_subs_uid on public.stripe_subs (uid);

-- 4. What was paid by hand. Kept when the account goes, for the accounts.
create table if not exists public.pro_payments (
  id     bigint generated always as identity primary key,
  uid    uuid references auth.users (id) on delete set null,
  at     timestamptz not null default now(),
  eur    numeric(8, 2) not null check (eur >= 0),
  how    text not null,
  months integer not null
);

-- 5. An invitation may carry access: 'life', '1m', '3m' or '1y'.
alter table public.gymbro_invites add column if not exists gift text check (gift in ('life', '1m', '3m', '1y'));

alter table public.pro_settings enable row level security;
alter table public.plans        enable row level security;
alter table public.stripe_subs  enable row level security;
alter table public.pro_payments enable row level security;
revoke all on public.pro_settings, public.plans, public.stripe_subs, public.pro_payments from public, anon, authenticated;
grant select, insert, update, delete on public.pro_settings, public.plans, public.stripe_subs to service_role;
grant select, insert on public.pro_payments to service_role;

-- 6. Whether this account has everything now. A card has 3 days to be renewed.
create or replace function public.is_pro(u uuid) returns boolean
  language sql stable security invoker set search_path = '' as
$$
  select exists (select 1 from public.plans p where p.uid = u and (p.until is null or p.until > now()))
      or exists (select 1 from public.stripe_subs s where s.uid = u and s.status in ('trialing', 'active', 'past_due') and s.until + interval '3 days' > now())
$$;

-- 7. All there is to know about one account's access, in one read.
create or replace function public.pro_of(u uuid) returns jsonb
  language sql stable security invoker set search_path = '' as
$$
  select jsonb_build_object(
    'pro', public.is_pro(u),
    'plan', (select jsonb_build_object('kind', p.kind, 'until', p.until) from public.plans p where p.uid = u and (p.until is null or p.until > now())),
    'sub', (select jsonb_build_object('id', s.id, 'customer', s.customer, 'status', s.status, 'per', s.per, 'eur', s.eur, 'until', s.until, 'ending', s.ending)
              from public.stripe_subs s where s.uid = u and s.status in ('trialing', 'active', 'past_due') order by s.since desc limit 1),
    'had', exists (select 1 from public.stripe_subs s where s.uid = u),
    'used', coalesce((select sum(c.calls) from public.coach_use c where c.uid = u and c.day >= date_trunc('month', (now() at time zone 'Europe/Paris')::date)::date), 0)
  )
$$;

-- 8. The Coach's gate, with the free requests of the month ('pro') and meals ('pro-meal').
drop function if exists public.coach_gate(uuid);
create or replace function public.coach_gate(u uuid, meal boolean default false) returns text
  language sql stable security invoker set search_path = '' as
$$
  with t as (select (now() at time zone 'Europe/Paris')::date as today),
       p as (select x.free, x.feats, x.open and not public.is_pro(u) as shut from public.pro_settings x where x.id = 1)
  select case
    when not coalesce((select s.coach from public.app_settings s where s.id = 1), true) then 'off'
    when meal and coalesce((select p.shut and 'nutrition' = any (p.feats) from p), false) then 'pro-meal'
    when coalesce((select p.shut and 'coach' = any (p.feats)
           and coalesce((select sum(c.calls) from public.coach_use c where c.uid = u and c.day >= date_trunc('month', t.today)::date), 0) >= p.free from p), false) then 'pro'
    when coalesce((select c.calls from public.coach_use c where c.uid = u and c.day = t.today), 0)
         >= coalesce((select a.coach_day from public.admin_users a where a.uid = u), 2147483647) then 'limit'
    when coalesce((select sum(c.usd) from public.coach_use c where c.day >= date_trunc('month', t.today)::date), 0)
         >= (select s.coach_budget from public.app_settings s where s.id = 1) then 'budget'
    else '' end
  from t
$$;

-- 9. People a day, on average over the last 7 full days.
create or replace function public.people_a_day() returns numeric
  language sql stable security invoker set search_path = '' as
$$
  select round(count(*) / 7.0, 1) from public.app_use a, (select (now() at time zone 'Europe/Paris')::date as today) t
   where a.day >= t.today - 7 and a.day < t.today
$$;

revoke all on function public.is_pro(uuid) from public, anon, authenticated;
revoke all on function public.pro_of(uuid) from public, anon, authenticated;
revoke all on function public.coach_gate(uuid, boolean) from public, anon, authenticated;
revoke all on function public.people_a_day() from public, anon, authenticated;
grant execute on function public.is_pro(uuid) to service_role;
grant execute on function public.pro_of(uuid) to service_role;
grant execute on function public.coach_gate(uuid, boolean) to service_role;
grant execute on function public.people_a_day() to service_role;
