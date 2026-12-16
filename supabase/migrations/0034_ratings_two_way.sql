-- ============================================================
-- 0034 — التقييمات في الاتجاهين
-- العميل بيقيّم المحل (shop_ratings)، والمحل والمندوب بيقيّموا العميل
-- (customer_ratings). تقييم المندوب من العميل موجود من الأول في courier_ratings
-- ومش بنلمسه هنا. مفيش أي قاعدة ظهور أو حجب: القواعد دي لسه مش متحددة،
-- فالجداول بتخزن الأرقام والملاحظات وخلاص. مفيش فلوس ولا توزيع بيتأثر.
-- ============================================================

-- ---------- تقييم العميل للمحل ----------
create table if not exists public.shop_ratings (
    id          uuid primary key default gen_random_uuid(),
    order_id    uuid not null references public.orders(id) on delete cascade,
    shop_id     uuid not null references public.shops(id),
    customer_id uuid not null references public.profiles(id),
    stars       smallint not null check (stars between 1 and 5),
    note        text,
    created_at  timestamptz not null default now(),
    unique (order_id, shop_id)
);
create index if not exists shop_ratings_shop_idx on public.shop_ratings (shop_id, created_at desc);

-- ---------- تقييم المحل أو المندوب للعميل ----------
create table if not exists public.customer_ratings (
    id          uuid primary key default gen_random_uuid(),
    order_id    uuid not null references public.orders(id) on delete cascade,
    customer_id uuid not null references public.profiles(id),
    rater_id    uuid not null references public.profiles(id),
    rater_role  text not null check (rater_role in ('courier', 'shop')),
    shop_id     uuid references public.shops(id),
    stars       smallint not null check (stars between 1 and 5),
    note        text,
    created_at  timestamptz not null default now(),
    unique (order_id, rater_id),
    -- تقييم المحل لازم يكون مربوط بمحل، وتقييم المندوب مالوش محل
    check ((rater_role = 'shop' and shop_id is not null)
        or (rater_role = 'courier' and shop_id is null))
);
create index if not exists customer_ratings_customer_idx on public.customer_ratings (customer_id, created_at desc);

alter table public.shop_ratings     enable row level security;
alter table public.customer_ratings enable row level security;

-- التقييم بيتكتب مرة واحدة، فمفيش صلاحية تعديل ولا حذف لحد غير ops
grant select, insert on public.shop_ratings     to authenticated;
grant select, insert on public.customer_ratings to authenticated;

-- ---------- سياسات: العميل بيقيّم محل في طلب اتسلّم ----------
drop policy if exists shop_ratings_read on public.shop_ratings;
create policy shop_ratings_read on public.shop_ratings for select to authenticated
    using (customer_id = auth.uid()
           or public.is_ops()
           or exists (select 1 from public.shop_members m
                       where m.shop_id = shop_ratings.shop_id
                         and m.profile_id = auth.uid()));

drop policy if exists shop_ratings_insert on public.shop_ratings;
create policy shop_ratings_insert on public.shop_ratings for insert to authenticated
    with check (customer_id = auth.uid()
                and public.owns_delivered_order(order_id)
                and exists (select 1 from public.order_shops os
                             where os.order_id = shop_ratings.order_id
                               and os.shop_id = shop_ratings.shop_id));

-- ---------- سياسات: المحل والمندوب بيقيّموا العميل ----------
drop policy if exists customer_ratings_read on public.customer_ratings;
create policy customer_ratings_read on public.customer_ratings for select to authenticated
    using (customer_id = auth.uid()
           or rater_id = auth.uid()
           or public.is_ops()
           or (shop_id is not null
               and exists (select 1 from public.shop_members m
                            where m.shop_id = customer_ratings.shop_id
                              and m.profile_id = auth.uid())));

drop policy if exists customer_ratings_insert on public.customer_ratings;
create policy customer_ratings_insert on public.customer_ratings for insert to authenticated
    with check (rater_id = auth.uid()
                and customer_id <> auth.uid()
                and exists (select 1 from public.orders o
                             where o.id = customer_ratings.order_id
                               and o.customer_id = customer_ratings.customer_id
                               and o.status = 'delivered')
                and (
                    (rater_role = 'courier'
                     and shop_id is null
                     and exists (select 1 from public.orders o
                                  where o.id = customer_ratings.order_id
                                    and o.courier_id = auth.uid()))
                    or
                    (rater_role = 'shop'
                     and shop_id is not null
                     and public.is_shop_member(shop_id)
                     and exists (select 1 from public.order_shops os
                                  where os.order_id = customer_ratings.order_id
                                    and os.shop_id = customer_ratings.shop_id))
                ));

notify pgrst, 'reload schema';
