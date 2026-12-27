-- GymTrack: the owner's admin panel, step 2 (docs/dev/ADMIN.md). Run once in Supabase after 0014:
-- SQL Editor > New query > paste > Run. Safe to run again. No data is changed or removed.

-- 1. The switches of the whole app: one row. Everything open until it is changed in the panel.
create table if not exists public.app_settings (
  id           integer primary key default 1 check (id = 1),
  signups      boolean not null default true,
  invites      boolean not null default true,
  coach        boolean not null default true,
  maintenance  boolean not null default false,
  note         text not null default '',
  coach_budget numeric(10, 2) check (coach_budget is null or coach_budget >= 0)
);
insert into public.app_settings (id) values (1) on conflict (id) do nothing;

-- 2. What is set for one person: how many Coach requests a day (none here: the usual limit).
create table if not exists public.admin_users (
  uid       uuid primary key references auth.users (id) on delete cascade,
  coach_day integer check (coach_day is null or coach_day between 0 and 1000)
);

-- 3. A code to choose a new password with: one per person, only its hash, for a day, a few tries.
create table if not exists public.reset_codes (
  uid        uuid primary key references auth.users (id) on delete cascade,
  hash       text not null,
  expires_at timestamptz not null,
  tries      integer not null default 0
);

alter table public.app_settings enable row level security;
alter table public.admin_users  enable row level security;
alter table public.reset_codes  enable row level security;
revoke all on public.app_settings, public.admin_users, public.reset_codes from public, anon, authenticated;
grant select, insert, update, delete on public.app_settings, public.admin_users, public.reset_codes to service_role;

-- May this person ask the Coach now? '' yes, else why not: 'off' for everyone, 'limit' their own
-- for today, 'budget' this month's money is spent. Days and months are Paris ones.
create or replace function public.coach_gate(u uuid) returns text
  language sql stable security invoker set search_path = '' as
$$
  with t as (select (now() at time zone 'Europe/Paris')::date as today)
  select case
    when not coalesce((select s.coach from public.app_settings s where s.id = 1), true) then 'off'
    when coalesce((select c.calls from public.coach_use c where c.uid = u and c.day = t.today), 0)
         >= coalesce((select a.coach_day from public.admin_users a where a.uid = u), 2147483647) then 'limit'
    when coalesce((select sum(c.usd) from public.coach_use c where c.day >= date_trunc('month', t.today)::date), 0)
         >= (select s.coach_budget from public.app_settings s where s.id = 1) then 'budget'
    else '' end
  from t
$$;

-- A try at a reset code, counted as it is made: true for the right one, which is then gone.
create or replace function public.reset_take(u uuid, h text) returns boolean
  language plpgsql security invoker set search_path = '' as
$$
declare
  ok boolean;
begin
  update public.reset_codes r set tries = r.tries + 1
   where r.uid = u and r.expires_at > now() and r.tries < 5
   returning r.hash = h into ok;
  if ok then delete from public.reset_codes r where r.uid = u; end if;
  return coalesce(ok, false);
end
$$;

revoke all on function public.coach_gate(uuid) from public, anon, authenticated;
revoke all on function public.reset_take(uuid, text) from public, anon, authenticated;
grant execute on function public.coach_gate(uuid) to service_role;
grant execute on function public.reset_take(uuid, text) to service_role;
