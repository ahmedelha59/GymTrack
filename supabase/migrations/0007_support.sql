-- GymTrack: "Contact support". A request becomes a message in a conversation between the user and
-- the support account (SUPPORT_EMAIL in Netlify), so it is answered from the app like any chat,
-- and is also kept here, one row per request, for the admin space to come.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Nothing existing changes.

-- A support conversation: one per user, between them and the support account.
alter table public.chat_conversations drop constraint if exists chat_conversations_kind_check;
alter table public.chat_conversations add constraint chat_conversations_kind_check check (kind in ('dm', 'group', 'support'));

create table if not exists public.support_requests (
  id         uuid primary key default gen_random_uuid(),
  uid        uuid not null references auth.users (id) on delete cascade,
  conv_id    uuid references public.chat_conversations (id) on delete set null,
  msg_id     uuid references public.chat_messages (id) on delete set null,
  topic      text not null check (topic in ('bug', 'question', 'idea', 'proposal', 'thanks')),
  body       text not null,
  info       jsonb not null default '{}'::jsonb,
  status     text not null default 'open' check (status in ('open', 'done')),
  created_at timestamptz not null default now()
);
create index if not exists support_requests_uid on public.support_requests (uid, created_at desc);
create index if not exists support_requests_open on public.support_requests (created_at desc) where status = 'open';

-- Only the server (the secret key) reads and writes it: no policy for anyone else.
alter table public.support_requests enable row level security;
-- New Supabase projects grant nothing on new tables: the server function (service role) needs it.
grant select, insert, update, delete on public.support_requests to service_role;
