-- =============================================================================
-- The Pankh CRM — Migration 0005: Feedback and complaints (Phase 4)
--   * feedback access token per visit (only its hash is stored)
--   * portal_set_feedback_token / portal_feedback_context / portal_submit_feedback
--   * first-visit feedback, new complaints, and follow-ups on earlier complaints,
--     all written in one transaction
--   * admin_update_complaint: status, assignment, notes, resolution (audited)
--
-- Who can give feedback for a visit?
--   Only the phone that made the check-in (it holds a random token in an
--   HTTP-only cookie) and only after staff confirmed the visit at the table.
--   Knowing a mobile number is never enough to see or answer anything.
--
-- Complaint statuses:
--   open         new, or the customer reported no improvement
--   in_progress  staff are working on it
--   resolved     staff fixed it; the customer is asked on their next visit
--   closed       finished; no more follow-up questions
-- =============================================================================

alter table public.visits add column feedback_token_hash bytea
  check (feedback_token_hash is null or octet_length(feedback_token_hash) = 32);

comment on column public.visits.feedback_token_hash is
  'SHA-256 of the secret the check-in phone holds; lets that phone give feedback for this visit.';

-- How long after the visit feedback can be given.
create function app_private.feedback_window()
returns interval
language sql
immutable
set search_path = ''
as $$ select interval '48 hours' $$;

