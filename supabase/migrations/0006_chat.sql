-- GymTrack chat between gymbros (netlify/chat-core.mjs, docs/dev/GYMBROS_SOCIAL.md).
-- Every write goes through the server function (service role). The browser only *listens*, over
-- Supabase Realtime, signed in with its own access token: the select policies below let a member
-- see the rows of their own conversations and nothing else.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

-- A conversation: 'dm' between two gymbros (dm_key = the two uids, sorted, so there is only one),
-- or a named 'group'.
create table if not exists public.chat_conversations (
  id         uuid primary key default gen_random_uuid(),
  kind       text not null check (kind in ('dm', 'group')),
  name       text,
  dm_key     text unique,
  created_by uuid not null references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  last_at    timestamptz not null default now()
);

create table if not exists public.chat_members (
  conv_id   uuid not null references public.chat_conversations (id) on delete cascade,
  uid       uuid not null references auth.users (id) on delete cascade,
  joined_at timestamptz not null default now(),
  read_at   timestamptz not null default now(),
  -- Set while the conversation is on screen: no push for a message they are already reading.
  seen_at   timestamptz,
  primary key (conv_id, uid)
);
create index if not exists chat_members_uid on public.chat_members (uid);

-- One message: text, a shared performance ('perf'), or a session proposal ('proposal', whose
-- answer lives in `data` and is updated in place). `at` is the proposed time; `reminded` is set
-- when the one-hour reminder went out.
create table if not exists public.chat_messages (
  id         uuid primary key default gen_random_uuid(),
  conv_id    uuid not null references public.chat_conversations (id) on delete cascade,
  uid        uuid not null references auth.users (id) on delete cascade,
  kind       text not null default 'text' check (kind in ('text', 'perf', 'proposal')),
  body       text not null default '',
  data       jsonb not null default '{}'::jsonb,
  reactions  jsonb not null default '{}'::jsonb,
  at         timestamptz,
  reminded   boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists chat_messages_conv on public.chat_messages (conv_id, created_at desc);
create index if not exists chat_messages_due on public.chat_messages (at) where kind = 'proposal' and reminded = false;

alter table public.chat_conversations enable row level security;
alter table public.chat_members       enable row level security;
alter table public.chat_messages      enable row level security;

grant select, insert, update, delete on public.chat_conversations, public.chat_members, public.chat_messages to service_role;
grant select on public.chat_conversations, public.chat_members, public.chat_messages to authenticated;

-- Membership check that does not run the members policy again (it would recurse).
create or replace function public.chat_is_member(c uuid) returns boolean
  language sql stable security definer set search_path = public as
$$ select exists (select 1 from public.chat_members where conv_id = c and uid = auth.uid()) $$;
revoke all on function public.chat_is_member(uuid) from public;
grant execute on function public.chat_is_member(uuid) to authenticated;

drop policy if exists chat_conv_read on public.chat_conversations;
create policy chat_conv_read on public.chat_conversations for select to authenticated using (public.chat_is_member(id));
drop policy if exists chat_members_read on public.chat_members;
create policy chat_members_read on public.chat_members for select to authenticated using (public.chat_is_member(conv_id));
drop policy if exists chat_messages_read on public.chat_messages;
create policy chat_messages_read on public.chat_messages for select to authenticated using (public.chat_is_member(conv_id));

-- Realtime: new and changed messages reach the members who listen.
do $$ begin
  alter publication supabase_realtime add table public.chat_messages;
exception when duplicate_object then null; end $$;
