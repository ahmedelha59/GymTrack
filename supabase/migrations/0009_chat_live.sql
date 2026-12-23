-- GymTrack: the chat's live channel (frontend/src/lib/chat.js startLive). One private Realtime
-- broadcast channel per conversation, "chat:<conversation id>", for "… is typing" and a message on
-- its way before it is saved. Only the members of that conversation may listen or send on it.
-- Run once in Supabase: SQL Editor → New query → paste → Run. Nothing in your data changes.

drop policy if exists gt_chat_live_read on realtime.messages;
create policy gt_chat_live_read on realtime.messages for select to authenticated
  using (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() ~ '^chat:[0-9a-f-]{36}$'
    and public.chat_is_member(substr(realtime.topic(), 6)::uuid)
  );

drop policy if exists gt_chat_live_send on realtime.messages;
create policy gt_chat_live_send on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and realtime.topic() ~ '^chat:[0-9a-f-]{36}$'
    and public.chat_is_member(substr(realtime.topic(), 6)::uuid)
  );
