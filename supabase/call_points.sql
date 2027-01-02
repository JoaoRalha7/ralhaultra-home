-- Calls: points for the viewer who requested a slot that paid in the bonus hunt.
-- Run in the DASHBOARD Supabase project (safe to re-run).
-- call_points   = points earned by the call (multiplier x 10, capped)
-- call_credited = true once the points were added to the viewer's shop balance (so they are never credited twice)
alter table public.bonus_entries add column if not exists call_points int;
alter table public.bonus_entries add column if not exists call_credited boolean not null default false;
