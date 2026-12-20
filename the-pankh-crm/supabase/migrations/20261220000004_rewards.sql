-- =============================================================================
-- The Pankh CRM — Migration 0004: Reward system (Phase 3)
--   * per-offer occasion window and tamper-proof created_by / updated_by
--   * offer availability and occasion eligibility rules (one place, in SQL)
--   * portal_active_offers(): the public fields of offers a customer may pick
--   * portal_check_in(): now records the chosen reward in the same transaction
--   * reward lifecycle follows the visit (trigger):
--       visit confirmed  → reward selected → pending (expiry clock starts)
--       visit cancelled  → reward cancelled (blocked once redeemed)
--   * staff functions: redeem, cancel, set/change reward, expire due rewards
--
-- Reward statuses:
--   selected  chosen at check-in, visit not yet confirmed by staff
--   pending   visit confirmed; ready for staff to redeem until expires_at
--   redeemed  staff applied it to the bill (records staff ID, time, bill)
--   cancelled staff cancelled it (or the visit was cancelled)
--   expired   not redeemed before expires_at
-- No customer-facing function can set any status other than "selected".
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Offers: per-offer occasion window, actor columns set by the database.
-- -----------------------------------------------------------------------------
alter table public.offers
  add column occasion_window_days smallint not null default 3
    check (occasion_window_days between 0 and 30);

comment on column public.offers.occasion_window_days is
  'For occasion offers: days before/after a registered birthday or anniversary in which the offer may be chosen.';

-- created_by / updated_by always come from the signed-in admin, never from
-- the request body.
create function app_private.set_offer_actor()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'INSERT' then
    new.created_by := auth.uid();
  else
    new.created_by := old.created_by;
  end if;
  new.updated_by := auth.uid();
  return new;
end;
$$;

create trigger offers_set_actor
  before insert or update on public.offers
  for each row execute function app_private.set_offer_actor();

-- -----------------------------------------------------------------------------
-- Rules
-- -----------------------------------------------------------------------------
-- Today's date at the restaurant.
create function app_private.today_ist()
returns date
language sql
stable
set search_path = ''
as $$ select (now() at time zone 'Asia/Kolkata')::date $$;