-- -----------------------------------------------------------------------------
-- Token: set right after check-in by the server, using the submission key
-- that only the checking-in phone knows. Re-issuing (retry) replaces it.
-- -----------------------------------------------------------------------------
create function public.portal_set_feedback_token(p_visit_id uuid, p_submission_key uuid, p_token_hash text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_token_hash is null or p_token_hash !~ '^[0-9a-f]{64}$' then
    raise exception 'Invalid token' using errcode = '22023';
  end if;
  perform set_config('app.actor_type', 'customer', true);
  update public.visits
     set feedback_token_hash = decode(p_token_hash, 'hex')
   where id = p_visit_id and submission_key = p_submission_key and status <> 'cancelled';
  return found;
end;
$$;

-- The visit a token belongs to, or nothing.
create function app_private.visit_for_token(p_visit_id uuid, p_token_hash text)
returns public.visits
language sql
stable
security definer
set search_path = ''
as $$
  select v.*
  from public.visits v
  where v.id = p_visit_id
    and p_token_hash ~ '^[0-9a-f]{64}$'
    and v.feedback_token_hash = decode(p_token_hash, 'hex')
$$;

-- Earlier complaints the customer is asked about: not closed, from an
-- earlier visit, and not yet answered for this visit.
create function app_private.followup_complaints(v public.visits)
returns setof public.complaints
language sql
stable
security definer
set search_path = ''
as $$
  select c.*
  from public.complaints c
  join public.visits cv on cv.id = c.visit_id
  where c.customer_id = v.customer_id
    and c.visit_id <> v.id
    and cv.visit_at < v.visit_at
    and c.status in ('open', 'in_progress', 'resolved')
    and not exists (
      select 1 from public.complaint_followups f where f.complaint_id = c.id and f.visit_id = v.id
    )
  order by c.created_at
$$;

-- -----------------------------------------------------------------------------
-- What the feedback page may show. States:
--   invalid                 unknown visit or wrong token
--   cancelled               visit was cancelled
--   awaiting_confirmation   staff have not confirmed the visit yet
--   submitted               feedback already given
--   closed                  more than 48 hours after the visit
--   ready                   form can be shown
-- Only for "ready": is_first_visit and the earlier complaints (reference,
-- category and date — never the text, names or other details).
-- -----------------------------------------------------------------------------
create function public.portal_feedback_context(p_visit_id uuid, p_token_hash text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v public.visits%rowtype;
begin
  select * into v from app_private.visit_for_token(p_visit_id, p_token_hash);
  if v.id is null then
    return jsonb_build_object('state', 'invalid');
  end if;
  if v.status = 'cancelled' then
    return jsonb_build_object('state', 'cancelled', 'visit_ref', v.visit_ref);
  end if;
  if v.status = 'pending' then
    return jsonb_build_object('state', 'awaiting_confirmation', 'visit_ref', v.visit_ref);
  end if;
  if v.feedback_status = 'submitted' then
    return jsonb_build_object('state', 'submitted', 'visit_ref', v.visit_ref);
  end if;
  if now() > v.visit_at + app_private.feedback_window() then
    return jsonb_build_object('state', 'closed', 'visit_ref', v.visit_ref);
  end if;

  return jsonb_build_object(
    'state', 'ready',
    'visit_ref', v.visit_ref,
    'is_first_visit', v.is_first_visit,
    'complaints', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id, 'ref', c.complaint_ref, 'category', c.category,
               'status', c.status, 'created_at', c.created_at)
             order by c.created_at)
      from app_private.followup_complaints(v) c
    ), '[]'::jsonb)
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- portal_submit_feedback: feedback + new complaints + follow-ups, one transaction.
--
-- p_feedback  {overall_rating, liked_most, <aspect>_rating …, suggestions, improvement_areas[]}
--             Required on a first visit; optional later (skipped when null).
-- p_complaints [{category, description}]  up to 5, one per category
-- p_followups  [{complaint_id, response, comment}]  answers about earlier complaints
--
-- Outcomes: submitted | already_submitted | not_allowed (any state but ready)
-- -----------------------------------------------------------------------------
create function public.portal_submit_feedback(
  p_visit_id    uuid,
  p_token_hash  text,
  p_feedback    jsonb default null,
  p_complaints  jsonb default '[]'::jsonb,
  p_followups   jsonb default '[]'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v        public.visits%rowtype;
  f        jsonb;
  c        record;
  v_areas  text[];
  v_count  integer := 0;
begin
  perform set_config('app.actor_type', 'customer', true);

  select * into v from app_private.visit_for_token(p_visit_id, p_token_hash);
  if v.id is null then
    return jsonb_build_object('outcome', 'not_allowed');
  end if;
  -- Serialise submissions for this visit (double taps, two tabs).
  select * into v from public.visits where id = v.id for update;

  if v.feedback_status = 'submitted' then
    return jsonb_build_object('outcome', 'already_submitted');
  end if;
  if v.status <> 'confirmed' or now() > v.visit_at + app_private.feedback_window() then
    return jsonb_build_object('outcome', 'not_allowed');
  end if;

  if p_feedback is not null and jsonb_typeof(p_feedback) <> 'object' then
    raise exception 'Feedback must be an object' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_complaints, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_complaints, '[]'::jsonb)) > 5 then
    raise exception 'Complaints must be a list of at most 5' using errcode = '22023';
  end if;
  if jsonb_typeof(coalesce(p_followups, '[]'::jsonb)) <> 'array'
     or jsonb_array_length(coalesce(p_followups, '[]'::jsonb)) > 50 then
    raise exception 'Follow-ups must be a list' using errcode = '22023';
  end if;

  f := p_feedback;
  if f is null
     and jsonb_array_length(coalesce(p_complaints, '[]'::jsonb)) = 0
     and jsonb_array_length(coalesce(p_followups, '[]'::jsonb)) = 0 then
    raise exception 'Nothing to submit' using errcode = '22023';
  end if;
  if f is null and v.is_first_visit then
    raise exception 'Overall rating is required' using errcode = '22023';
  end if;

  if f is not null then
    if (f ->> 'overall_rating') is null then
      raise exception 'Overall rating is required' using errcode = '22023';
    end if;
    select coalesce(array_agg(distinct a), '{}') into v_areas
    from jsonb_array_elements_text(coalesce(f -> 'improvement_areas', '[]'::jsonb)) a
    where a in ('food_quality', 'food_taste', 'ambience', 'interior', 'staff_behaviour',
                'service_speed', 'cleanliness', 'seating', 'garden_outdoor', 'billing', 'other');

    insert into public.feedback (
      visit_id, customer_id, liked_most,
      food_quality_rating, food_taste_rating, ambience_rating, interior_rating,
      staff_behaviour_rating, service_speed_rating, cleanliness_rating, seating_rating,
      garden_outdoor_rating, overall_rating, suggestions, improvement_areas
    ) values (
      v.id, v.customer_id, nullif(btrim(f ->> 'liked_most'), ''),
      (f ->> 'food_quality_rating')::smallint, (f ->> 'food_taste_rating')::smallint,
      (f ->> 'ambience_rating')::smallint, (f ->> 'interior_rating')::smallint,
      (f ->> 'staff_behaviour_rating')::smallint, (f ->> 'service_speed_rating')::smallint,
      (f ->> 'cleanliness_rating')::smallint, (f ->> 'seating_rating')::smallint,
      (f ->> 'garden_outdoor_rating')::smallint, (f ->> 'overall_rating')::smallint,
      nullif(btrim(f ->> 'suggestions'), ''), v_areas
    );
  end if;

  -- New complaints, linked to this visit.
  insert into public.complaints (customer_id, visit_id, category, description)
  select v.customer_id, v.id, (x ->> 'category')::public.complaint_category, btrim(x ->> 'description')
  from jsonb_array_elements(coalesce(p_complaints, '[]'::jsonb)) x;

  -- Follow-ups: only for this customer's earlier, not-closed complaints.
  for c in
    select (x ->> 'complaint_id')::uuid as complaint_id,
           (x ->> 'response')::public.followup_response as response,
           nullif(btrim(x ->> 'comment'), '') as comment
    from jsonb_array_elements(coalesce(p_followups, '[]'::jsonb)) x
  loop
    if not exists (select 1 from app_private.followup_complaints(v) fc where fc.id = c.complaint_id) then
      raise exception 'Unknown complaint' using errcode = '22023';
    end if;

    insert into public.complaint_followups (complaint_id, visit_id, customer_id, response, comment)
    values (c.complaint_id, v.id, v.customer_id, c.response, c.comment);
    v_count := v_count + 1;

    -- "No improvement" on a complaint staff marked resolved reopens it.
    if c.response = 'not_improved' then
      perform set_config('app.audit_reason', 'Customer reported no improvement', true);
      update public.complaints
         set status = 'open', resolved_at = null, resolved_by = null
       where id = c.complaint_id and status = 'resolved';
      perform set_config('app.audit_reason', '', true);
    end if;
  end loop;

  update public.visits set feedback_status = 'submitted' where id = v.id;

  return jsonb_build_object(
    'outcome', 'submitted',
    'complaints', jsonb_array_length(coalesce(p_complaints, '[]'::jsonb)),
    'followups', v_count
  );
