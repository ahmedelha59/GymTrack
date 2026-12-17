-- GymTrack gymbros and sessions together (netlify/duo-core.mjs). Only the server function touches
-- these tables (service role); RLS is on with no policy, so nobody else can read or write them.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

-- One-use invite codes a member hands a friend. Signing up with one links the two as gymbros.
create table if not exists public.gymbro_invites (
  code       text primary key,
  from_uid   uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  used_by    uuid references auth.users (id) on delete set null,
  used_at    timestamptz
);
create index if not exists gymbro_invites_from on public.gymbro_invites (from_uid);

-- One row per pair of friends, the smaller uid in `a`. Pending until the other one accepts.
create table if not exists public.gymbros (
  a            uuid not null references auth.users (id) on delete cascade,
  b            uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending' check (status in ('pending', 'ok')),
  requested_by uuid not null references auth.users (id) on delete cascade,
  created_at   timestamptz not null default now(),
  primary key (a, b),
  check (a < b)
);
create index if not exists gymbros_b on public.gymbros (b);

-- The session each member has in progress, as a small summary, for their gymbros to follow.
create table if not exists public.live_sessions (
  uid        uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null,
  updated_at timestamptz not null default now()
);

alter table public.gymbro_invites enable row level security;
alter table public.gymbros        enable row level security;
alter table public.live_sessions  enable row level security;

grant select, insert, update, delete on public.gymbro_invites, public.gymbros, public.live_sessions to service_role;
