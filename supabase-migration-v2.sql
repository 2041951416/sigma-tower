-- ============================================================
-- 塔台 · SIGMA TOWER — v2 migration
-- Account registration + avatar upload.
-- Run this once in Supabase → SQL Editor on the existing project.
-- ============================================================

-- 1) Avatar URL on members
alter table public.members add column if not exists avatar_url text;

-- 2) update_profile now accepts an optional avatar URL.
--    Two-argument calls still work because the third argument has a default.
drop function if exists public.update_profile(text, text);

create or replace function public.update_profile(
  p_display_name text,
  p_emoji text default '🦍',
  p_avatar_url text default null
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if char_length(trim(p_display_name)) < 1 then
    raise exception 'NAME_REQUIRED';
  end if;

  update public.members
  set display_name = left(trim(p_display_name), 16),
      emoji = left(p_emoji, 8),
      avatar_url = case
        when p_avatar_url is null then avatar_url
        when p_avatar_url = '' then null
        else left(p_avatar_url, 500)
      end
  where user_id = auth.uid();
end;
$$;

grant execute on function public.update_profile(text, text, text) to authenticated;
revoke all on function public.update_profile(text, text, text) from anon;

-- 3) Public avatars bucket + owner-only writes
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true)
on conflict (id) do update set public = true;

drop policy if exists "avatars read" on storage.objects;
create policy "avatars read" on storage.objects
  for select using (bucket_id = 'avatars');

drop policy if exists "avatars insert own" on storage.objects;
create policy "avatars insert own" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars update own" on storage.objects;
create policy "avatars update own" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  )
  with check (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists "avatars delete own" on storage.objects;
create policy "avatars delete own" on storage.objects
  for delete to authenticated using (
    bucket_id = 'avatars'
    and (storage.foldername(name))[1] = auth.uid()::text
  );
