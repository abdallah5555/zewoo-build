-- 0307 · الحجز المسبق بتحويل — السكيمة
--
-- المطبخ البيتي بيطبخ لما الطلب ييجي، فالحجز المسبق لازم يبقى وقته معروف من
-- الأول. الشكل اللي اتوافق عليه (١٧ ديسمبر):
--   • المطبخ بيحدد أوقات وسقف لكل وقت، والافتراضي ٥، وهو اللي يرفعه.
--   • العميل بيحوّل للمطبخ على المحفظة مباشرة، والمنصة مش وسيط ومش ضامن.
--   • المطبخ مالوش «رفض»: عنده «أكدت الاستلام» أو «لسه ما وصلنيش».
--   • «لسه ما وصلنيش» + انتهاء الساعة → الأوردر يتلغي ويدخل طابور تسوية،
--     والعداد بيزيد، وعند ٣ الحساب يروح مراجعة أوبس.
--   • التحويل **مش** بيدخل `cash_ledger`. مفيش فلوس بتتحرك في الدفتر من هنا.

create table if not exists public.shop_slots (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops (id) on delete cascade,
  day date not null,
  from_time time not null,
  to_time time not null,
  capacity integer not null default 5 check (capacity between 1 and 50),
  is_open boolean not null default true,
  created_at timestamptz not null default now(),
  unique (shop_id, day, from_time),
  check (to_time > from_time)
);

comment on table public.shop_slots is
  'أوقات الحجز المسبق لمطبخ بيتي: يوم + من/لـ + سقف أوردرات. الافتراضي ٥.';

create table if not exists public.order_transfers (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  claimed_at timestamptz not null default now(),
  reference text,
  state text not null default 'claimed' check (state in ('claimed', 'confirmed', 'expired')),
  confirmed_at timestamptz,
  confirmed_by uuid references public.profiles (id),
  expires_at timestamptz not null default (now() + interval '1 hour')
);

comment on table public.order_transfers is
  'تحويل العميل للمطبخ: العميل بيقول إنه حوّل، والمطبخ بيأكد. مفيش صف في cash_ledger.';

create table if not exists public.transfer_disputes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  shop_id uuid not null references public.shops (id) on delete cascade,
  claimed_amount_cents integer,
  state text not null default 'open' check (state in ('open', 'resolved')),
  note text,
  resolved_by uuid references public.profiles (id),
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

comment on table public.transfer_disputes is
  'طابور «محتاج تسوية»: مبلغ بين العميل والمطبخ. المنصة بتوسّط في المعلومة بس، مش في الفلوس.';

alter table public.orders
  add column if not exists scheduled_for timestamptz,
  add column if not exists schedule_slot_id uuid references public.shop_slots (id) on delete set null,
  add column if not exists transfer_state text not null default 'none'
    check (transfer_state in ('none', 'claimed', 'confirmed', 'expired'));

comment on column public.orders.scheduled_for is
  'ميعاد الحجز المسبق. فاضي = أوردر عادي. الأوردر ما يظهرش للمندوب قبل الميعاد بنص ساعة.';

alter table public.shops
  add column if not exists transfer_unconfirmed_count integer not null default 0;

comment on column public.shops.transfer_unconfirmed_count is
  'كام مرة العميل قال حوّل والمطبخ قال «لسه ما وصلنيش» لحد ما الساعة خلصت. عند ٣ → مراجعة أوبس.';

-- السقف بيتحسب على الأوردرات اللي لسه قايمة: الملغي والفاشل بيفكّوا المقعد.
create or replace function public.slot_taken(p_slot_id uuid)
returns integer
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select count(*)::integer
    from public.orders o
   where o.schedule_slot_id = p_slot_id
     and o.status not in ('cancelled', 'failed');
$$;

comment on function public.slot_taken(uuid) is
  'المقاعد الماخوذة في سلوت. الأوردر الملغي أو الفاشل ما بيعدّش.';

