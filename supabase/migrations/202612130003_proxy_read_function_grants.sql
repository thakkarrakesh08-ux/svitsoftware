-- Fix proxy preload/read failures:
-- "permission denied for function proxy_allocation_can_read"
-- The phase 13 proxy read-helper functions are SECURITY DEFINER but were not
-- granted to authenticated, so RLS policies that call them fail.
grant execute on function public.proxy_requirement_can_read(uuid) to authenticated;
grant execute on function public.proxy_allocation_can_read(uuid) to authenticated;
grant execute on function public.proxy_suggestion_can_read(uuid) to authenticated;
grant execute on function public.proxy_event_can_read(uuid) to authenticated;
grant execute on function public.proxy_snapshot_can_read(uuid) to authenticated;
grant execute on function public.proxy_override_can_read(uuid) to authenticated;