-- An offer can be chosen on p_on when it is active and inside its validity dates.
create function app_private.offer_is_available(o public.offers, p_on date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select o.is_active
     and (o.valid_from is null or o.valid_from <= p_on)
     and (o.valid_until is null or o.valid_until >= p_on)
$$;

-- Days between p_on and the nearest yearly recurrence of p_date (29 Feb is
-- celebrated on 28 Feb in non-leap years). NULL when p_date is NULL.
create function app_private.days_from_occasion(p_date date, p_on date)
returns integer
language sql
immutable
set search_path = ''
as $$
  select min(abs(
           make_date(
             y,
             extract(month from p_date)::int,
             least(
               extract(day from p_date)::int,
               extract(day from (make_date(y, extract(month from p_date)::int, 1) + interval '1 month - 1 day'))::int
             )
           ) - p_on))
  from generate_series(extract(year from p_on)::int - 1, extract(year from p_on)::int + 1) as y
  where p_date is not null
$$;

-- Whether a customer with these dates may choose offer o on p_on.
create function app_private.offer_is_eligible(o public.offers, p_birthday date, p_anniversary date, p_on date)
returns boolean
language sql
stable
set search_path = ''
as $$
  select app_private.offer_is_available(o, p_on)
     and (
       not o.requires_occasion
       or coalesce(app_private.days_from_occasion(p_birthday, p_on), 1000) <= o.occasion_window_days
       or coalesce(app_private.days_from_occasion(p_anniversary, p_on), 1000) <= o.occasion_window_days
     )
$$;

-- When a reward for a visit confirmed at p_confirmed_at stops being redeemable:
-- midnight (IST) at the end of the offer's redeem window. 1 day = same day.
create function app_private.reward_expiry(p_confirmed_at timestamptz, p_days integer)
returns timestamptz
language sql
immutable
set search_path = ''
as $$
  select (((p_confirmed_at at time zone 'Asia/Kolkata')::date + p_days)::timestamp) at time zone 'Asia/Kolkata'
$$;

-- -----------------------------------------------------------------------------
-- portal_active_offers: what the customer sees on the reward step.
-- Public, non-personal fields only. Server (secret key) only.
-- -----------------------------------------------------------------------------
create function public.portal_active_offers()
returns table (
  id                    uuid,
  code                  text,
  title                 text,
  description           text,
  terms_and_conditions  text,
  min_bill_amount       numeric,
  valid_until           date,
  redeem_within_days    smallint,
  requires_occasion     boolean,
  occasion_window_days  smallint
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.code, o.title, o.description, o.terms_and_conditions, o.min_bill_amount,
         o.valid_until, o.redeem_within_days, o.requires_occasion, o.occasion_window_days
  from public.offers o
  where app_private.offer_is_available(o, app_private.today_ist())
  order by o.display_order, o.title
$$;

-- -----------------------------------------------------------------------------
-- portal_check_in, now with the customer's chosen reward (p_offer_id).
-- New outcome:
--   offer_unavailable  the chosen offer is inactive, outside its dates, or
--                      (occasion offers) not near a registered occasion.
--                      Nothing is saved; the customer can choose again.
-- A duplicate or already-pending check-in keeps its original reward.
-- -----------------------------------------------------------------------------
drop function public.portal_check_in(uuid, text, integer, text, date, date, integer, jsonb, jsonb, boolean);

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
  p_consent              boolean default false,
  p_offer_id             uuid default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_customer      public.customers%rowtype;
  v_customer_id   uuid;
  v_is_new        boolean := false;
  v_visit         public.visits%rowtype;
  v_offer         public.offers%rowtype;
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

  select * into v_customer from public.customers where mobile = p_mobile;
  v_customer_id := v_customer.id;

  if v_customer_id is null then
    if p_full_name is null or btrim(p_full_name) = '' then
      return jsonb_build_object('outcome', 'registration_required');
    end if;
    if not coalesce(p_consent, false) then
      raise exception 'Consent is required to register' using errcode = '22023';
    end if;
  else
    -- An already-waiting visit keeps its original reward choice.
    select * into v_visit
    from public.visits
    where customer_id = v_customer_id and status = 'pending' and created_at > now() - interval '6 hours';
    if found then
      return jsonb_build_object(
        'outcome', 'already_pending', 'visit_id', v_visit.id, 'visit_ref', v_visit.visit_ref,
        'is_new_customer', false, 'is_first_visit', v_visit.is_first_visit
      );
    end if;
  end if;

  -- Check the reward before anything is written. Eligibility uses the dates
  -- just entered (new customer) or the stored ones (returning customer); the
  -- answer is only ever "available" or not, never the dates themselves.
  if p_offer_id is not null then
    select * into v_offer from public.offers where id = p_offer_id;
    if not found or not app_private.offer_is_eligible(
         v_offer,
         case when v_customer_id is null then p_birthday else v_customer.birthday end,
         case when v_customer_id is null then p_anniversary else v_customer.anniversary end,
         app_private.today_ist()
       ) then
      return jsonb_build_object('outcome', 'offer_unavailable');
    end if;
  end if;

  if v_customer_id is null then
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
  else
    -- A stale pending visit (staff never confirmed it) is closed so the
    -- customer can check in again. Its reward is cancelled by the trigger.
    update public.visits
       set status = 'cancelled',
           cancelled_at = now(),
           cancellation_reason = 'Expired: not confirmed by staff'
     where customer_id = v_customer_id and status = 'pending';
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

  if p_offer_id is not null then
    insert into public.offer_redemptions (visit_id, customer_id, offer_id, status)
    values (v_visit.id, v_customer_id, p_offer_id, 'selected');
  end if;

  return jsonb_build_object(
    'outcome', 'created', 'visit_id', v_visit.id, 'visit_ref', v_visit.visit_ref,
    'is_new_customer', v_is_new, 'is_first_visit', v_visit.is_first_visit,
    'offer_id', p_offer_id
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- The reward follows its visit.
-- -----------------------------------------------------------------------------
create function app_private.sync_reward_with_visit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.status = 'confirmed' and old.status = 'pending' then
    update public.offer_redemptions r
       set status     = 'pending',
           expires_at = app_private.reward_expiry(new.confirmed_at, o.redeem_within_days)
      from public.offers o
     where r.visit_id = new.id and r.status = 'selected' and o.id = r.offer_id;

  elsif new.status = 'cancelled' and old.status <> 'cancelled' then
    if exists (select 1 from public.offer_redemptions where visit_id = new.id and status = 'redeemed') then
      raise exception 'The reward for this visit was already redeemed, so the visit cannot be cancelled'
        using errcode = 'PK001';
    end if;
    update public.offer_redemptions
       set status              = 'cancelled',
           cancelled_at        = coalesce(new.cancelled_at, now()),
           cancelled_by        = new.cancelled_by,
           cancellation_reason = left('Visit cancelled: ' || coalesce(new.cancellation_reason, ''), 500)
     where visit_id = new.id and status in ('selected', 'pending');
  end if;
  return new;
end;
$$;

create trigger visits_sync_reward
  after update of status on public.visits
  for each row execute function app_private.sync_reward_with_visit();

-- -----------------------------------------------------------------------------
-- Staff reward functions. All run as the signed-in admin and are audited.
-- Error codes the app maps to messages:
--   PK001 already redeemed      PK002 expired
--   PK003 bill below minimum    PK004 not ready (visit not confirmed / cancelled)
--   PK005 offer not available for this visit
--   P0002 not found
-- -----------------------------------------------------------------------------

-- Marks rewards whose redeem window has passed as expired. Returns how many.
create function app_private.expire_due_rewards()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_count integer;
begin
  perform set_config('app.actor_type', 'system', true);
  perform set_config('app.audit_reason', 'Redeem window ended', true);
  update public.offer_redemptions
     set status = 'expired'
   where status = 'pending' and expires_at <= now();
  get diagnostics v_count = row_count;
  perform set_config('app.actor_type', '', true);
  perform set_config('app.audit_reason', '', true);
  return v_count;
end;
$$;

create function public.admin_expire_rewards()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform app_private.require_admin();
  return app_private.expire_due_rewards();
end;
$$;

create function public.admin_redeem_reward(p_redemption_id uuid, p_bill_amount numeric)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.offer_redemptions%rowtype;
  o public.offers%rowtype;
begin
  perform app_private.require_admin();

  if p_bill_amount is null or p_bill_amount < 0 or p_bill_amount > 10000000 then
    raise exception 'Enter the bill amount' using errcode = '22023';
  end if;

  -- Row lock: two staff redeeming at once — the second waits, then sees "redeemed".
  select * into r from public.offer_redemptions where id = p_redemption_id for update;
  if not found then
    raise exception 'Reward not found' using errcode = 'P0002';
  end if;

  if r.status = 'redeemed' then
    raise exception 'This reward was already redeemed' using errcode = 'PK001';
  end if;
  if r.status = 'expired' or (r.status = 'pending' and r.expires_at <= now()) then
    raise exception 'This reward has expired' using errcode = 'PK002';
  end if;
  if r.status <> 'pending' then
    raise exception 'This reward is not ready to redeem' using errcode = 'PK004';
  end if;

  select * into o from public.offers where id = r.offer_id;
  if p_bill_amount < o.min_bill_amount then
    raise exception 'Bill is below the minimum of %', o.min_bill_amount using errcode = 'PK003';
  end if;

  update public.offer_redemptions
     set status      = 'redeemed',
         redeemed_at = now(),
         redeemed_by = auth.uid(),
         bill_amount = round(p_bill_amount, 2)
   where id = r.id
  returning * into r;

  return jsonb_build_object('redemption_id', r.id, 'status', r.status, 'redeemed_at', r.redeemed_at);
end;
$$;

create function public.admin_cancel_reward(p_redemption_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  r public.offer_redemptions%rowtype;
begin
  perform app_private.require_admin();

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'A reason (3–500 characters) is required' using errcode = '22023';
  end if;
  perform set_config('app.audit_reason', btrim(p_reason), true);

  select * into r from public.offer_redemptions where id = p_redemption_id for update;
  if not found then
    raise exception 'Reward not found' using errcode = 'P0002';
  end if;
  if r.status = 'redeemed' then
    raise exception 'This reward was already redeemed' using errcode = 'PK001';
  end if;
  if r.status not in ('selected', 'pending') then
    raise exception 'This reward cannot be cancelled' using errcode = 'PK004';
  end if;

  update public.offer_redemptions
     set status              = 'cancelled',
         cancelled_at        = now(),
         cancelled_by        = auth.uid(),
         cancellation_reason = btrim(p_reason)
   where id = r.id
  returning * into r;

  return jsonb_build_object('redemption_id', r.id, 'status', r.status);
end;
$$;

-- Choose or change the reward for a waiting or confirmed visit, e.g. the
-- customer changed their mind at the table. Not allowed once redeemed or
-- expired. The same availability and occasion rules apply as at check-in.
create function public.admin_set_visit_reward(p_visit_id uuid, p_offer_id uuid, p_reason text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v public.visits%rowtype;
  c public.customers%rowtype;
  o public.offers%rowtype;
  r public.offer_redemptions%rowtype;
begin
  perform app_private.require_admin();

  if p_reason is null or char_length(btrim(p_reason)) not between 3 and 500 then
    raise exception 'A reason (3–500 characters) is required' using errcode = '22023';
  end if;
  perform set_config('app.audit_reason', btrim(p_reason), true);

  select * into v from public.visits where id = p_visit_id for update;
  if not found then
    raise exception 'Visit not found' using errcode = 'P0002';
  end if;
  if v.status = 'cancelled' then
    raise exception 'This visit was cancelled' using errcode = 'PK004';
  end if;

  select * into o from public.offers where id = p_offer_id;
  select * into c from public.customers where id = v.customer_id;
  if o.id is null or not app_private.offer_is_eligible(
       o, c.birthday, c.anniversary, (v.visit_at at time zone 'Asia/Kolkata')::date) then
    raise exception 'This offer is not available for this visit' using errcode = 'PK005';
  end if;

  select * into r from public.offer_redemptions where visit_id = v.id for update;
  if found then
    if r.status = 'redeemed' then
      raise exception 'This reward was already redeemed' using errcode = 'PK001';
    end if;
    if r.status = 'expired' then
      raise exception 'This reward has expired' using errcode = 'PK002';
    end if;
    update public.offer_redemptions
       set offer_id            = o.id,
           status              = case when v.status = 'confirmed' then 'pending'::public.redemption_status
                                      else 'selected'::public.redemption_status end,
           selected_at         = now(),
           expires_at          = case when v.status = 'confirmed'
                                      then app_private.reward_expiry(v.confirmed_at, o.redeem_within_days) end,
           cancelled_at        = null,
           cancelled_by        = null,
           cancellation_reason = null
     where id = r.id
    returning * into r;
  else
    insert into public.offer_redemptions (visit_id, customer_id, offer_id, status, expires_at)
    values (
      v.id, v.customer_id, o.id,
      case when v.status = 'confirmed' then 'pending'::public.redemption_status
           else 'selected'::public.redemption_status end,
      case when v.status = 'confirmed' then app_private.reward_expiry(v.confirmed_at, o.redeem_within_days) end
    )
    returning * into r;
  end if;

  return jsonb_build_object('redemption_id', r.id, 'status', r.status, 'expires_at', r.expires_at);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke all on function app_private.set_offer_actor() from public, anon, authenticated;
revoke all on function app_private.sync_reward_with_visit() from public, anon, authenticated;
revoke all on function app_private.expire_due_rewards() from public, anon, authenticated;
revoke all on function app_private.today_ist() from public, anon;
revoke all on function app_private.offer_is_available(public.offers, date) from public, anon;
revoke all on function app_private.days_from_occasion(date, date) from public, anon;
revoke all on function app_private.offer_is_eligible(public.offers, date, date, date) from public, anon;
revoke all on function app_private.reward_expiry(timestamptz, integer) from public, anon;

revoke all on function public.portal_active_offers() from public, anon, authenticated;
revoke all on function public.portal_check_in(uuid, text, integer, text, date, date, integer, jsonb, jsonb, boolean, uuid)
  from public, anon, authenticated;
grant execute on function public.portal_active_offers() to service_role;
grant execute on function public.portal_check_in(uuid, text, integer, text, date, date, integer, jsonb, jsonb, boolean, uuid)
  to service_role;

revoke all on function public.admin_expire_rewards() from public, anon;
revoke all on function public.admin_redeem_reward(uuid, numeric) from public, anon;
revoke all on function public.admin_cancel_reward(uuid, text) from public, anon;
revoke all on function public.admin_set_visit_reward(uuid, uuid, text) from public, anon;
grant execute on function public.admin_expire_rewards() to authenticated;
grant execute on function public.admin_redeem_reward(uuid, numeric) to authenticated;
grant execute on function public.admin_cancel_reward(uuid, text) to authenticated;
grant execute on function public.admin_set_visit_reward(uuid, uuid, text) to authenticated;
