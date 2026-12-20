-- GymTrack: profile pictures gymbros see (netlify/profile-core.mjs). One row per account: a
-- built-in icon (preset) or a small photo (a data URL of at most 48 KB, the 256 px square the app
-- makes), and `v`, which changes with it so the picture's address changes too. Only the server
-- function (service role) reads or writes it; it shows a picture only to the account itself, its
-- gymbros and the people it shares a conversation with.
create table if not exists public.profiles (
  uid uuid primary key references auth.users(id) on delete cascade,
  preset text,
  photo text,
  v bigint not null default 0,
  updated_at timestamptz not null default now()
);
alter table public.profiles enable row level security;
grant select, insert, update, delete on public.profiles to service_role;
