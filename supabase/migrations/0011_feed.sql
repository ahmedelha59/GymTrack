-- GymTrack: the news feed (netlify/social-core.mjs, docs/dev/FEED.md). A date on reactions, when
-- someone last opened their activity, when they were last told of reactions, and the people they
-- do not want in their feed or among the suggestions.
-- Only the server function (service role) reads or writes these tables: RLS is on with no policy.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Nothing existing is deleted.

-- Reactions already given are dated now, the same instant as activity_seen: none shows as new.
alter table public.post_reactions  add column if not exists created_at timestamptz not null default now();
alter table public.social_profiles add column if not exists activity_seen timestamptz not null default now();
alter table public.social_profiles add column if not exists react_push_at timestamptz;

create table if not exists public.social_hidden (
  uid        uuid not null references auth.users (id) on delete cascade,
  other      uuid not null references auth.users (id) on delete cascade,
  kind       text not null check (kind in ('feed', 'suggest')),
  created_at timestamptz not null default now(),
  primary key (uid, other, kind)
);
alter table public.social_hidden enable row level security;
grant select, insert, update, delete on public.social_hidden to service_role;
