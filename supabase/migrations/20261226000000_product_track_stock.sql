-- Products that don't keep a stock count (restaurant dishes, services):
-- they sell any time and never show as out of stock / low stock.
alter table public.products add column if not exists track_stock boolean not null default true;
notify pgrst, 'reload schema';
