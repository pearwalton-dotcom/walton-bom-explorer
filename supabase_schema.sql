-- ============================================================================
-- Walton BOM Explorer — Cloud Auth, Multi-Owner RBAC, EBS Capability Flags,
-- In-App "Need Access" Notifications & Archive Snapshot Schema (Supabase Free)
-- ============================================================================
-- How to apply:
--   1. Create a free project at https://supabase.com
--   2. Open SQL Editor -> New Query -> paste this entire file -> Run.
--   3. Copy your Project URL and anon public key into `supabase_config.js`.
--   4. The VERY FIRST user who signs up automatically becomes Primary Owner.
--      Every subsequent user starts as Viewer (Archive read-only) until an
--      Owner/User-Manager promotes them or approves their Access Request.
-- ============================================================================

create extension if not exists pgcrypto;

-- 1. User Roles & Capability Flags (Decoupled from Oracle EBS Credentials)
create table if not exists public.user_roles (
  user_id          uuid primary key references auth.users(id) on delete cascade,
  email            text not null unique,
  display_name     text not null default '',
  role             text not null default 'viewer' check (role in ('owner', 'admin', 'viewer')),
  is_active        boolean not null default true,
  can_access_ebs   boolean not null default false,
  can_manage_drive boolean not null default false,
  can_manage_users boolean not null default false,
  ebs_access_note  text not null default '',
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

-- 2. Access Requests ("Need Access" Workflow)
create table if not exists public.access_requests (
  id             uuid primary key default gen_random_uuid(),
  requester_id   uuid not null references auth.users(id) on delete cascade,
  requester_email text not null,
  capability     text not null check (capability in ('ebs_access', 'drive_access', 'admin_access')),
  reason         text not null default '',
  status         text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reviewed_by    uuid references auth.users(id) on delete set null,
  reviewed_email text not null default '',
  review_note    text not null default '',
  created_at     timestamptz not null default now(),
  reviewed_at    timestamptz
);

-- Prevent duplicate pending requests from same user for same capability
create unique index if not exists idx_access_req_unique_pending
  on public.access_requests (requester_id, capability)
  where status = 'pending';

-- 3. In-App Notifications (Instant Badge — 100% Free, Zero Email Keys)
create table if not exists public.notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  type        text not null check (type in ('need_access', 'access_request', 'access_approved', 'access_rejected', 'ebs_alert', 'ownership', 'system')),
  severity    text not null default 'info' check (severity in ('info', 'warning', 'critical', 'success')),
  title       text not null,
  message     text not null,
  related_id  uuid,
  is_read     boolean not null default false,
  created_at  timestamptz not null default now()
);

create index if not exists idx_notifications_user_unread
  on public.notifications (user_id, is_read, created_at desc);

-- 4. Frozen / Active BOM Snapshot State (Always Readable When EBS Is Off!)
create table if not exists public.bom_active_state (
  id                      integer primary key default 1 check (id = 1),
  active_source_label     text not null default 'Archive Snapshot',
  active_priority         integer not null default 2,
  active_run_id           text not null default '',
  reporting_month         text not null default '',
  source_synced_at        timestamptz,
  ebs_connection_status   text not null default 'archive_only'
                            check (ebs_connection_status in ('active', 'archive_only', 'deactivated', 'unreachable')),
  ebs_status_message      text not null default 'Showing last synced BOM archive snapshot.',
  drive_configured        boolean not null default false,
  daily_snapshots_active  integer not null default 0,
  daily_retention_limit   integer not null default 3,
  monthly_masters_active  integer not null default 0,
  password_rotated_month  text not null default '',
  password_rotated        boolean not null default false,
  live_tunnel_url         text not null default '',
  updated_by_email        text not null default '',
  updated_at              timestamptz not null default now()
);

insert into public.bom_active_state (id) values (1)
on conflict (id) do nothing;

-- 5. Category Matrix Snapshot (RAC / CAC / Chiller)
create table if not exists public.bom_category_status (
  category           text primary key,
  ebs_status         text not null default 'archived',
  validation_status  text not null default 'Approved for Synchronization',
  drive_status       text not null default 'archived',
  record_count       integer not null default 0,
  sha256_short       text not null default '',
  active_dataset     text not null default 'Active',
  error_safe         text not null default '',
  updated_at         timestamptz not null default now()
);

