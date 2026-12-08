-- New Supabase projects don't grant table access to the API roles by default.
-- The backend uses the service_role key (it bypasses row-level security, but
-- still needs table privileges); signed-in users use the authenticated role,
-- limited to their own rows by the RLS policies.
grant usage on schema public to authenticated, service_role;

grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

grant select, insert, update, delete on
  public.profiles, public.user_interests, public.email_preferences, public.dashboard_state,
  public.user_trials, public.user_learnings, public.user_events, public.saved_items,
  public.inbox_messages, public.orders, public.cart_items
to authenticated;

-- Tables created later get the same service_role access.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
