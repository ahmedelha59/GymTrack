-- New Supabase projects grant nothing on new tables: the server function (service role) needs to
-- read and write the profile document, and a signed-in user may read their own row (RLS still
-- applies to them). The anonymous role gets nothing.
-- Run once in Supabase: SQL Editor > New query > paste > Run.

grant select, insert, update on public.user_state to service_role;
grant select on public.user_state to authenticated;