-- 6. Sync Run History
create table if not exists public.bom_sync_runs (
  run_id               text primary key,
  run_type             text not null default 'daily',
  reporting_month      text not null default '',
  status               text not null default 'success',
  source_used          text not null default '',
  triggered_by         text not null default '',
  started_at           timestamptz,
  finished_at          timestamptz,
  files_downloaded     integer not null default 0,
  files_validated      integer not null default 0,
  files_uploaded       integer not null default 0,
  active_source_after  text not null default '',
  error_safe           text not null default '',
  created_at           timestamptz not null default now()
);

-- 7. Append-Only Security & Handover Audit Log
create table if not exists public.app_audit_logs (
  id          uuid primary key default gen_random_uuid(),
  occurred_at timestamptz not null default now(),
  action      text not null,
  outcome     text not null default 'success',
  actor_id    uuid,
  actor_email text not null default '',
  target_id   uuid,
  run_id      text not null default '',
  details     jsonb not null default '{}'::jsonb
);

create index if not exists idx_audit_occurred_at
  on public.app_audit_logs (occurred_at desc);

-- ============================================================================
-- Helper Functions (SECURITY DEFINER prevents RLS recursion)
-- ============================================================================

create or replace function public.is_active_member()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and is_active = true
  );
$$;

create or replace function public.is_owner()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and is_active = true and role = 'owner'
  );
$$;

create or replace function public.can_manage_users()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and is_active = true
      and (role = 'owner' or can_manage_users = true)
  );
$$;

create or replace function public.can_access_ebs()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and is_active = true and can_access_ebs = true
  );
$$;

create or replace function public.can_manage_drive()
returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles
    where user_id = auth.uid() and is_active = true
      and (role = 'owner' or can_manage_drive = true)
  );
$$;

-- ============================================================================
-- Safety Guard Trigger: NEVER allow 0 remaining active owners
-- ============================================================================

create or replace function public.guard_last_owner()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_remaining integer;
begin
  if (tg_op = 'DELETE' and old.role = 'owner' and old.is_active = true) or
     (tg_op = 'UPDATE' and old.role = 'owner' and old.is_active = true and (new.role <> 'owner' or new.is_active = false)) then
    select count(*) into v_remaining
    from public.user_roles
    where role = 'owner' and is_active = true and user_id <> old.user_id;
    if v_remaining = 0 then
      raise exception 'Cannot remove, deactivate, or demote the last remaining active owner. Promote another owner first.';
    end if;
  end if;
  if tg_op = 'DELETE' then return old; end if;
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_guard_last_owner on public.user_roles;
create trigger trg_guard_last_owner
  before update or delete on public.user_roles
  for each row execute function public.guard_last_owner();

-- ============================================================================
-- Auto-bootstrap New Auth Users (1st user = Owner, others = Viewer)
-- ============================================================================

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_count integer;
  v_email text;
  v_name  text;
  v_is_first boolean;