end;
$$;

-- -----------------------------------------------------------------------------
-- Staff: update a complaint. Every change is in the audit log (complete
-- history); the reason/note given here is stored with it.
--   * resolving needs resolution details
--   * reopening (to open / in_progress) clears the resolved / closed stamps
--   * the assignee must be an active admin
-- -----------------------------------------------------------------------------
create function public.admin_update_complaint(
  p_complaint_id        uuid,
  p_status              public.complaint_status,
  p_assigned_to         uuid default null,
  p_internal_notes      text default null,
  p_resolution_details  text default null
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  c public.complaints%rowtype;
  v_resolution text := nullif(btrim(p_resolution_details), '');
begin
  perform app_private.require_admin();

  if p_status is null then
    raise exception 'Choose a status' using errcode = '22023';
  end if;
  if p_assigned_to is not null and not exists (
       select 1 from public.admin_users where id = p_assigned_to and is_active) then
    raise exception 'Assign the complaint to an active staff member' using errcode = '22023';
  end if;
  if char_length(coalesce(p_internal_notes, '')) > 4000 or char_length(coalesce(v_resolution, '')) > 4000 then
    raise exception 'Notes are too long (4000 characters at most)' using errcode = '22023';
  end if;

  select * into c from public.complaints where id = p_complaint_id for update;
  if not found then
    raise exception 'Complaint not found' using errcode = 'P0002';
  end if;

  if p_status in ('resolved', 'closed') and coalesce(v_resolution, c.resolution_details) is null then
    raise exception 'Describe how the complaint was resolved' using errcode = '22023';
  end if;

  update public.complaints
     set status             = p_status,
         assigned_to        = p_assigned_to,
         internal_notes     = nullif(btrim(p_internal_notes), ''),
         resolution_details = coalesce(v_resolution, resolution_details),
         resolved_at        = case
                                when p_status in ('open', 'in_progress') then null
                                when c.resolved_at is null then now()
                                else c.resolved_at end,
         resolved_by        = case
                                when p_status in ('open', 'in_progress') then null
                                when c.resolved_at is null then auth.uid()
                                else c.resolved_by end,
         closed_at          = case when p_status = 'closed' then coalesce(c.closed_at, now()) end,
         closed_by          = case when p_status = 'closed' then coalesce(c.closed_by, auth.uid()) end
   where id = c.id
  returning * into c;

  return jsonb_build_object('complaint_id', c.id, 'status', c.status);
end;
$$;

-- -----------------------------------------------------------------------------
-- Privileges
-- -----------------------------------------------------------------------------
revoke all on function app_private.feedback_window() from public, anon;
revoke all on function app_private.visit_for_token(uuid, text) from public, anon, authenticated;
revoke all on function app_private.followup_complaints(public.visits) from public, anon, authenticated;

revoke all on function public.portal_set_feedback_token(uuid, uuid, text) from public, anon, authenticated;
revoke all on function public.portal_feedback_context(uuid, text) from public, anon, authenticated;
revoke all on function public.portal_submit_feedback(uuid, text, jsonb, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.portal_set_feedback_token(uuid, uuid, text) to service_role;
grant execute on function public.portal_feedback_context(uuid, text) to service_role;
grant execute on function public.portal_submit_feedback(uuid, text, jsonb, jsonb, jsonb) to service_role;

revoke all on function public.admin_update_complaint(uuid, public.complaint_status, uuid, text, text) from public, anon;
grant execute on function public.admin_update_complaint(uuid, public.complaint_status, uuid, text, text) to authenticated;
