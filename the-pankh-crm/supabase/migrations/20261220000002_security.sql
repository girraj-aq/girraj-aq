-- =============================================================================
-- The Pankh CRM — Migration 0002: Security
--   * role helper functions (owner / manager)
--   * MFA (AAL2) enforcement for admins who enrolled a factor
--   * Row Level Security on every table
--   * table grants (anon gets NOTHING)
--   * append-only audit log + audit triggers
--   * "at least one active owner" guard
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Grants: start from zero for the public (browser) roles.
-- The customer portal never talks to the database from the browser; it goes
-- through validated server code. So `anon` has no table access at all.
-- -----------------------------------------------------------------------------
revoke all on all tables in schema public from anon, authenticated;
revoke all on all sequences in schema public from anon, authenticated;
revoke all on all functions in schema public from anon, authenticated, public;

alter default privileges in schema public revoke all on tables from anon, authenticated;
alter default privileges in schema public revoke all on sequences from anon, authenticated;
alter default privileges in schema public revoke execute on functions from anon, authenticated, public;

grant usage on schema app_private to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Role helpers (used inside RLS policies)
-- -----------------------------------------------------------------------------

-- True when the session meets the admin's MFA requirement: an admin who has a
-- verified MFA factor must be signed in at AAL2.
create function app_private.mfa_satisfied()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(auth.jwt() ->> 'aal', 'aal1') = 'aal2'
      or not exists (
        select 1
        from auth.mfa_factors f
        where f.user_id = auth.uid()
          and f.status = 'verified'
      );
$$;

-- Role of the signed-in, active admin; NULL for everybody else.
create function app_private.current_admin_role()
returns public.admin_role
language sql
stable
security definer
set search_path = ''
as $$
  select a.role
  from public.admin_users a
  where a.id = auth.uid()
    and a.is_active
    and app_private.mfa_satisfied();
$$;

create function app_private.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.current_admin_role() is not null;
$$;

create function app_private.is_owner()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select app_private.current_admin_role() = 'owner';
$$;

revoke all on all functions in schema app_private from public, anon;
grant execute on function
  app_private.mfa_satisfied(),
  app_private.current_admin_role(),
  app_private.is_admin(),
  app_private.is_owner()
to authenticated, service_role;

-- -----------------------------------------------------------------------------
-- Enable RLS everywhere. No policy for `anon` exists on any table.
-- -----------------------------------------------------------------------------
alter table public.admin_users          enable row level security;
alter table public.customers            enable row level security;
alter table public.family_members       enable row level security;
alter table public.customer_preferences enable row level security;
alter table public.offers               enable row level security;
alter table public.visits               enable row level security;
alter table public.offer_redemptions    enable row level security;
alter table public.feedback             enable row level security;
alter table public.complaints           enable row level security;
alter table public.complaint_followups  enable row level security;
alter table public.audit_logs           enable row level security;

-- `(select fn())` lets Postgres evaluate the helper once per statement.

-- admin_users: every admin can see the staff list (needed for assignment);
-- only an owner can create, change or remove admin accounts.
create policy admin_users_select on public.admin_users
  for select to authenticated using ((select app_private.is_admin()));
create policy admin_users_insert on public.admin_users
  for insert to authenticated with check ((select app_private.is_owner()));
create policy admin_users_update on public.admin_users
  for update to authenticated
  using ((select app_private.is_owner())) with check ((select app_private.is_owner()));
create policy admin_users_delete on public.admin_users
  for delete to authenticated using ((select app_private.is_owner()));

-- Customer data: owner + manager can view and manage; only owner can delete.
create policy customers_select on public.customers
  for select to authenticated using ((select app_private.is_admin()));
create policy customers_insert on public.customers
  for insert to authenticated with check ((select app_private.is_admin()));
create policy customers_update on public.customers
  for update to authenticated
  using ((select app_private.is_admin())) with check ((select app_private.is_admin()));
create policy customers_delete on public.customers
  for delete to authenticated using ((select app_private.is_owner()));

create policy family_members_select on public.family_members
  for select to authenticated using ((select app_private.is_admin()));
create policy family_members_insert on public.family_members
  for insert to authenticated with check ((select app_private.is_admin()));
create policy family_members_update on public.family_members
  for update to authenticated
  using ((select app_private.is_admin())) with check ((select app_private.is_admin()));
