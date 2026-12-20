-- =============================================================================
-- The Pankh CRM — Migration 0001: Initial schema
-- Creates enum types, the 11 core tables, constraints, indexes and
-- updated_at triggers. Security (RLS, grants, audit) lives in migration 0002.
-- =============================================================================

-- Private schema for internal helper functions. It is NOT exposed through the
-- Supabase Data API, so nothing in it can be called from a browser.
create schema if not exists app_private;
revoke all on schema app_private from public;

-- -----------------------------------------------------------------------------
-- Enum types
-- -----------------------------------------------------------------------------
create type public.admin_role as enum ('owner', 'manager');

-- pending   = customer submitted the form, waiting for staff confirmation
-- confirmed = staff verified the customer is physically present
-- cancelled = staff rejected / cancelled the visit (with a reason)
create type public.visit_status as enum ('pending', 'confirmed', 'cancelled');

create type public.visit_feedback_status as enum ('not_required', 'pending', 'submitted', 'skipped');

-- selected  = customer chose the reward, visit not yet confirmed by staff
-- pending   = visit confirmed, reward eligible and awaiting redemption
-- redeemed  = staff redeemed the reward against the bill
-- cancelled = staff cancelled the reward
-- expired   = reward was not redeemed before expires_at
create type public.redemption_status as enum ('selected', 'pending', 'redeemed', 'cancelled', 'expired');

create type public.complaint_status as enum ('open', 'in_progress', 'resolved', 'closed');

create type public.complaint_category as enum (
  'food_quality',
  'food_taste',
  'service_speed',
  'staff_behaviour',
  'cleanliness',
  'ambience',
  'seating',
  'garden_outdoor',
  'billing',
  'other'
);

create type public.followup_response as enum ('improved', 'partially_improved', 'not_improved');

create type public.audit_actor_type as enum ('admin', 'customer', 'system');

