-- GymTrack: a session done together, published with both names (docs/dev/BATTLES.md).
-- Run once in Supabase (SQL Editor). Safe to run again.
--
-- with_uid is the person tagged; nothing of theirs is shown until with_status is 'ok'. duo is both
-- results as they stood when they said yes, written by the server from the chat's proposal (pid).

alter table public.posts add column if not exists with_uid uuid references auth.users (id) on delete set null;
alter table public.posts add column if not exists with_status text check (with_status in ('pending', 'ok'));
alter table public.posts add column if not exists pid text;
alter table public.posts add column if not exists duo jsonb;
create index if not exists posts_with on public.posts (with_uid, with_status, created_at desc) where with_uid is not null;

-- However the name leaves (refused, taken off, blocked, account deleted), their numbers leave too.
create or replace function public.posts_untag() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.with_uid is null then
    new.with_status := null;
    new.duo := null;
  end if;
  return new;
end $$;
revoke all on function public.posts_untag() from public, anon, authenticated;
drop trigger if exists posts_untag on public.posts;
create trigger posts_untag before insert or update on public.posts for each row execute function public.posts_untag();
