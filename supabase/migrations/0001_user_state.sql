-- GymTrack: one profile document per account, the same model as openGym's state-<uid>.json.
-- The frontend keeps its own sync (lib/sync-merge.js); the Netlify Function behind /api/data does
-- what api/server.js did (revision check, sync stamps) and stores the result here.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

create table if not exists public.user_state (
  uid        uuid primary key references auth.users (id) on delete cascade,
  state      jsonb  not null default '{}'::jsonb,
  rev        bigint not null default 0,
  wid        text,
  updated_at timestamptz not null default now()
);

-- Row level security: a signed-in user reads only their own row. Writes go through the Netlify
-- Function (service role, which bypasses RLS), so the revision check cannot be skipped from a browser.
alter table public.user_state enable row level security;

drop policy if exists "read own state" on public.user_state;
create policy "read own state" on public.user_state
  for select using (auth.uid() = uid);
