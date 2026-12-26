-- GymTrack: security pass (docs/dev/SECURITY.md). Run once in Supabase: SQL Editor > New query >
-- paste > Run. Safe to run again. No data is changed or removed.

-- 1. Attempt counters (netlify/security-core.mjs): how many times a key was used in its window.
-- Keys are hashes (an IP address or a name is never stored as such). Server only.
create table if not exists public.rate_limits (
  key      text primary key,
  hits     integer not null default 0,
  reset_at timestamptz not null
);
create index if not exists rate_limits_reset on public.rate_limits (reset_at);
alter table public.rate_limits enable row level security;
revoke all on public.rate_limits from public, anon, authenticated;
grant select, insert, update, delete on public.rate_limits to service_role;

-- Counts one use against each rule [{k: key, n: allowed, s: seconds}] in one atomic step, and
-- answers how many seconds to wait: 0 when every rule still allows it.
create or replace function public.rate_hit(rules jsonb) returns integer
  language plpgsql security invoker set search_path = '' as
$$
declare
  r record;
  h integer;
  sec integer;
  wait integer := 0;
begin
  for r in select x.k, x.n, x.s from jsonb_to_recordset(rules) as x(k text, n integer, s integer) order by x.k loop
    insert into public.rate_limits as t (key, hits, reset_at)
      values (r.k, 1, now() + make_interval(secs => r.s))
    on conflict (key) do update set
      hits     = case when t.reset_at <= now() then 1 else least(t.hits + 1, 1000000) end,
      reset_at = case when t.reset_at <= now() then now() + make_interval(secs => r.s) else t.reset_at end
    returning t.hits, ceil(extract(epoch from t.reset_at - now()))::integer into h, sec;
    if h > r.n then wait := greatest(wait, sec, 1); end if;
  end loop;
  if random() < 0.01 then delete from public.rate_limits where reset_at < now() - interval '1 hour'; end if;
  return wait;
end
$$;
revoke all on function public.rate_hit(jsonb) from public, anon, authenticated;
grant execute on function public.rate_hit(jsonb) to service_role;

-- 2. The training document is only ever read through the server: no direct read, not even of one's
-- own row, so a stolen browser token gives no access to it.
drop policy if exists "read own state" on public.user_state;
revoke all on public.user_state from anon, authenticated;

-- 3. The chat's live channels. A member of a conversation, unless it is a private one and either of
-- the two blocked the other.
create or replace function public.chat_live_ok(c uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select exists (select 1 from public.chat_members m where m.conv_id = c and m.uid = auth.uid())
    and not exists (
      select 1 from public.chat_conversations v
        join public.chat_members o on o.conv_id = v.id and o.uid <> auth.uid()
        join public.user_blocks b on (b.uid = o.uid and b.other = auth.uid()) or (b.uid = auth.uid() and b.other = o.uid)
      where v.id = c and v.kind = 'dm')
$$;
revoke all on function public.chat_live_ok(uuid) from public, anon;
grant execute on function public.chat_live_ok(uuid) to authenticated;

drop policy if exists gt_chat_live_read on realtime.messages;
create policy gt_chat_live_read on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and case when realtime.topic() ~ '^chat:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then public.chat_live_ok(substr(realtime.topic(), 6)::uuid) else false end
  );
drop policy if exists gt_chat_live_send on realtime.messages;
create policy gt_chat_live_send on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and case when realtime.topic() ~ '^chat:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then public.chat_live_ok(substr(realtime.topic(), 6)::uuid) else false end
  );

-- The feed of new messages becomes a private channel too: signed-in accounts may listen (each one
-- still gets only the rows of its own conversations, chat_messages_read), nobody may send on it.
-- With this, "Allow public access" can be turned off in Realtime > Settings.
drop policy if exists gt_chat_feed_read on realtime.messages;
create policy gt_chat_feed_read on realtime.messages for select to authenticated
  using (realtime.messages.extension = 'broadcast' and realtime.topic() = 'chat_messages');
