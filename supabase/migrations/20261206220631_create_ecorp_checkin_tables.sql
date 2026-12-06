create table public.employees (
 id uuid primary key default gen_random_uuid(),
 email text not null unique check (email = lower(btrim(email))),
 employee_id text not null,
 name text not null,
 department text not null default '',
 phone text not null default '',
 active boolean not null default true,
 updated_at timestamptz not null default now()
);
create table public.checkins (
 id uuid primary key default gen_random_uuid(),
 checkin_id uuid not null unique,
 email text not null references public.employees(email),
 timestamp timestamptz not null default now(),
 latitude double precision not null check (latitude between -90 and 90),
 longitude double precision not null check (longitude between -180 and 180),
 accuracy double precision not null check (accuracy >= 0 and accuracy < 'Infinity'::double precision),
 emotion text not null,
 emotion_reason text not null default '',
 survey boolean not null default false,
 created_at timestamptz not null default now(),
 sheet_synced_at timestamptz
);
create index checkins_pending_sheet_idx on public.checkins (created_at, id) where sheet_synced_at is null;
create index checkins_email_idx on public.checkins (email);
alter table public.employees enable row level security;
alter table public.checkins enable row level security;
revoke all on public.employees, public.checkins from public, anon, authenticated;
grant select, insert, update on public.employees, public.checkins to service_role;
