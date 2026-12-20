-- =============================================================================
-- The Pankh CRM — Migration 0003: Customer portal (Phase 2)
--   * customer consent timestamp
--   * is_first_visit decided at check-in ("no earlier confirmed visit")
--   * database-backed rate limiting for public forms
--   * portal_check_in(): transactional, idempotent visit creation
--   * admin_confirm_visit / admin_cancel_visit / admin_correct_visit
--   * audit log records the staff member's reason for a change
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Schema changes
-- -----------------------------------------------------------------------------
-- When the customer agreed to their details being stored (DPDP Act 2023).
alter table public.customers add column consent_at timestamptz;

-- A visit is the "first visit" when the customer has no earlier confirmed
-- visit. A generated (visit_number = 1) column was wrong when a first check-in
-- was cancelled, so the check-in function now sets it.
alter table public.visits drop column is_first_visit;
alter table public.visits add column is_first_visit boolean not null default false;

-- -----------------------------------------------------------------------------
-- Audit: include an optional reason supplied by the calling function.
-- -----------------------------------------------------------------------------
create or replace function app_private.audit_row_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_old       jsonb;
  v_new       jsonb;
  v_changed   text[];
  v_actor     uuid := auth.uid();
  v_actortype public.audit_actor_type;
  v_reason    text := nullif(current_setting('app.audit_reason', true), '');
begin
  v_actortype := coalesce(
    nullif(current_setting('app.actor_type', true), '')::public.audit_actor_type,
    case when v_actor is not null then 'admin'::public.audit_actor_type
         else 'system'::public.audit_actor_type end
  );

  if tg_op in ('UPDATE', 'DELETE') then
    v_old := to_jsonb(old);
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    v_new := to_jsonb(new);
  end if;

  if tg_op = 'UPDATE' then
    select coalesce(array_agg(n.key order by n.key), '{}')
      into v_changed
    from jsonb_each(v_new) n
    where n.key <> 'updated_at'
      and n.value is distinct from v_old -> n.key;

    if cardinality(v_changed) = 0 then
      return new;
    end if;
  end if;

  insert into public.audit_logs
    (actor_type, actor_id, action, table_name, record_id, old_data, new_data, changed_fields, metadata)
  values (
    v_actortype,
    v_actor,
    lower(tg_op),
    tg_table_name,
    coalesce((v_new ->> 'id'), (v_old ->> 'id'))::uuid,
    v_old,
    v_new,
    v_changed,
    case when v_reason is null then '{}'::jsonb else jsonb_build_object('reason', v_reason) end
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- Rate limiting (fixed window). Buckets hold hashed keys, never raw IPs.
-- -----------------------------------------------------------------------------
create table app_private.rate_limits (
  bucket        text not null check (char_length(bucket) <= 200),
  window_start  timestamptz not null,
  hits          integer not null default 0,
  primary key (bucket, window_start)
);
create index rate_limits_window_idx on app_private.rate_limits (window_start);
revoke all on app_private.rate_limits from public, anon, authenticated;

-- Records one hit and returns true while the bucket is within its limit.
create function public.portal_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_window timestamptz;
  v_hits   integer;
begin
  if p_bucket is null or char_length(p_bucket) > 200 or p_limit < 1 or p_window_seconds < 1 then
    raise exception 'Invalid rate limit arguments' using errcode = '22023';
  end if;

  v_window := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);

  insert into app_private.rate_limits as r (bucket, window_start, hits)
  values (p_bucket, v_window, 1)
  on conflict (bucket, window_start) do update set hits = r.hits + 1
  returning r.hits into v_hits;

  -- Occasional housekeeping.
  if random() < 0.01 then
    delete from app_private.rate_limits where window_start < now() - interval '1 day';
  end if;

  return v_hits <= p_limit;
end;
$$;

