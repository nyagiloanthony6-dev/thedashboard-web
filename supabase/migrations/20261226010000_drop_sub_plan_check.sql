-- shops.sub_plan had an old fixed-list check (shops_sub_plan_check) from before plans moved
-- to platform_plans (Mipango). Plan names are now free text kept in step with plan_id,
-- so the check blocked saving shops on new or renamed plans (e.g. "Starter Pack").
alter table public.shops drop constraint if exists shops_sub_plan_check;
notify pgrst, 'reload schema';
