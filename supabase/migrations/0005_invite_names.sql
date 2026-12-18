-- GymTrack: who an invite was for ("Mehdi"), so Settings → Gymbros can list each invite as sent,
-- waiting or accepted (netlify/duo-core.mjs). Invites made before this have no name.
-- Run once in Supabase: SQL Editor > New query > paste > Run. Changes nothing else.
alter table public.gymbro_invites add column if not exists name text;
create index if not exists gymbro_invites_from_created on public.gymbro_invites (from_uid, created_at desc);
