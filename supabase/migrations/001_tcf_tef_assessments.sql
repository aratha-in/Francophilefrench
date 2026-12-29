-- TCF/TEF Saturday Assessment Registration & Automatic Seat Allocation System
-- Run this migration in the Supabase SQL Editor (Project -> SQL Editor -> New query).
-- All dates represent Indian Standard Time (Asia/Kolkata).

create extension if not exists pgcrypto;

-- 1. Candidates
create table if not exists public.candidates (
  id uuid primary key default gen_random_uuid(),
  full_name text not null check (char_length(trim(full_name)) between 2 and 120),
  mobile_number text not null check (char_length(trim(mobile_number)) between 7 and 24),
  email text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint candidates_email_unique unique (email)
);

create index if not exists idx_candidates_email on public.candidates (lower(email));
create index if not exists idx_candidates_mobile on public.candidates (mobile_number);

-- 2. Examination Sessions (Saturdays only by default)
create table if not exists public.examination_sessions (
  id uuid primary key default gen_random_uuid(),
  examination_date date not null unique,
  start_time text not null default '12:00',
  end_time text not null default '15:00',
  maximum_capacity integer not null default 10 check (maximum_capacity between 1 and 100),
  registration_status text not null default 'Open'
    check (registration_status in ('Open', 'Full', 'Closed', 'Cancelled')),
  allocation_status text not null default 'Pending'
    check (allocation_status in ('Pending', 'Generated')),
  publication_status text not null default 'Unpublished'
    check (publication_status in ('Unpublished', 'Published')),
  next_roll_sequence integer not null default 1 check (next_roll_sequence >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  -- Enforce Saturday (PostgreSQL DOW: 0=Sunday ... 6=Saturday)
  constraint examination_sessions_saturday_check check (extract(dow from examination_date) = 6)
);

create index if not exists idx_exam_sessions_date on public.examination_sessions (examination_date);

-- 3. Registrations
create table if not exists public.registrations (
  id uuid primary key default gen_random_uuid(),
  candidate_id uuid not null references public.candidates (id) on delete restrict,
  examination_session_id uuid not null references public.examination_sessions (id) on delete restrict,
  roll_number text not null unique,
  assessment_type text not null check (assessment_type in ('TCF', 'TEF')),
  registration_status text not null default 'Confirmed'
    check (registration_status in ('Confirmed', 'Cancelled')),
  allocated_start_time text,
  allocated_end_time text,
  station_number integer check (station_number is null or station_number >= 1),
  notification_status text not null default 'Confirmation Pending'
    check (notification_status in (
      'Confirmation Pending',
      'Confirmation Sent',
      'Allocation Pending',
      'Allocation Sent',
      'Failed'
    )),
  registered_at timestamptz not null default now(),
  cancelled_at timestamptz,
  updated_at timestamptz not null default now(),
  constraint registrations_session_candidate_unique unique (examination_session_id, candidate_id)
);

create index if not exists idx_registrations_session on public.registrations (examination_session_id);
create index if not exists idx_registrations_roll on public.registrations (roll_number);
create index if not exists idx_registrations_type on public.registrations (assessment_type);

-- 4. Admin Settings (singleton row id = 1)
create table if not exists public.admin_settings (
  id integer primary key default 1 check (id = 1),
  assessment_duration integer not null default 15 check (assessment_duration between 5 and 180),
  buffer_duration integer not null default 0 check (buffer_duration between 0 and 60),
  number_of_stations integer not null default 1 check (number_of_stations between 1 and 20),
  registration_capacity integer not null default 10 check (registration_capacity between 1 and 100),
  examination_start_time text not null default '12:00',
  examination_end_time text not null default '15:00',
  allocation_strategy text not null default 'sequential'
    check (allocation_strategy in ('sequential', 'parallel')),
  automatic_allocation boolean not null default true,
  automatic_publication boolean not null default false,
  venue text not null default 'Francophile French, G.S Towers, 403, Himayat Nagar Rd, AP State Housing Board, Himayatnagar, Hyderabad, Telangana 500029',
  contact_email text not null default 'info@francophilefrench.com',
  contact_phone text not null default '+91 9000-266-171',
  updated_at timestamptz not null default now()
);

insert into public.admin_settings (id) values (1) on conflict (id) do nothing;

-- 5. Notification Audit Log
create table if not exists public.assessment_notifications (
  id uuid primary key default gen_random_uuid(),
  registration_id uuid references public.registrations (id) on delete set null,
  examination_session_id uuid references public.examination_sessions (id) on delete set null,
  recipient_email text not null,
  recipient_role text not null check (recipient_role in ('candidate', 'admin')),
  notification_type text not null check (notification_type in (
    'registration_confirmation',
    'time_allocation',
    'admin_new_registration',
    'admin_milestone_5',
    'admin_milestone_10',
    'admin_cancellation',
    'admin_schedule_generated'
  )),
  subject text not null,
  body_text text not null,
  delivery_status text not null check (delivery_status in ('sent', 'logged', 'failed')),
  provider text not null,
  error_message text,
  created_at timestamptz not null default now()
);

create index if not exists idx_assessment_notifications_session on public.assessment_notifications (examination_session_id);
create index if not exists idx_assessment_notifications_reg on public.assessment_notifications (registration_id);

-- 6. Atomic Registration RPC (row-level locking prevents race conditions past capacity)
create or replace function public.register_tcf_tef_candidate(
  p_full_name text,
  p_mobile_number text,
  p_email text,
  p_assessment_type text,
  p_examination_date date,
  p_default_capacity integer default 10,
  p_default_start_time text default '12:00',
  p_default_end_time text default '15:00'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_email text := lower(trim(p_email));
  v_name text := trim(p_full_name);
  v_mobile text := trim(p_mobile_number);
  v_session public.examination_sessions%rowtype;
  v_candidate_id uuid;
  v_confirmed_count integer;
  v_seq integer;
  v_roll text;
  v_reg public.registrations%rowtype;
  v_new_status text;
begin
  if p_assessment_type not in ('TCF', 'TEF') then
    raise exception 'INVALID_ASSESSMENT_TYPE' using errcode = '22023';
  end if;

  if extract(dow from p_examination_date) <> 6 then
    raise exception 'NOT_A_SATURDAY' using errcode = '22023';
  end if;

  -- Ensure session row exists, then lock it exclusively for this transaction
  insert into public.examination_sessions (
    examination_date, start_time, end_time, maximum_capacity
  )
  values (
    p_examination_date, p_default_start_time, p_default_end_time, p_default_capacity
  )
  on conflict (examination_date) do nothing;

  select * into v_session
  from public.examination_sessions
  where examination_date = p_examination_date
  for update;

  if v_session.registration_status = 'Cancelled' then
    raise exception 'SESSION_CANCELLED' using errcode = 'P0001';
  end if;

  if v_session.registration_status = 'Closed' then
    raise exception 'SESSION_CLOSED' using errcode = 'P0001';
  end if;

  -- Upsert candidate by normalized email
  insert into public.candidates (full_name, mobile_number, email)
  values (v_name, v_mobile, v_email)
  on conflict (email) do update
    set full_name = excluded.full_name,
        mobile_number = excluded.mobile_number,
        updated_at = now()
  returning id into v_candidate_id;

  -- Check duplicate registration for the same Saturday session
  if exists (
    select 1 from public.registrations
    where examination_session_id = v_session.id
      and candidate_id = v_candidate_id
      and registration_status = 'Confirmed'
  ) then
    raise exception 'DUPLICATE_REGISTRATION' using errcode = '23505';
  end if;

  -- Re-check confirmed count under the session lock
  select count(*) into v_confirmed_count
  from public.registrations
  where examination_session_id = v_session.id
    and registration_status = 'Confirmed';

  if v_confirmed_count >= v_session.maximum_capacity then
    update public.examination_sessions
    set registration_status = 'Full', updated_at = now()
    where id = v_session.id;
    raise exception 'SESSION_FULL' using errcode = 'P0001';
  end if;

  -- Sequential roll number per Saturday across TCF & TEF: TCF-YYMMDD-001
  v_seq := v_session.next_roll_sequence;
  v_roll := p_assessment_type || '-' || to_char(p_examination_date, 'YYMMDD') || '-' || lpad(v_seq::text, 3, '0');

  -- If this candidate had a previously cancelled registration for the same session, reject reuse with explicit message
  if exists (
    select 1 from public.registrations
    where examination_session_id = v_session.id
      and candidate_id = v_candidate_id
  ) then
    raise exception 'PREVIOUSLY_CANCELLED_CONTACT_ADMIN' using errcode = '23505';
  end if;

  insert into public.registrations (
    candidate_id,
    examination_session_id,
    roll_number,
    assessment_type,
    registration_status,
    notification_status
  )
  values (
    v_candidate_id,
    v_session.id,
    v_roll,
    p_assessment_type,
    'Confirmed',
    'Confirmation Pending'
  )
  returning * into v_reg;

  v_confirmed_count := v_confirmed_count + 1;
  v_new_status := case when v_confirmed_count >= v_session.maximum_capacity then 'Full' else 'Open' end;

  update public.examination_sessions
  set next_roll_sequence = v_seq + 1,
      registration_status = v_new_status,
      updated_at = now()
  where id = v_session.id;

  return jsonb_build_object(
    'registration_id', v_reg.id,
    'candidate_id', v_candidate_id,
    'session_id', v_session.id,
    'roll_number', v_reg.roll_number,
    'assessment_type', v_reg.assessment_type,
    'examination_date', v_session.examination_date,
    'confirmed_count', v_confirmed_count,
    'maximum_capacity', v_session.maximum_capacity,
    'registration_status', v_new_status
  );
end;
$$;

-- Restrict RPC execution from anonymous/public roles by default; call via service_role on the server.
revoke execute on function public.register_tcf_tef_candidate(text, text, text, text, date, integer, text, text) from public, anon, authenticated;
grant execute on function public.register_tcf_tef_candidate(text, text, text, text, date, integer, text, text) to service_role;

-- 7. Row-Level Security (strict deny-by-default for public/anon; server routes use service_role)
alter table public.candidates enable row level security;
alter table public.examination_sessions enable row level security;
alter table public.registrations enable row level security;
alter table public.admin_settings enable row level security;
alter table public.assessment_notifications enable row level security;

-- Lock down direct table access from anon/authenticated so candidate PII is never exposed.
revoke all on public.candidates from anon, authenticated;
revoke all on public.registrations from anon, authenticated;
revoke all on public.admin_settings from anon, authenticated;
revoke all on public.assessment_notifications from anon, authenticated;
revoke all on public.examination_sessions from anon, authenticated;

-- Allow service_role full access explicitly (already bypasses RLS in Supabase).
grant all on public.candidates, public.examination_sessions, public.registrations, public.admin_settings, public.assessment_notifications to service_role;
