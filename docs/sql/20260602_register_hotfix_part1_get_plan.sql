-- 20260602_register_hotfix_part1_get_plan.sql
-- Run this first in DBeaver with Execute SQL Script / Alt+X.
-- Creates a small helper so the register RPC can read the self-signup Free Plan
-- without colliding with the register_free_workspace output column named plan_code.

create or replace function public.get_self_signup_free_plan()
returns public.subscription_plans
language sql
security definer
set search_path = public
as $$
  select sp.*
  from public.subscription_plans sp
  where sp.plan_code = 'free'
    and sp.is_self_signup_enabled = true
  limit 1
$$;
