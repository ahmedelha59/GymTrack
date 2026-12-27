-- GymTrack: the owner's admin panel, step 1 (docs/dev/ADMIN.md). Run once in Supabase: SQL Editor >
-- New query > paste > Run. Safe to run again. No data is changed or removed.
--
-- What is measured from here on, as numbers only: how long the app is open per person and per day,
-- who has it open now, and what the Coach's questions cost. Server only, like every table here.

-- 1. Time in the app, one row per person and day (the day in Paris).
create table if not exists public.app_use (
  uid   uuid not null references auth.users (id) on delete cascade,
  day   date not null,
  secs  integer not null default 0,
  opens integer not null default 0,
  primary key (uid, day)
);
create index if not exists app_use_day on public.app_use (day);

-- 2. Who is there now: 'on' (app open), 'train' (a workout running) or 'off' (left).
create table if not exists public.app_presence (
  uid       uuid primary key references auth.users (id) on delete cascade,
  seen_at   timestamptz not null default now(),
  state     text not null default 'on' check (state in ('on', 'train', 'off')),
  device    text not null default '' check (device in ('', 'iphone', 'android', 'pc')),
  installed boolean not null default false
);

-- 3. The Coach's use of the Claude key, one row per person and day. Never what was asked.
create table if not exists public.coach_use (
  uid        uuid not null references auth.users (id) on delete cascade,
  day        date not null,
  calls      integer not null default 0,
  tok_in     bigint not null default 0,
  tok_read   bigint not null default 0,
  tok_write  bigint not null default 0,
  tok_out    bigint not null default 0,
  usd        numeric(14, 8) not null default 0,
  primary key (uid, day)
);
create index if not exists coach_use_day on public.coach_use (day);

-- 4. What was done in the admin panel, and refused at its door.
create table if not exists public.admin_log (
  id     bigint generated always as identity primary key,
  at     timestamptz not null default now(),
  uid    uuid references auth.users (id) on delete set null,
  action text not null,
  detail jsonb not null default '{}'::jsonb
);

alter table public.app_use      enable row level security;
alter table public.app_presence enable row level security;
alter table public.coach_use    enable row level security;
alter table public.admin_log    enable row level security;
revoke all on public.app_use, public.app_presence, public.coach_use, public.admin_log from public, anon, authenticated;
grant select, insert, update, delete on public.app_use, public.app_presence, public.coach_use to service_role;
grant select, insert on public.admin_log to service_role;

-- One sign of life from an open app: `secs` more seconds on screen. Never more than the time that
-- really went by since the last one, so two devices at once, or a made-up number, do not add up.
create or replace function public.use_add(u uuid, secs integer, st text, dev text, inst boolean, fresh boolean) returns void
  language plpgsql security invoker set search_path = '' as
$$
declare
  before timestamptz;
  n integer;
begin
  select p.seen_at into before from public.app_presence p where p.uid = u for update;
  n := greatest(0, least(coalesce(secs, 0), 900));
  if before is not null then n := least(n, greatest(0, ceil(extract(epoch from now() - before)))::integer); end if;
  insert into public.app_presence as p (uid, seen_at, state, device, installed) values (u, now(), st, dev, inst)
    on conflict (uid) do update set seen_at = now(), state = excluded.state, device = excluded.device, installed = excluded.installed;
  insert into public.app_use as t (uid, day, secs, opens)
    values (u, (now() at time zone 'Europe/Paris')::date, n, case when fresh then 1 else 0 end)
    on conflict (uid, day) do update set secs = least(t.secs + excluded.secs, 86400), opens = t.opens + excluded.opens;
end
$$;

create or replace function public.coach_add(u uuid, i bigint, r bigint, w bigint, o bigint, cost numeric) returns void
  language sql security invoker set search_path = '' as
$$
  insert into public.coach_use as t (uid, day, calls, tok_in, tok_read, tok_write, tok_out, usd)
    values (u, (now() at time zone 'Europe/Paris')::date, 1, i, r, w, o, cost)
    on conflict (uid, day) do update set calls = t.calls + 1, tok_in = t.tok_in + excluded.tok_in, tok_read = t.tok_read + excluded.tok_read,
      tok_write = t.tok_write + excluded.tok_write, tok_out = t.tok_out + excluded.tok_out, usd = t.usd + excluded.usd
$$;

-- Everything the panel shows, counted here so that no training document leaves the database: per
-- person, how many workouts and on which of the last `span` days, never what is in them.
create or replace function public.admin_data(span integer default 30) returns jsonb
  language sql stable security invoker set search_path = '' as
$$
  with t as (select (now() at time zone 'Europe/Paris')::date as today),
  wd as (
    select s.uid, left(e ->> 'd', 10) as day, count(*)::integer as n
      from public.user_state s
      cross join lateral jsonb_array_elements(case when jsonb_typeof(s.state -> 'workouts') = 'array' then s.state -> 'workouts' else '[]'::jsonb end) e
     where e ->> 'd' ~ '^\d{4}-\d{2}-\d{2}'
     group by 1, 2
  ),
  w as (
    select wd.uid, sum(wd.n)::integer as n, max(wd.day) as last,
           coalesce(jsonb_object_agg(wd.day, wd.n) filter (where wd.day > to_char(t.today - span, 'YYYY-MM-DD')), '{}'::jsonb) as days
      from wd cross join t group by wd.uid
  ),
  u as (
    select a.uid, jsonb_object_agg(a.day::text, jsonb_build_array(a.secs, a.opens)) as days
      from public.app_use a cross join t where a.day > t.today - span group by a.uid
  ),
  c as (
    select a.uid, jsonb_object_agg(a.day::text, jsonb_build_array(a.calls, a.tok_in, a.tok_read, a.tok_write, a.tok_out, a.usd)) as days
      from public.coach_use a cross join t where a.day > t.today - span group by a.uid
  )
  select jsonb_build_object(
    'today', (select today::text from t),
    'since', (select min(day)::text from public.app_use),
    'work', coalesce((select jsonb_object_agg(w.uid, jsonb_build_object('n', w.n, 'last', w.last, 'days', w.days)) from w), '{}'::jsonb),
    'use', coalesce((select jsonb_object_agg(u.uid, u.days) from u), '{}'::jsonb),
    'coach', coalesce((select jsonb_object_agg(c.uid, c.days) from c), '{}'::jsonb),
    'seen', coalesce((select jsonb_object_agg(p.uid, jsonb_build_object('at', p.seen_at, 'st', p.state, 'dev', p.device, 'app', p.installed)) from public.app_presence p), '{}'::jsonb),
    'saved', coalesce((select jsonb_object_agg(s.uid, s.updated_at) from public.user_state s), '{}'::jsonb),
    'invites', coalesce((select jsonb_agg(jsonb_build_array(i.from_uid, i.used_by, i.used_at is not null)) from public.gymbro_invites i), '[]'::jsonb),
    'push', coalesce((select jsonb_agg(distinct s.uid) from public.push_subs s), '[]'::jsonb)
  )
$$;

revoke all on function public.use_add(uuid, integer, text, text, boolean, boolean) from public, anon, authenticated;
revoke all on function public.coach_add(uuid, bigint, bigint, bigint, bigint, numeric) from public, anon, authenticated;
revoke all on function public.admin_data(integer) from public, anon, authenticated;
grant execute on function public.use_add(uuid, integer, text, text, boolean, boolean) to service_role;
grant execute on function public.coach_add(uuid, bigint, bigint, bigint, bigint, numeric) to service_role;
grant execute on function public.admin_data(integer) to service_role;
