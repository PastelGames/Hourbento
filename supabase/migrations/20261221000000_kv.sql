-- Day Planner sync: one row per synced key per user (a day, a weekday of the
-- default week, the palettes, the calendar list). Newest client edit wins.

create table public.kv (
  user_id   uuid        not null default auth.uid() references auth.users (id) on delete cascade,
  key       text        not null check (key ~ '^(\d{4}-\d{2}-\d{2}|tpl-[0-6]|palettes|calendars)$'),
  value     jsonb       not null check (octet_length(value::text) < 262144),
  client_ts bigint      not null, -- when the edit was made, on the device (ms)
  server_ts timestamptz not null default now(), -- when the server got it (for "what changed since")
  primary key (user_id, key)
);

create index kv_user_changed on public.kv (user_id, server_ts);

alter table public.kv enable row level security;

-- People only ever see and change their own rows.
create policy "kv: own rows" on public.kv
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Upload a batch; a row is only replaced by a newer edit.
create or replace function public.put_kv(rows jsonb)
returns void
language sql
security invoker
set search_path = ''
as $$
  insert into public.kv (user_id, key, value, client_ts, server_ts)
  select auth.uid(), r ->> 'key', r -> 'value', (r ->> 'client_ts')::bigint, now()
  from jsonb_array_elements(rows) as r
  on conflict (user_id, key) do update
    set value = excluded.value, client_ts = excluded.client_ts, server_ts = now()
    where public.kv.client_ts < excluded.client_ts;
$$;

revoke execute on function public.put_kv(jsonb) from public, anon;
grant execute on function public.put_kv(jsonb) to authenticated;

-- In-app account deletion (required by the App Store and Google Play).
-- Removing the auth user cascades to their rows.
create or replace function public.delete_account()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = auth.uid();
$$;

revoke execute on function public.delete_account() from public, anon;
grant execute on function public.delete_account() to authenticated;

-- Live updates to other devices (rows still filtered by the policy above).
alter publication supabase_realtime add table public.kv;