begin
  v_email := lower(coalesce(new.email, ''));
  v_name := coalesce(nullif(new.raw_user_meta_data->>'display_name', ''), split_part(v_email, '@', 1));
  select count(*) into v_count from public.user_roles;
  v_is_first := (v_count = 0);

  insert into public.user_roles (
    user_id, email, display_name, role, is_active,
    can_access_ebs, can_manage_drive, can_manage_users
  ) values (
    new.id, v_email, v_name,
    case when v_is_first then 'owner' else 'viewer' end,
    true,
    v_is_first,
    v_is_first,
    v_is_first
  ) on conflict (user_id) do nothing;

  if v_is_first then
    insert into public.app_audit_logs (action, outcome, actor_id, actor_email, target_id, details)
    values ('OWNER_BOOTSTRAPPED', 'success', new.id, v_email, new.id, jsonb_build_object('note', 'First registered user promoted to Primary Owner'));
  else
    insert into public.notifications (user_id, type, severity, title, message)
    values (
      new.id,
      'need_access',
      'info',
      'Archive Read-Only Access Active',
      'You can view all last synced BOM snapshots. Request EBS Access from the Sync Monitor if you need live EBS controls or updates.'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_auth_user();

-- ============================================================================
-- Enable Row Level Security (RLS) on Every Table
-- ============================================================================

alter table public.user_roles          enable row level security;
alter table public.access_requests     enable row level security;
alter table public.notifications       enable row level security;
alter table public.bom_active_state    enable row level security;
alter table public.bom_category_status enable row level security;
alter table public.bom_sync_runs       enable row level security;
alter table public.app_audit_logs      enable row level security;

-- user_roles: Users see their own row; Owners/User-Managers see all rows.
drop policy if exists "user_roles_select" on public.user_roles;
create policy "user_roles_select" on public.user_roles
  for select using (user_id = auth.uid() or public.can_manage_users());

-- Direct writes locked down; all mutations go through validated RPCs.
drop policy if exists "user_roles_no_direct_insert" on public.user_roles;
create policy "user_roles_no_direct_insert" on public.user_roles
  for insert with check (false);
drop policy if exists "user_roles_no_direct_update" on public.user_roles;
create policy "user_roles_no_direct_update" on public.user_roles
  for update using (false);
drop policy if exists "user_roles_no_direct_delete" on public.user_roles;
create policy "user_roles_no_direct_delete" on public.user_roles
  for delete using (false);

-- access_requests: Requester sees own; Owners/User-Managers see all.
drop policy if exists "access_requests_select" on public.access_requests;
create policy "access_requests_select" on public.access_requests
  for select using (requester_id = auth.uid() or public.can_manage_users());

-- notifications: Strictly private per recipient.
drop policy if exists "notifications_select_own" on public.notifications;
create policy "notifications_select_own" on public.notifications
  for select using (user_id = auth.uid());

drop policy if exists "notifications_update_own" on public.notifications;
create policy "notifications_update_own" on public.notifications
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());

-- Archive / Snapshot tables: readable by active signed-in members; writable via RPC or service_role.
drop policy if exists "bom_active_state_select" on public.bom_active_state;
create policy "bom_active_state_select" on public.bom_active_state
  for select using (public.is_active_member());

drop policy if exists "bom_category_status_select" on public.bom_category_status;
create policy "bom_category_status_select" on public.bom_category_status
  for select using (public.is_active_member());

drop policy if exists "bom_sync_runs_select" on public.bom_sync_runs;
create policy "bom_sync_runs_select" on public.bom_sync_runs
  for select using (public.is_active_member());

-- Audit logs: Owners/User-Managers only.
drop policy if exists "app_audit_logs_select" on public.app_audit_logs;
create policy "app_audit_logs_select" on public.app_audit_logs
  for select using (public.can_manage_users());

-- ============================================================================
-- RPC Functions (Secure Multi-Owner Handover, Access Requests & Notifications)
-- ============================================================================

