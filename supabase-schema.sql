-- ============================================================
-- 塔台 · SIGMA TOWER — Supabase schema
-- Run this whole file in Supabase → SQL Editor.
--
-- Auth model: anonymous sign-in (recommended for 2 friends) or email magic link.
-- A room holds at most 2 members. All reads/writes are protected by RLS:
-- you can only see rooms you belong to, and you can only write your own check-ins.
-- ============================================================

create extension if not exists pgcrypto;

-- ------------------------------------------------------------
-- Tables
-- ------------------------------------------------------------

create table if not exists public.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null default '双人塔台',
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create table if not exists public.members (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text not null check (char_length(display_name) between 1 and 16),
  emoji text not null default '🦍',
  avatar_url text,
  color text not null default '#c8ff4d',
  created_at timestamptz not null default now(),
  unique (room_id, user_id)
);

-- Additive migration for projects created before avatars existed.
alter table public.members add column if not exists avatar_url text;

create table if not exists public.checkins (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  status text not null check (status in ('sigma', 'takeoff', 'sos')),
  note text not null default '',
  tags text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  unique (room_id, user_id, day)
);

create table if not exists public.nudges (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references public.rooms(id) on delete cascade,
  from_user uuid not null references auth.users(id) on delete cascade,
  to_user uuid not null references auth.users(id) on delete cascade,
  message text not null check (char_length(message) between 1 and 120),
  created_at timestamptz not null default now()
);

create index if not exists members_user_idx on public.members (user_id);
create index if not exists members_room_idx on public.members (room_id);
create index if not exists checkins_room_day_idx on public.checkins (room_id, day);
create index if not exists checkins_user_day_idx on public.checkins (user_id, day);
create index if not exists nudges_room_created_idx on public.nudges (room_id, created_at desc);

-- ------------------------------------------------------------
-- Membership helper
-- ------------------------------------------------------------

create or replace function public.is_room_member(p_room uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.members
    where room_id = p_room
      and user_id = auth.uid()
  );
$$;

-- ------------------------------------------------------------
-- RPC: create / join a room
-- ------------------------------------------------------------

create or replace function public.create_room(
  p_display_name text,
  p_emoji text default '🦍'
)
returns table (room_id uuid, code text)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_code text;
  v_room uuid;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if char_length(trim(p_display_name)) < 1 then
    raise exception 'NAME_REQUIRED';
  end if;

  loop
    v_code := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 8));
    -- qualify rooms.code: the function has an OUT column named "code",
    -- so an unqualified "code" is ambiguous in PL/pgSQL.
    exit when not exists (
      select 1 from public.rooms r where r.code = v_code
    );
  end loop;

  insert into public.rooms (code, created_by)
  values (v_code, auth.uid())
  returning id into v_room;

  insert into public.members (room_id, user_id, display_name, emoji)
  values (v_room, auth.uid(), left(trim(p_display_name), 16), left(p_emoji, 8));

  return query select v_room, v_code;
end;
$$;

create or replace function public.join_room(
  p_code text,
  p_display_name text,
  p_emoji text default '🐧'
)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_room uuid;
  v_count int;
begin
  if auth.uid() is null then
    raise exception 'NOT_AUTHENTICATED';
  end if;
  if char_length(trim(p_display_name)) < 1 then
    raise exception 'NAME_REQUIRED';
  end if;

  select id into v_room
  from public.rooms
  where code = upper(trim(p_code));

  if v_room is null then
    raise exception 'ROOM_NOT_FOUND';
  end if;

  if exists (
    select 1 from public.members
    where room_id = v_room and user_id = auth.uid()
  ) then
    return v_room;
  end if;

  select count(*) into v_count from public.members where room_id = v_room;
  if v_count >= 2 then
    raise exception 'ROOM_FULL';
  end if;

  insert into public.members (room_id, user_id, display_name, emoji)
  values (v_room, auth.uid(), left(trim(p_display_name), 16), left(p_emoji, 8));

  return v_room;
end;
$$;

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

-- ------------------------------------------------------------
-- RLS
-- ------------------------------------------------------------

alter table public.rooms enable row level security;
alter table public.members enable row level security;
alter table public.checkins enable row level security;
alter table public.nudges enable row level security;

drop policy if exists rooms_select_member on public.rooms;
create policy rooms_select_member on public.rooms
  for select using (public.is_room_member(id));

drop policy if exists members_select_member on public.members;
create policy members_select_member on public.members
  for select using (public.is_room_member(room_id));

drop policy if exists checkins_select_member on public.checkins;
create policy checkins_select_member on public.checkins
  for select using (public.is_room_member(room_id));

drop policy if exists checkins_insert_own on public.checkins;
create policy checkins_insert_own on public.checkins
  for insert with check (
    user_id = auth.uid()
    and public.is_room_member(room_id)
  );

drop policy if exists checkins_update_own on public.checkins;
create policy checkins_update_own on public.checkins
  for update using (
    user_id = auth.uid()
    and public.is_room_member(room_id)
  ) with check (
    user_id = auth.uid()
    and public.is_room_member(room_id)
  );

drop policy if exists checkins_delete_own on public.checkins;
create policy checkins_delete_own on public.checkins
  for delete using (
    user_id = auth.uid()
    and public.is_room_member(room_id)
  );

drop policy if exists nudges_select_member on public.nudges;
create policy nudges_select_member on public.nudges
  for select using (public.is_room_member(room_id));

drop policy if exists nudges_insert_member on public.nudges;
create policy nudges_insert_member on public.nudges
  for insert with check (
    from_user = auth.uid()
    and public.is_room_member(room_id)
    and exists (
      select 1
      from public.members m
      where m.room_id = nudges.room_id
        and m.user_id = nudges.to_user
    )
  );

-- ------------------------------------------------------------
-- Grants
-- Anonymous users get the authenticated role in Supabase.
-- ------------------------------------------------------------

grant usage on schema public to authenticated;
grant select on public.rooms, public.members, public.checkins, public.nudges to authenticated;
grant insert, update, delete on public.checkins to authenticated;
grant insert on public.nudges to authenticated;

grant execute on function public.is_room_member(uuid) to authenticated;
grant execute on function public.create_room(text, text) to authenticated;
grant execute on function public.join_room(text, text, text) to authenticated;
grant execute on function public.update_profile(text, text, text) to authenticated;

revoke all on function public.is_room_member(uuid) from anon;
revoke all on function public.create_room(text, text) from anon;
revoke all on function public.join_room(text, text, text) from anon;
revoke all on function public.update_profile(text, text, text) from anon;

-- ------------------------------------------------------------
-- Avatar storage
-- ------------------------------------------------------------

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

-- ------------------------------------------------------------
-- Realtime
-- ------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'checkins'
  ) then
    alter publication supabase_realtime add table public.checkins;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'nudges'
  ) then
    alter publication supabase_realtime add table public.nudges;
  end if;

  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'members'
  ) then
    alter publication supabase_realtime add table public.members;
  end if;
end $$;
