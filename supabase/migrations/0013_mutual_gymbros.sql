-- GymTrack: gymbros are two people who follow each other (netlify/duo-core.mjs, docs/dev/
-- SOCIAL_PROFILES.md). There is no separate link to ask for any more.
-- Run once in Supabase after 0012_security.sql: SQL Editor > New query > paste > Run. Safe to run
-- again. Nothing is removed: the old links stay in public.gymbros, each one copied once.

-- 1. Someone's gymbros: whom they follow and who follows them back, unless either blocked the other.
create or replace function public.gymbro_ids(u uuid) returns setof uuid
  language sql stable security invoker set search_path = '' as
$$
  select f.followee
    from public.follows f
    join public.follows g on g.follower = f.followee and g.followee = f.follower and g.status = 'ok'
   where f.follower = u and f.status = 'ok'
     and not exists (
       select 1 from public.user_blocks b
        where (b.uid = f.follower and b.other = f.followee) or (b.uid = f.followee and b.other = f.follower))
$$;
revoke all on function public.gymbro_ids(uuid) from public, anon, authenticated;
grant execute on function public.gymbro_ids(uuid) to service_role;

-- 2. The gymbros of before follow each other from now on. The trigger also takes the links the
-- version online still makes until the new one is there. `moved_at` keeps a link from being copied
-- twice, so someone who stops following is not put back.
alter table public.gymbros add column if not exists moved_at timestamptz;

create or replace function public.gymbro_to_follows() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  if new.status = 'ok' and new.moved_at is null then
    insert into public.follows (follower, followee, status, created_at)
      select x.p, x.q, 'ok', new.created_at
        from (values (new.a, new.b), (new.b, new.a)) as x (p, q)
       where not exists (
         select 1 from public.user_blocks b
          where (b.uid = new.a and b.other = new.b) or (b.uid = new.b and b.other = new.a))
    on conflict (follower, followee) do update set status = 'ok';
    new.moved_at := now();
  end if;
  return new;
end
$$;
revoke all on function public.gymbro_to_follows() from public, anon, authenticated;

drop trigger if exists gymbro_to_follows on public.gymbros;
create trigger gymbro_to_follows before insert or update on public.gymbros
  for each row execute function public.gymbro_to_follows();

-- Until the new version is online, removing a gymbro in the old one ends it here too.
create or replace function public.gymbro_gone() returns trigger
  language plpgsql security definer set search_path = '' as
$$
begin
  delete from public.follows
   where old.status = 'ok' and ((follower = old.a and followee = old.b) or (follower = old.b and followee = old.a));
  return old;
end
$$;
revoke all on function public.gymbro_gone() from public, anon, authenticated;

drop trigger if exists gymbro_gone on public.gymbros;
create trigger gymbro_gone after delete on public.gymbros
  for each row execute function public.gymbro_gone();

update public.gymbros set status = status where status = 'ok' and moved_at is null;

-- 3. In a private conversation, only gymbros may send on the live channel ("is typing", a message
-- before it is saved). Reading what was said stays possible.
create or replace function public.chat_live_send_ok(c uuid) returns boolean
  language sql stable security definer set search_path = '' as
$$
  select public.chat_live_ok(c) and not exists (
    select 1 from public.chat_conversations v
      join public.chat_members o on o.conv_id = v.id and o.uid <> auth.uid()
     where v.id = c and v.kind = 'dm'
       and (select count(*) from public.follows f
             where f.status = 'ok'
               and ((f.follower = auth.uid() and f.followee = o.uid) or (f.follower = o.uid and f.followee = auth.uid()))) < 2)
$$;
revoke all on function public.chat_live_send_ok(uuid) from public, anon;
grant execute on function public.chat_live_send_ok(uuid) to authenticated;

drop policy if exists gt_chat_live_send on realtime.messages;
create policy gt_chat_live_send on realtime.messages for insert to authenticated
  with check (
    realtime.messages.extension = 'broadcast'
    and case when realtime.topic() ~ '^chat:[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
      then public.chat_live_send_ok(substr(realtime.topic(), 6)::uuid) else false end
  );
