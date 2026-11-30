-- Same customer saved twice with differently formatted phones (0713 631 660 vs 0713631660 vs +255713631660).
-- 1) td_phone_norm(): one standard form for comparing phones (07xxxxxxxx).
-- 2) td_merge_customers(keep, dup): moves everything from dup to keep, then deletes dup.
-- 3) td_merge_duplicate_customers(shop): merges every group of customers with the same phone in a shop
--    (keeps the one with most sales, then the oldest).
-- Safe to run more than once.

create or replace function public.td_phone_norm(p text)
returns text language plpgsql immutable as $$
declare d text := regexp_replace(coalesce(p,''), '\D', '', 'g');
begin
  if d like '255%' and length(d) = 12 then d := '0' || substr(d, 4);
  elsif length(d) = 9 and left(d,1) in ('6','7') then d := '0' || d;
  end if;
  return nullif(d, '');
end $$;

create index if not exists customers_phone_norm_idx on public.customers (shop_id, public.td_phone_norm(phone));

create or replace function public.td_merge_customers(p_keep text, p_dup text)
returns void language plpgsql security definer set search_path = public as $$
declare k record; d record; r record;
begin
  if p_keep = p_dup then raise exception 'Choose two different customers'; end if;
  select * into k from public.customers where id::text = p_keep;
  select * into d from public.customers where id::text = p_dup;
  if k is null or d is null then raise exception 'Customer not found'; end if;
  if k.shop_id <> d.shop_id then raise exception 'Customers are in different shops'; end if;
  if auth.uid() is not null and not public.td_is_shop_manager(k.shop_id) then raise exception 'Only the shop admin can merge customers'; end if;
  -- every column that references customers(id)
  for r in
    select c.conrelid::regclass as tbl, a.attname as col, format_type(a.atttypid, a.atttypmod) as typ
    from pg_constraint c
    join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
    where c.contype = 'f' and c.confrelid = 'public.customers'::regclass and array_length(c.conkey,1) = 1
  loop
    execute format('update %s set %I = %L::%s where %I::text = %L', r.tbl, r.col, p_keep, r.typ, r.col, p_dup);
  end loop;
  -- common tables that may hold customer_id without a foreign key
  update public.sales set customer_id = k.id where customer_id::text = p_dup;
  if to_regclass('public.customer_contacts') is not null then
    execute format('update public.customer_contacts set customer_id = %L where customer_id::text = %L', k.id, p_dup);
  end if;
  update public.customers set
    total_spent = coalesce(k.total_spent,0) + coalesce(d.total_spent,0),
    visit_count = coalesce(k.visit_count,0) + coalesce(d.visit_count,0),
    phone = coalesce(nullif(trim(k.phone),''), d.phone),
    name  = case when coalesce(nullif(trim(k.name),''),'Customer') = 'Customer' then coalesce(d.name, k.name) else k.name end
  where id = k.id;
  delete from public.customers where id = d.id;
end $$;
grant execute on function public.td_merge_customers(text, text) to authenticated;

create or replace function public.td_merge_duplicate_customers(p_shop uuid default null)
returns int language plpgsql security definer set search_path = public as $$
declare g record; keep text; dup text; n int := 0;
begin
  if p_shop is not null and auth.uid() is not null and not public.td_is_shop_manager(p_shop) then raise exception 'Only the shop admin can merge customers'; end if;
  for g in
    select c.shop_id, public.td_phone_norm(c.phone) as ph
    from public.customers c
    where length(coalesce(public.td_phone_norm(c.phone),'')) >= 9 and (p_shop is null or c.shop_id = p_shop)
      and (auth.uid() is null or public.td_is_shop_manager(c.shop_id))
    group by 1, 2 having count(*) > 1
  loop
    select c.id::text into keep from public.customers c
    where c.shop_id = g.shop_id and public.td_phone_norm(c.phone) = g.ph
    order by (select count(*) from public.sales s where s.customer_id = c.id) desc, c.created_at asc nulls last
    limit 1;
    for dup in select c.id::text from public.customers c
               where c.shop_id = g.shop_id and public.td_phone_norm(c.phone) = g.ph and c.id::text <> keep
    loop
      perform public.td_merge_customers(keep, dup); n := n + 1;
    end loop;
  end loop;
  return n;
end $$;
grant execute on function public.td_merge_duplicate_customers(uuid) to authenticated;

-- find (or create) a customer by phone, matching any phone format
create or replace function public.td_find_or_create_customer(p_shop uuid, p_name text, p_phone text)
returns setof public.customers language plpgsql security definer set search_path = public as $$
declare v_id text; v_ph text := public.td_phone_norm(p_phone);
begin
  if not public.td_can_shop(p_shop) then raise exception 'Not allowed for this shop'; end if;
  if length(coalesce(v_ph,'')) >= 9 then
    select id::text into v_id from public.customers where shop_id = p_shop and public.td_phone_norm(phone) = v_ph
    order by created_at asc nulls last limit 1;
  end if;
  if v_id is null then
    insert into public.customers(shop_id, name, phone, total_spent, visit_count)
    values (p_shop, coalesce(nullif(trim(p_name),''),'Customer'), nullif(trim(p_phone),''), 0, 0)
    returning id::text into v_id;
  else
    update public.customers set name = coalesce(nullif(trim(p_name),''), name)
    where id::text = v_id and coalesce(nullif(trim(name),''),'Customer') = 'Customer';
  end if;
  return query select * from public.customers where id::text = v_id;
end $$;
grant execute on function public.td_find_or_create_customer(uuid, text, text) to authenticated;

notify pgrst, 'reload schema';