create policy family_members_delete on public.family_members
  for delete to authenticated using ((select app_private.is_admin()));

create policy customer_preferences_select on public.customer_preferences
  for select to authenticated using ((select app_private.is_admin()));
create policy customer_preferences_insert on public.customer_preferences
  for insert to authenticated with check ((select app_private.is_admin()));
create policy customer_preferences_update on public.customer_preferences
  for update to authenticated
  using ((select app_private.is_admin())) with check ((select app_private.is_admin()));
create policy customer_preferences_delete on public.customer_preferences
  for delete to authenticated using ((select app_private.is_admin()));

-- Offers: owner manages; manager can view.
create policy offers_select on public.offers
  for select to authenticated using ((select app_private.is_admin()));
create policy offers_insert on public.offers
  for insert to authenticated with check ((select app_private.is_owner()));
create policy offers_update on public.offers
  for update to authenticated
  using ((select app_private.is_owner())) with check ((select app_private.is_owner()));
create policy offers_delete on public.offers
  for delete to authenticated using ((select app_private.is_owner()));

-- Workflow tables: admins can read. State changes (confirm visit, redeem
-- reward, update complaint …) are added in later phases as audited,
-- transaction-safe database functions — not as raw table writes.
create policy visits_select on public.visits
  for select to authenticated using ((select app_private.is_admin()));
create policy offer_redemptions_select on public.offer_redemptions
  for select to authenticated using ((select app_private.is_admin()));
create policy feedback_select on public.feedback
  for select to authenticated using ((select app_private.is_admin()));
create policy complaints_select on public.complaints
  for select to authenticated using ((select app_private.is_admin()));
create policy complaint_followups_select on public.complaint_followups
  for select to authenticated using ((select app_private.is_admin()));

-- Audit log: owner only, read only.
create policy audit_logs_select on public.audit_logs
  for select to authenticated using ((select app_private.is_owner()));

-- Table privileges for signed-in users (RLS above still applies row by row).
grant select, insert, update, delete on
  public.admin_users,
  public.customers,
  public.family_members,
  public.customer_preferences,
  public.offers
to authenticated;

grant select on
  public.visits,
  public.offer_redemptions,
  public.feedback,
  public.complaints,
  public.complaint_followups,
  public.audit_logs
to authenticated;

-- Audit log is append-only for every API role, including the service role.
revoke update, delete, truncate on public.audit_logs from authenticated, service_role, anon;

-- -----------------------------------------------------------------------------
-- Guard: there must always be at least one active owner.
-- -----------------------------------------------------------------------------
create function app_private.ensure_active_owner_remains()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if old.role = 'owner' and old.is_active
     and (tg_op = 'DELETE' or new.role <> 'owner' or not new.is_active)
     and not exists (
       select 1 from public.admin_users a
       where a.id <> old.id and a.role = 'owner' and a.is_active
     )
  then
    raise exception 'At least one active owner account is required'
      using errcode = 'P0001';
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

create trigger admin_users_keep_owner
  before update of role, is_active or delete on public.admin_users
  for each row execute function app_private.ensure_active_owner_remains();

-- -----------------------------------------------------------------------------
-- Audit triggers: every insert / update / delete on business tables is logged.
-- Server code may set `app.actor_type` = 'customer' for portal submissions.
-- -----------------------------------------------------------------------------
create function app_private.audit_row_change()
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

    -- Nothing but updated_at changed: don't log noise.
    if cardinality(v_changed) = 0 then
      return new;
    end if;
  end if;

  insert into public.audit_logs
    (actor_type, actor_id, action, table_name, record_id, old_data, new_data, changed_fields)
  values (
    v_actortype,
    v_actor,
    lower(tg_op),
    tg_table_name,
    coalesce((v_new ->> 'id'), (v_old ->> 'id'))::uuid,
    v_old,
    v_new,
    v_changed
  );

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function
  app_private.ensure_active_owner_remains(),
  app_private.audit_row_change()
from public, anon, authenticated;

do $$
declare
  t text;
begin
  foreach t in array array[
    'admin_users', 'customers', 'family_members', 'customer_preferences', 'offers',
    'visits', 'offer_redemptions', 'feedback', 'complaints', 'complaint_followups'
  ]
  loop
    execute format(
      'create trigger %I after insert or update or delete on public.%I
         for each row execute function app_private.audit_row_change()',
      t || '_audit', t
    );
  end loop;
end;
$$;