-- -----------------------------------------------------------------------------
-- updated_at helper
-- -----------------------------------------------------------------------------
create function app_private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- -----------------------------------------------------------------------------
-- 1. admin_users — staff accounts, 1:1 with Supabase auth.users
-- -----------------------------------------------------------------------------
create table public.admin_users (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null unique check (email = lower(email) and email like '%@%'),
  full_name   text not null check (char_length(btrim(full_name)) between 1 and 120),
  role        public.admin_role not null default 'manager',
  is_active   boolean not null default true,
  created_by  uuid references public.admin_users (id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index admin_users_role_idx on public.admin_users (role) where is_active;

-- -----------------------------------------------------------------------------
-- 2. customers
-- -----------------------------------------------------------------------------
create table public.customers (
  id                   uuid primary key default gen_random_uuid(),
  customer_ref         bigint generated always as identity unique,
  full_name            text not null check (char_length(btrim(full_name)) between 2 and 120),
  -- Indian 10-digit mobile number, digits only, no country code.
  mobile               text not null unique check (mobile ~ '^[6-9][0-9]{9}$'),
  birthday             date,
  anniversary          date,
  family_member_count  smallint not null default 1 check (family_member_count between 1 and 50),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now()
);

create index customers_full_name_idx on public.customers (lower(full_name) text_pattern_ops);
create index customers_created_at_idx on public.customers (created_at desc);
-- Birthday / anniversary calendar lookups by month and day.
create index customers_birthday_md_idx
  on public.customers (extract(month from birthday), extract(day from birthday))
  where birthday is not null;
create index customers_anniversary_md_idx
  on public.customers (extract(month from anniversary), extract(day from anniversary))
  where anniversary is not null;

-- -----------------------------------------------------------------------------
-- 3. family_members
-- -----------------------------------------------------------------------------
create table public.family_members (
  id           uuid primary key default gen_random_uuid(),
  customer_id  uuid not null references public.customers (id) on delete cascade,
  name         text not null check (char_length(btrim(name)) between 1 and 120),
  relation     text check (relation is null or char_length(relation) <= 40),
  birthday     date,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create index family_members_customer_idx on public.family_members (customer_id);
create index family_members_birthday_md_idx
  on public.family_members (extract(month from birthday), extract(day from birthday))
  where birthday is not null;

-- -----------------------------------------------------------------------------
-- 4. customer_preferences — one row per customer
-- -----------------------------------------------------------------------------
create table public.customer_preferences (
  id                         uuid primary key default gen_random_uuid(),
  customer_id                uuid not null unique references public.customers (id) on delete cascade,
  dining_preference          text check (dining_preference is null or char_length(dining_preference) <= 40),
  favourite_food_categories  text[] not null default '{}' check (cardinality(favourite_food_categories) <= 20),
  seating_preference         text check (seating_preference is null or char_length(seating_preference) <= 40),
  created_at                 timestamptz not null default now(),
  updated_at                 timestamptz not null default now()
);

-- -----------------------------------------------------------------------------
-- 5. offers
-- -----------------------------------------------------------------------------
create table public.offers (
  id                    uuid primary key default gen_random_uuid(),
  code                  text not null unique check (code ~ '^[A-Z0-9_]{2,40}$'),
  title                 text not null check (char_length(btrim(title)) between 2 and 120),
  description           text check (description is null or char_length(description) <= 1000),
  terms_and_conditions  text not null default '' check (char_length(terms_and_conditions) <= 4000),
  min_bill_amount       numeric(10, 2) not null default 0 check (min_bill_amount >= 0),
  valid_from            date,
  valid_until           date,
  -- Number of days after selection within which the reward must be redeemed.
  redeem_within_days    smallint not null default 1 check (redeem_within_days between 1 and 365),
  -- e.g. decoration: only for customers celebrating a birthday / anniversary.
  requires_occasion     boolean not null default false,
  is_active             boolean not null default true,
  display_order         smallint not null default 0,
  created_by            uuid references public.admin_users (id) on delete set null,
  updated_by            uuid references public.admin_users (id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  constraint offers_validity_range_chk
    check (valid_from is null or valid_until is null or valid_until >= valid_from)
);

create index offers_active_idx on public.offers (display_order) where is_active;

-- -----------------------------------------------------------------------------
-- 6. visits
-- -----------------------------------------------------------------------------
create table public.visits (
  id                   uuid primary key default gen_random_uuid(),
  visit_ref            bigint generated always as identity unique,
  customer_id          uuid not null references public.customers (id) on delete cascade,
  visit_number         integer not null check (visit_number >= 1),
  visit_at             timestamptz not null default now(),
  party_size           smallint not null check (party_size between 1 and 100),
  status               public.visit_status not null default 'pending',
  is_first_visit       boolean generated always as (visit_number = 1) stored,
  feedback_status      public.visit_feedback_status not null default 'pending',
  -- Client-generated idempotency key: re-submitting the same form is a no-op.
  submission_key       uuid not null unique,
  confirmed_by         uuid references public.admin_users (id) on delete set null,
  confirmed_at         timestamptz,
  cancelled_by         uuid references public.admin_users (id) on delete set null,
  cancelled_at         timestamptz,
  cancellation_reason  text check (cancellation_reason is null or char_length(cancellation_reason) <= 500),
  staff_notes          text check (staff_notes is null or char_length(staff_notes) <= 1000),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint visits_customer_visit_number_key unique (customer_id, visit_number),
  -- Target for composite FKs so child rows cannot point at another customer's visit.
  constraint visits_id_customer_key unique (id, customer_id),
  constraint visits_confirmed_chk check (status <> 'confirmed' or confirmed_at is not null),
  constraint visits_cancelled_chk check (status <> 'cancelled' or cancelled_at is not null)
);

-- A customer can have at most one visit waiting for staff confirmation.
create unique index visits_one_pending_per_customer_idx
  on public.visits (customer_id) where status = 'pending';
create index visits_visit_at_idx on public.visits (visit_at desc);
create index visits_status_idx on public.visits (status, visit_at desc);
create index visits_customer_idx on public.visits (customer_id, visit_at desc);

-- -----------------------------------------------------------------------------
-- 7. offer_redemptions — one reward per visit
-- -----------------------------------------------------------------------------
create table public.offer_redemptions (
  id                   uuid primary key default gen_random_uuid(),
  visit_id             uuid not null unique,
  customer_id          uuid not null,
  offer_id             uuid not null references public.offers (id) on delete restrict,
  status               public.redemption_status not null default 'selected',
  selected_at          timestamptz not null default now(),
  expires_at           timestamptz,
  bill_amount          numeric(10, 2) check (bill_amount is null or bill_amount >= 0),
  redeemed_at          timestamptz,
  redeemed_by          uuid references public.admin_users (id) on delete restrict,
  cancelled_at         timestamptz,
  cancelled_by         uuid references public.admin_users (id) on delete set null,
  cancellation_reason  text check (cancellation_reason is null or char_length(cancellation_reason) <= 500),
  created_at           timestamptz not null default now(),
  updated_at           timestamptz not null default now(),
  constraint offer_redemptions_visit_fk
    foreign key (visit_id, customer_id) references public.visits (id, customer_id) on delete cascade,
  constraint offer_redemptions_redeemed_chk
    check (status <> 'redeemed' or (redeemed_at is not null and redeemed_by is not null)),
  constraint offer_redemptions_cancelled_chk
    check (status <> 'cancelled' or cancelled_at is not null)
);

create index offer_redemptions_customer_idx on public.offer_redemptions (customer_id);
create index offer_redemptions_offer_status_idx on public.offer_redemptions (offer_id, status);
create index offer_redemptions_status_idx on public.offer_redemptions (status, selected_at desc);

-- -----------------------------------------------------------------------------
-- 8. feedback — one record per visit
-- -----------------------------------------------------------------------------
create table public.feedback (
  id                       uuid primary key default gen_random_uuid(),
  visit_id                 uuid not null unique,
  customer_id              uuid not null,
  liked_most               text check (liked_most is null or char_length(liked_most) <= 1000),
  food_quality_rating      smallint check (food_quality_rating between 1 and 5),
  food_taste_rating        smallint check (food_taste_rating between 1 and 5),
  ambience_rating          smallint check (ambience_rating between 1 and 5),
  interior_rating          smallint check (interior_rating between 1 and 5),
  staff_behaviour_rating   smallint check (staff_behaviour_rating between 1 and 5),
  service_speed_rating     smallint check (service_speed_rating between 1 and 5),
  cleanliness_rating       smallint check (cleanliness_rating between 1 and 5),
  seating_rating           smallint check (seating_rating between 1 and 5),
  garden_outdoor_rating    smallint check (garden_outdoor_rating between 1 and 5),
  overall_rating           smallint not null check (overall_rating between 1 and 5),
  suggestions              text check (suggestions is null or char_length(suggestions) <= 2000),
  improvement_areas        text[] not null default '{}' check (cardinality(improvement_areas) <= 20),
  created_at               timestamptz not null default now(),
  updated_at               timestamptz not null default now(),
  constraint feedback_visit_fk
    foreign key (visit_id, customer_id) references public.visits (id, customer_id) on delete cascade
);

create index feedback_customer_idx on public.feedback (customer_id);
create index feedback_created_at_idx on public.feedback (created_at desc);

-- -----------------------------------------------------------------------------
-- 9. complaints
-- -----------------------------------------------------------------------------
create table public.complaints (
  id                  uuid primary key default gen_random_uuid(),
  complaint_ref       bigint generated always as identity unique,
  customer_id         uuid not null,
  visit_id            uuid not null,
  category            public.complaint_category not null,
  description         text not null check (char_length(btrim(description)) between 3 and 2000),
  status              public.complaint_status not null default 'open',
  assigned_to         uuid references public.admin_users (id) on delete set null,
  internal_notes      text check (internal_notes is null or char_length(internal_notes) <= 4000),
  resolution_details  text check (resolution_details is null or char_length(resolution_details) <= 4000),
  resolved_at         timestamptz,
  resolved_by         uuid references public.admin_users (id) on delete set null,
  closed_at           timestamptz,
  closed_by           uuid references public.admin_users (id) on delete set null,
  created_at          timestamptz not null default now(),
  updated_at          timestamptz not null default now(),
  constraint complaints_visit_fk
    foreign key (visit_id, customer_id) references public.visits (id, customer_id) on delete cascade,
  -- Duplicate prevention: one complaint per category per visit.
  constraint complaints_visit_category_key unique (visit_id, category),
  constraint complaints_id_customer_key unique (id, customer_id),
  constraint complaints_resolved_chk
    check (status not in ('resolved', 'closed') or resolved_at is not null),
  constraint complaints_closed_chk check (status <> 'closed' or closed_at is not null)
);

create index complaints_customer_status_idx on public.complaints (customer_id, status);
create index complaints_status_idx on public.complaints (status, created_at desc);
create index complaints_assigned_idx on public.complaints (assigned_to) where status in ('open', 'in_progress');

-- -----------------------------------------------------------------------------
-- 10. complaint_followups — "has the problem improved?" on a later visit
-- -----------------------------------------------------------------------------
create table public.complaint_followups (
  id            uuid primary key default gen_random_uuid(),
  complaint_id  uuid not null,
  visit_id      uuid not null,
  customer_id   uuid not null,
  response      public.followup_response not null,
  comment       text check (comment is null or char_length(comment) <= 1000),
  created_at    timestamptz not null default now(),
  constraint complaint_followups_complaint_fk
    foreign key (complaint_id, customer_id) references public.complaints (id, customer_id) on delete cascade,
  constraint complaint_followups_visit_fk
    foreign key (visit_id, customer_id) references public.visits (id, customer_id) on delete cascade,
  -- Duplicate prevention: one follow-up per complaint per visit.
  constraint complaint_followups_complaint_visit_key unique (complaint_id, visit_id)
);

create index complaint_followups_visit_idx on public.complaint_followups (visit_id);
create index complaint_followups_customer_idx on public.complaint_followups (customer_id);

-- -----------------------------------------------------------------------------
-- 11. audit_logs — append-only change history
-- -----------------------------------------------------------------------------
create table public.audit_logs (
  id              uuid primary key default gen_random_uuid(),
  occurred_at     timestamptz not null default now(),
  actor_type      public.audit_actor_type not null,
  -- No FK: log rows must survive deletion of the admin account.
  actor_id        uuid,
  action          text not null check (char_length(action) between 1 and 80),
  table_name      text,
  record_id       uuid,
  old_data        jsonb,
  new_data        jsonb,
  changed_fields  text[],
  metadata        jsonb not null default '{}'::jsonb
);

create index audit_logs_record_idx on public.audit_logs (table_name, record_id, occurred_at desc);
create index audit_logs_actor_idx on public.audit_logs (actor_id, occurred_at desc);
create index audit_logs_occurred_at_idx on public.audit_logs (occurred_at desc);

-- -----------------------------------------------------------------------------
-- updated_at triggers
-- -----------------------------------------------------------------------------
do $$
declare
  t text;
begin
  foreach t in array array[
    'admin_users', 'customers', 'family_members', 'customer_preferences', 'offers',
    'visits', 'offer_redemptions', 'feedback', 'complaints'
  ]
  loop
    execute format(
      'create trigger %I before update on public.%I
         for each row execute function app_private.set_updated_at()',
      t || '_set_updated_at', t
    );
  end loop;
end;
$$;
