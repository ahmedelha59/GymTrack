-- GymTrack push notifications (netlify/push-core.mjs). Only the server function touches these
-- tables (service role); RLS is on with no policy, so nobody else can read or write them.
-- Run once in Supabase: SQL Editor > New query > paste > Run.
-- Then run supabase/push-cron.local.sql (made for you locally, never committed: it holds a secret).

-- One row per browser that turned notifications on.
create table if not exists public.push_subs (
  endpoint   text primary key,
  uid        uuid not null references auth.users (id) on delete cascade,
  p256dh     text not null,
  auth       text not null,
  device_id  text,
  created_at timestamptz not null default now()
);
create index if not exists push_subs_uid on public.push_subs (uid);

-- Rest timers waiting to ring: one per browser, replaced by the next rest, removed when sent.
create table if not exists public.push_timers (
  uid       uuid not null references auth.users (id) on delete cascade,
  device_id text not null default '',
  due_at    timestamptz not null,
  next      text,
  lang      text,
  primary key (uid, device_id)
);
create index if not exists push_timers_due on public.push_timers (due_at);

-- What already went out today, so a reminder is sent once per local date.
create table if not exists public.push_log (
  uid           uuid primary key references auth.users (id) on delete cascade,
  last_reminder text,
  last_nudge    text,
  last_checkin  text
);

alter table public.push_subs   enable row level security;
alter table public.push_timers enable row level security;
alter table public.push_log    enable row level security;

grant select, insert, update, delete on public.push_subs, public.push_timers, public.push_log to service_role;