-- -----------------------------------------------------------------------------
-- portal_check_in: the only way a customer check-in reaches the database.
-- Runs in one transaction. Called by the server with the secret key after
-- validation and rate limiting; never callable from a browser.
--
-- Outcomes:
--   created               new pending visit
--   duplicate             this submission_key was already processed
--   already_pending       the customer already has a recent visit awaiting staff
--   registration_required mobile not registered and no registration details
--
-- Existing customers' profiles are never changed here: knowing a mobile
-- number must not let anyone edit (or see) that customer's details.
-- -----------------------------------------------------------------------------
create function public.portal_check_in(
  p_submission_key       uuid,
  p_mobile               text,
  p_party_size           integer,
  p_full_name            text default null,
  p_birthday             date default null,
  p_anniversary          date default null,
  p_family_member_count  integer default null,
  p_family_members       jsonb default '[]'::jsonb,
  p_preferences          jsonb default null,
  p_consent              boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer_id   uuid;
  v_is_new        boolean := false;
  v_visit         public.visits%rowtype;
  v_has_confirmed boolean;
begin
  perform set_config('app.actor_type', 'customer', true);

  if p_submission_key is null then
    raise exception 'Submission key is required' using errcode = '22023';
  end if;
  if p_mobile is null or p_mobile !~ '^[6-9][0-9]{9}$' then
    raise exception 'Invalid mobile number' using errcode = '22023';
  end if;
  if p_family_members is not null and jsonb_typeof(p_family_members) <> 'array' then
    raise exception 'Family members must be a list' using errcode = '22023';
  end if;
  if jsonb_array_length(coalesce(p_family_members, '[]'::jsonb)) > 20 then
    raise exception 'Too many family members' using errcode = '22023';
  end if;
  if p_preferences is not null and jsonb_typeof(p_preferences) <> 'object' then
    raise exception 'Preferences must be an object' using errcode = '22023';
  end if;

  -- Serialise check-ins for the same mobile number.
  perform pg_advisory_xact_lock(hashtextextended('portal_check_in:' || p_mobile, 0));

  -- Idempotency: the same form submitted again returns the original visit.
  select * into v_visit from public.visits where submission_key = p_submission_key;
  if found then
    return jsonb_build_object(
      'outcome', 'duplicate', 'visit_id', v_visit.id, 'visit_ref', v_visit.visit_ref,
      'is_new_customer', false, 'is_first_visit', v_visit.is_first_visit
    );
  end if;

  select id into v_customer_id from public.customers where mobile = p_mobile;

  if v_customer_id is null then
    if p_full_name is null or btrim(p_full_name) = '' then
      return jsonb_build_object('outcome', 'registration_required');
    end if;
    if not coalesce(p_consent, false) then
      raise exception 'Consent is required to register' using errcode = '22023';
    end if;

    insert into public.customers (full_name, mobile, birthday, anniversary, family_member_count, consent_at)
    values (btrim(p_full_name), p_mobile, p_birthday, p_anniversary, coalesce(p_family_member_count, 1), now())
    returning id into v_customer_id;

    insert into public.family_members (customer_id, name, relation, birthday)
    select v_customer_id,
           btrim(m ->> 'name'),
           nullif(btrim(m ->> 'relation'), ''),
           nullif(m ->> 'birthday', '')::date
    from jsonb_array_elements(coalesce(p_family_members, '[]'::jsonb)) m
    where nullif(btrim(m ->> 'name'), '') is not null;

    if p_preferences is not null then
      insert into public.customer_preferences
        (customer_id, dining_preference, favourite_food_categories, seating_preference)
      values (
        v_customer_id,
        nullif(p_preferences ->> 'dining_preference', ''),
        coalesce(
          array(select jsonb_array_elements_text(coalesce(p_preferences -> 'favourite_food_categories', '[]'::jsonb))),
          '{}'
        ),
        nullif(p_preferences ->> 'seating_preference', '')
      );
    end if;

    v_is_new := true;
  end if;

  -- One pending visit per customer. A recent one is returned as-is; a stale
  -- one (staff never confirmed it) is closed so the customer can check in.
  select * into v_visit
  from public.visits
  where customer_id = v_customer_id and status = 'pending'
  for update;

  if found then
    if v_visit.created_at > now() - interval '6 hours' then
      return jsonb_build_object(
        'outcome', 'already_pending', 'visit_id', v_visit.id, 'visit_ref', v_visit.visit_ref,
        'is_new_customer', false, 'is_first_visit', v_visit.is_first_visit
      );
    end if;
    update public.visits
       set status = 'cancelled',
           cancelled_at = now(),
           cancellation_reason = 'Expired: not confirmed by staff'
     where id = v_visit.id;
  end if;

  select exists (
    select 1 from public.visits where customer_id = v_customer_id and status = 'confirmed'
  ) into v_has_confirmed;

  insert into public.visits (customer_id, visit_number, party_size, submission_key, is_first_visit)
  values (
    v_customer_id,
    (select coalesce(max(visit_number), 0) + 1 from public.visits where customer_id = v_customer_id),
    p_party_size,
    p_submission_key,
    not v_has_confirmed
  )
  returning * into v_visit;

  return jsonb_build_object(
    'outcome', 'created', 'visit_id', v_visit.id, 'visit_ref', v_visit.visit_ref,
    'is_new_customer', v_is_new, 'is_first_visit', v_visit.is_first_visit
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Staff visit actions. Run as the signed-in admin; every change is audited.
-- -----------------------------------------------------------------------------
create function app_private.require_admin()
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if not app_private.is_admin() then
    raise exception 'Not authorised' using errcode = '42501';
  end if;
end;
$$;

create function public.admin_confirm_visit(
  p_visit_id   uuid,
  p_party_size integer default null,
  p_note       text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.visits%rowtype;
begin
  perform app_private.require_admin();

  update public.visits
     set status       = 'confirmed',
         confirmed_by = auth.uid(),
         confirmed_at = now(),
         party_size   = coalesce(p_party_size, party_size),
         staff_notes  = coalesce(nullif(btrim(p_note), ''), staff_notes)
   where id = p_visit_id and status = 'pending'
  returning * into v;

  if not found then
    raise exception 'This visit is no longer waiting for confirmation' using errcode = 'P0002';
  end if;

  return jsonb_build_object('visit_id', v.id, 'visit_ref', v.visit_ref, 'status', v.status);
end;
$$;

create function public.admin_cancel_visit(p_visit_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.visits%rowtype;
begin
  perform app_private.require_admin();

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'A reason (3–500 characters) is required' using errcode = '22023';
  end if;
  perform set_config('app.audit_reason', btrim(p_reason), true);

  update public.visits
     set status              = 'cancelled',
         cancelled_by        = auth.uid(),
         cancelled_at        = now(),
         cancellation_reason = btrim(p_reason)
   where id = p_visit_id and status in ('pending', 'confirmed')
  returning * into v;

  if not found then
    raise exception 'This visit cannot be cancelled' using errcode = 'P0002';
  end if;

  return jsonb_build_object('visit_id', v.id, 'visit_ref', v.visit_ref, 'status', v.status);
end;
$$;

-- Fix party size and/or visit time. The reason is stored in the audit log.
create function public.admin_correct_visit(
  p_visit_id   uuid,
  p_reason     text,
  p_party_size integer default null,
  p_visit_at   timestamptz default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.visits%rowtype;
begin
  perform app_private.require_admin();

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'A reason (3–500 characters) is required' using errcode = '22023';
  end if;
  if p_party_size is null and p_visit_at is null then
    raise exception 'Nothing to correct' using errcode = '22023';
  end if;
  if p_visit_at is not null and (p_visit_at > now() + interval '1 hour' or p_visit_at < now() - interval '60 days') then
    raise exception 'Visit time must be within the last 60 days' using errcode = '22023';
  end if;
  perform set_config('app.audit_reason', btrim(p_reason), true);

  update public.visits
     set party_size = coalesce(p_party_size, party_size),
         visit_at   = coalesce(p_visit_at, visit_at)
   where id = p_visit_id and status in ('pending', 'confirmed')
  returning * into v;

  if not found then
    raise exception 'This visit cannot be corrected' using errcode = 'P0002';
  end if;

  return jsonb_build_object('visit_id', v.id, 'visit_ref', v.visit_ref, 'status', v.status);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges: portal functions for the server (secret key) only; staff
-- functions for signed-in users (the functions check the admin role).
-- -----------------------------------------------------------------------------
revoke all on function public.portal_rate_limit(text, integer, integer) from public, anon, authenticated;
revoke all on function public.portal_check_in(uuid, text, integer, text, date, date, integer, jsonb, jsonb, boolean)
  from public, anon, authenticated;
grant execute on function public.portal_rate_limit(text, integer, integer) to service_role;
grant execute on function public.portal_check_in(uuid, text, integer, text, date, date, integer, jsonb, jsonb, boolean)
  to service_role;

revoke all on function app_private.require_admin() from public, anon;
grant execute on function app_private.require_admin() to authenticated;

revoke all on function public.admin_confirm_visit(uuid, integer, text) from public, anon;
revoke all on function public.admin_cancel_visit(uuid, text) from public, anon;
revoke all on function public.admin_correct_visit(uuid, text, integer, timestamptz) from public, anon;
grant execute on function public.admin_confirm_visit(uuid, integer, text) to authenticated;
grant execute on function public.admin_cancel_visit(uuid, text) to authenticated;
grant execute on function public.admin_correct_visit(uuid, text, integer, timestamptz) to authenticated;
