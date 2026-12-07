-- 塔台 · SIGMA TOWER — hotfix for create_room
-- Run this in Supabase → SQL Editor if create_room returns:
--   column reference "code" is ambiguous
--
-- Root cause: the function has an OUT column named `code`, and
-- `select ... from public.rooms where code = v_code` was ambiguous.
-- Fixed by qualifying `rooms.code`.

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

grant execute on function public.create_room(text, text) to authenticated;
revoke all on function public.create_room(text, text) from anon;
