-- GymTrack: social profiles (netlify/social-core.mjs). A profile someone chooses to make, private
-- or public, who follows whom, what they publish, the reactions and comments, and who blocked whom.
-- Only the server function (service role) reads or writes these tables: RLS is on with no policy.
-- Every row goes with its account when the account is deleted.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Nothing existing is changed, except
-- that a support request may now also be a report.

-- Nobody has a row here, and so nobody can be found, until they make their profile.
create table if not exists public.social_profiles (
  uid        uuid primary key references auth.users (id) on delete cascade,
  handle     text not null unique check (handle ~ '^[a-z0-9][a-z0-9._]{2,19}$'),
  bio        text not null default '',
  visibility text not null default 'private' check (visibility in ('private', 'public')),
  lifts      jsonb not null default '[]'::jsonb,   -- the exercises shown on top, by id
  stats      jsonb not null default '{}'::jsonb,   -- what the app computed: lifts, weeks, records
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.follows (
  follower   uuid not null references auth.users (id) on delete cascade,
  followee   uuid not null references auth.users (id) on delete cascade,
  status     text not null default 'pending' check (status in ('pending', 'ok')),
  created_at timestamptz not null default now(),
  primary key (follower, followee),
  check (follower <> followee)
);
create index if not exists follows_followee on public.follows (followee, status);

create table if not exists public.posts (
  id         uuid primary key default gen_random_uuid(),
  uid        uuid not null references auth.users (id) on delete cascade,
  wid        text not null,                         -- the workout's id: published once
  body       text not null default '',
  data       jsonb not null default '{}'::jsonb,
  audience   text not null default 'all' check (audience in ('all', 'gymbros')),
  created_at timestamptz not null default now(),
  unique (uid, wid)
);
create index if not exists posts_uid on public.posts (uid, created_at desc);

create table if not exists public.post_reactions (
  post_id uuid not null references public.posts (id) on delete cascade,
  uid     uuid not null references auth.users (id) on delete cascade,
  emoji   text not null,
  primary key (post_id, uid, emoji)
);

create table if not exists public.post_comments (
  id         uuid primary key default gen_random_uuid(),
  post_id    uuid not null references public.posts (id) on delete cascade,
  uid        uuid not null references auth.users (id) on delete cascade,
  body       text not null,
  created_at timestamptz not null default now()
);
create index if not exists post_comments_post on public.post_comments (post_id, created_at);

create table if not exists public.user_blocks (
  uid        uuid not null references auth.users (id) on delete cascade,
  other      uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (uid, other)
);
create index if not exists user_blocks_other on public.user_blocks (other);

alter table public.social_profiles enable row level security;
alter table public.follows         enable row level security;
alter table public.posts           enable row level security;
alter table public.post_reactions  enable row level security;
alter table public.post_comments   enable row level security;
alter table public.user_blocks     enable row level security;

grant select, insert, update, delete on public.social_profiles, public.follows, public.posts,
  public.post_reactions, public.post_comments, public.user_blocks to service_role;

-- A report lands with the support requests, for the support account.
alter table public.support_requests drop constraint if exists support_requests_topic_check;
alter table public.support_requests add constraint support_requests_topic_check
  check (topic in ('bug', 'question', 'idea', 'proposal', 'thanks', 'report'));
