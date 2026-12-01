-- MINI POS Project Pulse: add an existing Supabase Auth user to the Admin allow-list.
-- 1) First create this user in Supabase Dashboard -> Authentication -> Users.
-- 2) Replace the email below, then run this query in SQL Editor.
-- 3) This does NOT create/reset the Auth password; it only grants project-admin access.

insert into public.project_admins (user_id)
select id
from auth.users
where lower(email) = lower('haliqksp@gmail.com')
limit 1
on conflict (user_id) do nothing;

-- Verify the allow-list entry:
select u.id, u.email, pa.created_at as admin_since
from auth.users u
join public.project_admins pa on pa.user_id = u.id
where lower(u.email) = lower('haliqksp@gmail.com');
