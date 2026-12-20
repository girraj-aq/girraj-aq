-- =============================================================================
-- The Pankh CRM — initial data
-- Safe to run more than once (ON CONFLICT DO NOTHING).
--
-- The five launch offers. Minimum bill, validity and terms below are starting
-- values only: the Owner must review and adjust them before launch.
-- =============================================================================
insert into public.offers
  (code, title, description, terms_and_conditions, min_bill_amount, redeem_within_days, requires_occasion, display_order)
values
  ('DECORATION', 'Birthday / Anniversary Decoration',
   'Complimentary table decoration for your birthday or anniversary celebration.',
   'Available within 3 days before or after a birthday or anniversary registered with us. Advance notice may be required. One reward per visit. Cannot be combined with other offers.',
   0, 1, true, 1),
  ('DESSERT', 'Complimentary Dessert',
   'Enjoy a complimentary dessert with your meal.',
   'One dessert per table. Chef''s choice from the day''s dessert menu. One reward per visit. Cannot be combined with other offers.',
   0, 1, false, 2),
  ('ICE_CREAM', 'Complimentary Ice Cream',
   'Enjoy a complimentary scoop of ice cream.',
   'One scoop per table. Subject to availability. One reward per visit. Cannot be combined with other offers.',
   0, 1, false, 3),
  ('FLAT_10', 'Flat 10% OFF',
   'Flat 10% off on your food bill.',
   'Applicable on food items only, before taxes. Not valid on beverages already discounted. One reward per visit. Cannot be combined with other offers.',
   0, 1, false, 4),
  ('WELCOME_DRINK', 'Complimentary Welcome Drink',
   'A refreshing welcome drink for your table.',
   'One welcome drink per guest, up to the registered party size. Non-alcoholic. One reward per visit. Cannot be combined with other offers.',
   0, 1, false, 5)
on conflict (code) do nothing;

-- -----------------------------------------------------------------------------
-- First Owner account (run manually ONCE in the Supabase SQL editor after the
-- owner's login has been created under Authentication → Users):
--
--   insert into public.admin_users (id, email, full_name, role)
--   select id, lower(email), 'Owner Name', 'owner'
--   from auth.users where email = 'owner@example.com';
-- -----------------------------------------------------------------------------