-- A. Request EBS / Drive / Admin Access (Notifies all Owners & User-Managers in-app)
create or replace function public.request_capability_access(
  p_capability text,
  p_reason     text default ''
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me        public.user_roles%rowtype;
  v_req_id    uuid;
  v_cap_label text;
  v_recipient record;
  v_notified  integer := 0;
begin
  select * into v_me from public.user_roles where user_id = auth.uid() and is_active = true;
  if not found then
    raise exception 'Active signed-in account required.';
  end if;
  if p_capability not in ('ebs_access', 'drive_access', 'admin_access') then
    raise exception 'Invalid capability requested.';
  end if;

  if p_capability = 'ebs_access' and v_me.can_access_ebs then
    return jsonb_build_object('ok', false, 'error', 'You already have EBS access.');
  end if;
  if p_capability = 'drive_access' and v_me.can_manage_drive then
    return jsonb_build_object('ok', false, 'error', 'You already have Google Drive management access.');
  end if;
  if p_capability = 'admin_access' and v_me.role in ('owner', 'admin') then
    return jsonb_build_object('ok', false, 'error', 'You already have Admin/Owner access.');
  end if;

  if exists (
    select 1 from public.access_requests
    where requester_id = v_me.user_id and capability = p_capability and status = 'pending'
  ) then
    return jsonb_build_object('ok', false, 'error', 'A pending request already exists for this access.');
  end if;

  v_cap_label := case p_capability
    when 'ebs_access' then 'EBS Access & Sync Controls'
    when 'drive_access' then 'Google Drive Management'
    else 'Admin Role Access'
  end;

  insert into public.access_requests (requester_id, requester_email, capability, reason)
  values (v_me.user_id, v_me.email, p_capability, left(coalesce(p_reason, ''), 500))
  returning id into v_req_id;

  -- Notify all active Owners and User-Managers instantly in-app
  for v_recipient in
    select user_id from public.user_roles
    where is_active = true
      and user_id <> v_me.user_id
      and (role = 'owner' or can_manage_users = true)
  loop
    insert into public.notifications (user_id, type, severity, title, message, related_id)
    values (
      v_recipient.user_id,
      'access_request',
      'warning',
      'Access Request: ' || v_cap_label,
      v_me.email || ' requested ' || v_cap_label ||
        case when coalesce(trim(p_reason), '') <> '' then ' — "' || left(trim(p_reason), 200) || '"' else '' end,
      v_req_id
    );
    v_notified := v_notified + 1;
  end loop;

  insert into public.app_audit_logs (action, outcome, actor_id, actor_email, details)
  values (
    'ACCESS_REQUEST_CREATED', 'success', v_me.user_id, v_me.email,
    jsonb_build_object('requestId', v_req_id, 'capability', p_capability, 'notifiedAdmins', v_notified)
  );

  return jsonb_build_object('ok', true, 'requestId', v_req_id, 'notifiedAdmins', v_notified);
end;
$$;

-- B. Approve / Reject Access Request
create or replace function public.review_access_request(
  p_request_id uuid,
  p_decision   text,
  p_note       text default ''
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me  public.user_roles%rowtype;
  v_req public.access_requests%rowtype;
  v_cap_label text;
begin
  select * into v_me from public.user_roles where user_id = auth.uid() and is_active = true;
  if not found or not (v_me.role = 'owner' or v_me.can_manage_users = true) then
    raise exception 'Only Owners or User-Managers can review access requests.';
  end if;
  if p_decision not in ('approved', 'rejected') then
    raise exception 'Decision must be approved or rejected.';
  end if;

  select * into v_req from public.access_requests where id = p_request_id for update;
  if not found then
    raise exception 'Access request not found.';
  end if;
  if v_req.status <> 'pending' then
    return jsonb_build_object('ok', false, 'error', 'This request has already been reviewed.');
  end if;
  if v_req.capability = 'admin_access' and v_me.role <> 'owner' then
    raise exception 'Only an Owner can approve Admin Role access.';
  end if;

  update public.access_requests
  set status = p_decision,
      reviewed_by = v_me.user_id,
      reviewed_email = v_me.email,
      review_note = left(coalesce(p_note, ''), 300),
      reviewed_at = now()
  where id = p_request_id;

  if p_decision = 'approved' then
    if v_req.capability = 'ebs_access' then
      update public.user_roles set can_access_ebs = true, updated_at = now() where user_id = v_req.requester_id;
    elsif v_req.capability = 'drive_access' then
      update public.user_roles set can_manage_drive = true, updated_at = now() where user_id = v_req.requester_id;
    elsif v_req.capability = 'admin_access' then
      update public.user_roles
      set role = case when role = 'owner' then 'owner' else 'admin' end,
          updated_at = now()
      where user_id = v_req.requester_id;
    end if;
  end if;

  v_cap_label := case v_req.capability
    when 'ebs_access' then 'EBS Access & Sync Controls'
    when 'drive_access' then 'Google Drive Management'
    else 'Admin Role Access'
  end;

  insert into public.notifications (user_id, type, severity, title, message, related_id)
  values (
    v_req.requester_id,
    case when p_decision = 'approved' then 'access_approved' else 'access_rejected' end,
    case when p_decision = 'approved' then 'success' else 'warning' end,
    v_cap_label || ' ' || initcap(p_decision),
    'Reviewed by ' || v_me.email ||
      case when coalesce(trim(p_note), '') <> '' then ' — ' || left(trim(p_note), 200) else '.' end,
    p_request_id
  );

  -- Mark reviewer notifications for this request as read
  update public.notifications
  set is_read = true
  where related_id = p_request_id and type = 'access_request';

  insert into public.app_audit_logs (action, outcome, actor_id, actor_email, target_id, details)
  values (
    case when p_decision = 'approved' then 'ACCESS_REQUEST_APPROVED' else 'ACCESS_REQUEST_REJECTED' end,
    'success', v_me.user_id, v_me.email, v_req.requester_id,
    jsonb_build_object('requestId', p_request_id, 'capability', v_req.capability, 'note', left(coalesce(p_note, ''), 200))
  );

  return jsonb_build_object('ok', true, 'status', p_decision, 'capability', v_req.capability);
end;
$$;

-- C. Update User Role & Capabilities (Multi-Owner / Admin Management)
create or replace function public.update_user_access(
  p_target_user_id   uuid,
  p_role             text,
  p_is_active        boolean,
  p_can_access_ebs   boolean,
  p_can_manage_drive boolean,
  p_can_manage_users boolean
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me     public.user_roles%rowtype;
  v_target public.user_roles%rowtype;
begin
  select * into v_me from public.user_roles where user_id = auth.uid() and is_active = true;
  if not found or not (v_me.role = 'owner' or v_me.can_manage_users = true) then
    raise exception 'Only Owners or User-Managers can edit user permissions.';
  end if;
  if p_role not in ('owner', 'admin', 'viewer') then
    raise exception 'Invalid role.';
  end if;

  select * into v_target from public.user_roles where user_id = p_target_user_id for update;
  if not found then
    raise exception 'Target user not found.';
  end if;

  -- Only Owners can assign/revoke Owner role or edit another Owner
  if (p_role = 'owner' or v_target.role = 'owner') and v_me.role <> 'owner' then
    raise exception 'Only an Owner can promote, demote, or modify an Owner account.';
  end if;

  update public.user_roles
  set role = p_role,
      is_active = p_is_active,
      can_access_ebs = p_can_access_ebs,
      can_manage_drive = p_can_manage_drive,
      can_manage_users = case when p_role = 'owner' then true else p_can_manage_users end,
      updated_at = now()
  where user_id = p_target_user_id;

  -- Notify target user if EBS access flipped off -> show Need Access immediately
  if v_target.can_access_ebs = true and p_can_access_ebs = false then
    insert into public.notifications (user_id, type, severity, title, message)
    values (
      p_target_user_id, 'need_access', 'warning',
      'EBS Access Revoked',
      'Your EBS access was disabled by ' || v_me.email || '. You still have Archive Snapshot view and can request access anytime.'
    );
  elsif v_target.can_access_ebs = false and p_can_access_ebs = true then
    insert into public.notifications (user_id, type, severity, title, message)
    values (
      p_target_user_id, 'access_approved', 'success',
      'EBS Access Granted',
      'EBS controls & sync notifications have been enabled by ' || v_me.email || '.'
    );
  end if;

  insert into public.app_audit_logs (action, outcome, actor_id, actor_email, target_id, details)
  values (
    'USER_ACCESS_UPDATED', 'success', v_me.user_id, v_me.email, p_target_user_id,
    jsonb_build_object(
      'targetEmail', v_target.email, 'role', p_role, 'isActive', p_is_active,
      'canAccessEbs', p_can_access_ebs, 'canManageDrive', p_can_manage_drive,
      'canManageUsers', case when p_role = 'owner' then true else p_can_manage_users end
    )
  );

  return jsonb_build_object('ok', true, 'userId', p_target_user_id);
end;
$$;

-- D. Safe One-Click Ownership Transfer (Never leaves 0 owners!)
create or replace function public.transfer_ownership(
  p_new_owner_id       uuid,
  p_keep_self_as_admin boolean default true
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me     public.user_roles%rowtype;
  v_target public.user_roles%rowtype;
begin
  select * into v_me from public.user_roles where user_id = auth.uid() and is_active = true and role = 'owner';
  if not found then
    raise exception 'Only an active Owner can transfer ownership.';
  end if;
  if p_new_owner_id = v_me.user_id then
    return jsonb_build_object('ok', false, 'error', 'Choose another user to transfer ownership to.');
  end if;

  select * into v_target from public.user_roles where user_id = p_new_owner_id and is_active = true for update;
  if not found then
    raise exception 'Target user must be an active member.';
  end if;

  -- 1. Promote new owner FIRST (so trigger guard always sees >= 1 owner)
  update public.user_roles
  set role = 'owner',
      can_manage_users = true,
      can_manage_drive = true,
      updated_at = now()
  where user_id = p_new_owner_id;

  -- 2. Optionally step down caller to Admin (preserving archive view)
  if p_keep_self_as_admin then
    update public.user_roles
    set role = 'admin',
        can_manage_users = false,
        updated_at = now()
    where user_id = v_me.user_id;
  end if;

  insert into public.notifications (user_id, type, severity, title, message)
  values (
    p_new_owner_id, 'ownership', 'success',
    'You are now Dashboard Owner',
    v_me.email || ' assigned Owner privileges to your account. You can manage admins, access requests, and EBS handover.'
  );

  insert into public.app_audit_logs (action, outcome, actor_id, actor_email, target_id, details)
  values (
    'OWNERSHIP_TRANSFERRED', 'success', v_me.user_id, v_me.email, p_new_owner_id,
    jsonb_build_object('newOwnerEmail', v_target.email, 'previousOwnerKeptAsAdmin', p_keep_self_as_admin)
  );

  return jsonb_build_object('ok', true, 'newOwnerEmail', v_target.email);
end;
$$;

-- E. Mark Notifications Read
create or replace function public.mark_all_notifications_read()
returns jsonb
language plpgsql security definer set search_path = public as $$
begin
  update public.notifications set is_read = true where user_id = auth.uid() and is_read = false;
  return jsonb_build_object('ok', true);
end;
$$;

-- F. Report EBS Connection State (e.g., Deactivated / Archive-Only Handover Alert)
create or replace function public.report_ebs_status(
  p_status  text,
  p_message text default ''
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me public.user_roles%rowtype;
  v_rec record;
begin
  select * into v_me from public.user_roles where user_id = auth.uid() and is_active = true;
  if not found or not (v_me.role = 'owner' or v_me.can_access_ebs = true) then
    raise exception 'EBS Access or Owner permission required.';
  end if;
  if p_status not in ('active', 'archive_only', 'deactivated', 'unreachable') then
    raise exception 'Invalid EBS status.';
  end if;

  update public.bom_active_state
  set ebs_connection_status = p_status,
      ebs_status_message = left(coalesce(p_message, ''), 400),
      updated_by_email = v_me.email,
      updated_at = now()
  where id = 1;

  if p_status in ('deactivated', 'unreachable') then
    for v_rec in
      select user_id from public.user_roles
      where is_active = true and (role = 'owner' or can_access_ebs = true)
    loop
      insert into public.notifications (user_id, type, severity, title, message)
      values (
        v_rec.user_id, 'ebs_alert', 'warning',
        'EBS Status: ' || upper(p_status),
        coalesce(nullif(trim(p_message), ''), 'Dashboard remains active in Archive Snapshot Mode using the last synced BOM data.')
      );
    end loop;
  end if;

  insert into public.app_audit_logs (action, outcome, actor_id, actor_email, details)
  values ('EBS_STATUS_UPDATED', 'success', v_me.user_id, v_me.email, jsonb_build_object('status', p_status, 'message', p_message));

  return jsonb_build_object('ok', true, 'status', p_status);
end;
$$;

-- G. Seed / Sync Snapshot State from Local Snapshot JS (Owner or EBS Admin only)
create or replace function public.sync_snapshot_to_cloud(
  p_state      jsonb,
  p_categories jsonb default '[]'::jsonb,
  p_runs       jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_me  public.user_roles%rowtype;
  v_cat jsonb;
  v_run jsonb;
begin
  select * into v_me from public.user_roles where user_id = auth.uid() and is_active = true;
  if not found or not (v_me.role = 'owner' or v_me.can_access_ebs = true) then
    raise exception 'Owner or EBS Access required to publish cloud snapshots.';
  end if;

  update public.bom_active_state
  set active_source_label    = coalesce(p_state->>'label', active_source_label),
      active_priority        = coalesce((p_state->>'priority')::integer, active_priority),
      active_run_id          = coalesce(p_state->>'activeRunId', active_run_id),
      reporting_month        = coalesce(p_state->>'reportingMonth', reporting_month),
      source_synced_at       = coalesce(nullif(p_state->>'sourceSyncedAt', '')::timestamptz, source_synced_at),
      ebs_connection_status  = coalesce(nullif(p_state->>'ebsConnectionStatus', ''), ebs_connection_status),
      ebs_status_message     = coalesce(p_state->>'ebsStatusMessage', ebs_status_message),
      drive_configured       = coalesce((p_state->>'driveConfigured')::boolean, drive_configured),
      daily_snapshots_active = coalesce((p_state->>'dailySnapshotsActive')::integer, daily_snapshots_active),
      daily_retention_limit  = coalesce((p_state->>'dailyRetentionLimit')::integer, daily_retention_limit),
      monthly_masters_active = coalesce((p_state->>'monthlyMastersActive')::integer, monthly_masters_active),
      password_rotated_month = coalesce(p_state->>'passwordRotatedMonth', password_rotated_month),
      password_rotated       = coalesce((p_state->>'passwordRotated')::boolean, password_rotated),
      updated_by_email       = v_me.email,
      updated_at             = now()
  where id = 1;

  for v_cat in select * from jsonb_array_elements(coalesce(p_categories, '[]'::jsonb)) loop
    insert into public.bom_category_status (
      category, ebs_status, validation_status, drive_status,
      record_count, sha256_short, active_dataset, error_safe, updated_at
    ) values (
      v_cat->>'category',
      coalesce(v_cat->>'ebsStatus', 'archived'),
      coalesce(v_cat->>'validationStatus', ''),
      coalesce(v_cat->>'driveStatus', ''),
      coalesce((v_cat->>'recordCount')::integer, 0),
      coalesce(v_cat->>'sha256', ''),
      coalesce(v_cat->>'activeDataset', 'Active'),
      coalesce(v_cat->>'errorSafe', ''),
      now()
    )
    on conflict (category) do update set
      ebs_status = excluded.ebs_status,
      validation_status = excluded.validation_status,
      drive_status = excluded.drive_status,
      record_count = excluded.record_count,
      sha256_short = excluded.sha256_short,
      active_dataset = excluded.active_dataset,
      error_safe = excluded.error_safe,
      updated_at = now();
  end loop;

  for v_run in select * from jsonb_array_elements(coalesce(p_runs, '[]'::jsonb)) loop
    if coalesce(v_run->>'runId', '') <> '' then
      insert into public.bom_sync_runs (
        run_id, run_type, reporting_month, status, source_used, triggered_by,
        started_at, finished_at, files_downloaded, files_validated, files_uploaded,
        active_source_after, error_safe
      ) values (
        v_run->>'runId',
        coalesce(v_run->>'runType', 'daily'),
        coalesce(v_run->>'reportingMonth', ''),
        coalesce(v_run->>'status', 'success'),
        coalesce(v_run->>'sourceUsed', ''),
        coalesce(v_run->>'triggeredBy', ''),
        nullif(v_run->>'startedAt', '')::timestamptz,
        nullif(v_run->>'finishedAt', '')::timestamptz,
        coalesce((v_run->>'filesDownloaded')::integer, 0),
        coalesce((v_run->>'filesValidated')::integer, 0),
        coalesce((v_run->>'filesUploaded')::integer, 0),
        coalesce(v_run->>'activeSourceAfter', ''),
        coalesce(v_run->>'errorSafe', '')
      )
      on conflict (run_id) do update set
        status = excluded.status,
        files_validated = excluded.files_validated,
        files_uploaded = excluded.files_uploaded,
        active_source_after = excluded.active_source_after,
        error_safe = excluded.error_safe;
    end if;
  end loop;

  insert into public.app_audit_logs (action, outcome, actor_id, actor_email, details)
  values ('CLOUD_SNAPSHOT_SYNCED', 'success', v_me.user_id, v_me.email,
    jsonb_build_object('runId', coalesce(p_state->>'activeRunId', ''), 'categories', jsonb_array_length(coalesce(p_categories, '[]'::jsonb))));

  return jsonb_build_object('ok', true);
end;
$$;

-- H. Lightweight Public Keep-Alive Ping (Prevents Supabase Free 7-day pause; returns ZERO private data)
create or replace function public.keepalive_ping()
returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('ok', true, 'ts', now());
$$;

grant execute on function public.keepalive_ping() to anon, authenticated;
grant execute on function public.request_capability_access(text, text) to authenticated;
grant execute on function public.review_access_request(uuid, text, text) to authenticated;
grant execute on function public.update_user_access(uuid, text, boolean, boolean, boolean, boolean) to authenticated;
grant execute on function public.transfer_ownership(uuid, boolean) to authenticated;
grant execute on function public.mark_all_notifications_read() to authenticated;
grant execute on function public.report_ebs_status(text, text) to authenticated;
grant execute on function public.sync_snapshot_to_cloud(jsonb, jsonb, jsonb) to authenticated;