alter table public.shop_slots enable row level security;
alter table public.order_transfers enable row level security;
alter table public.transfer_disputes enable row level security;

drop policy if exists shop_slots_shop_write on public.shop_slots;
create policy shop_slots_shop_write on public.shop_slots
  for all to authenticated
  using (public.is_shop_member(shop_id))
  with check (public.is_shop_member(shop_id));

drop policy if exists shop_slots_customer_read on public.shop_slots;
create policy shop_slots_customer_read on public.shop_slots
  for select to authenticated
  using (is_open and day >= current_date);

drop policy if exists order_transfers_customer_insert on public.order_transfers;
create policy order_transfers_customer_insert on public.order_transfers
  for insert to authenticated
  with check (exists (select 1 from public.orders o
                       where o.id = order_id and o.customer_id = auth.uid()));

drop policy if exists order_transfers_shop_read on public.order_transfers;
create policy order_transfers_shop_read on public.order_transfers
  for select to authenticated
  using (public.is_shop_member(shop_id)
         or exists (select 1 from public.orders o
                     where o.id = order_id and o.customer_id = auth.uid())
         or public.my_role() = 'ops');

drop policy if exists transfer_disputes_ops on public.transfer_disputes;
create policy transfer_disputes_ops on public.transfer_disputes
  for all to authenticated
  using (public.my_role() = 'ops')
  with check (public.my_role() = 'ops');

grant select, insert, update, delete on public.shop_slots to authenticated;
grant select, insert, update on public.order_transfers to authenticated;
grant select, insert, update on public.transfer_disputes to authenticated;
grant execute on function public.slot_taken(uuid) to authenticated;
CREATE OR REPLACE FUNCTION public.courier_basket_feed()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_approved boolean;
    v_lat      double precision;
    v_lng      double precision;
    v_seen     timestamptz;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select (review_status = 'approved' and not is_suspended) into v_approved
      from public.couriers where profile_id = auth.uid();
    if coalesce(v_approved, false) is not true then return '[]'::jsonb; end if;

    perform public.dispatch_sweep(4);

    select cl.lat, cl.lng, cl.seen_at into v_lat, v_lng, v_seen
      from public.courier_locations cl
     where cl.courier_id = auth.uid();
    if v_seen is null or v_seen < now() - interval '5 minutes' then
        v_lat := null;
        v_lng := null;
    end if;

    return coalesce((
        select jsonb_agg(public.courier_basket(o.id)
                         order by (o.courier_id = auth.uid()) desc, o.needs_help desc, o.placed_at)
          from public.orders o
          left join lateral (select pt.lat, pt.lng from public._order_point(o.id) pt) p on true
         where (
                 -- شغلي أنا: أي أوردر مسند ليّا ولسه مفتوح، بأي خطوة وصل.
                 (o.courier_id = auth.uid()
                  and o.status not in ('delivered', 'cancelled', 'failed'))
                 or
                 -- أو أوردر متاح للاستلام (السلوك القديم).
                 (public.courier_order_claimable(o.id)
                  and not exists (select 1 from public.order_offers f
                                   where f.order_id = o.id
                                     and f.courier_id = auth.uid()
                                     and f.response = 'rejected')
                  and (
                        o.needs_help
                        or v_lat is null
                        or v_lng is null
                        or p.lat is null
                        or p.lng is null
                        or public.earth_distance(public.ll_to_earth(v_lat, v_lng),
                                                 public.ll_to_earth(p.lat, p.lng)) <= 15000
                      ))
               )
           -- 0307: أوردر محجوز لميعاد ما يظهرش للمندوب غير قبل الميعاد بنص ساعة.
           and (o.scheduled_for is null or o.scheduled_for <= now() + interval '30 minutes')
           and coalesce((select pr.is_test from public.profiles pr where pr.id = o.customer_id), false)
               = coalesce((select pr.is_test from public.profiles pr where pr.id = auth.uid()), false)
    ), '[]'::jsonb);
end $function$

