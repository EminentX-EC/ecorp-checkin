create table public.checkin_sync_lock (
 name text primary key,
 token uuid not null,
 expires_at timestamptz not null
);
alter table public.checkin_sync_lock enable row level security;
revoke all on public.checkin_sync_lock from public, anon, authenticated;
grant select, insert, update, delete on public.checkin_sync_lock to service_role;
create function public.claim_checkin_sync(lock_token uuid) returns boolean language sql set search_path = '' as $$
 with claim as (
  insert into public.checkin_sync_lock (name, token, expires_at) values ('sheets', lock_token, now() + interval '4 minutes')
  on conflict (name) do update set token=excluded.token, expires_at=excluded.expires_at
   where public.checkin_sync_lock.expires_at <= now()
  returning 1
 ) select exists (select from claim);
$$;
revoke execute on function public.claim_checkin_sync(uuid) from public, anon, authenticated;
grant execute on function public.claim_checkin_sync(uuid) to service_role;
