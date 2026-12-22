-- 0406: مستحق الموزّع كان بيتحسب من **عملاء** الموزّع، والقرار بيقول العكس.
--
-- قرار عبدالله (١٩ ديسمبر، عن طريق main): «العميل ملوش عمولة — إحنا بناخد من
-- المحلات والأكل البيتي والمناديب». يعني الموزّع بيكسب من **الناس اللي جابهم**
-- (محلات/مطابخ بيتي/مناديب)، مش من العملاء اللي طلبوا.
--
-- اللي كان شغال: `distributor_earnings` بتجمع على `profiles.distributor_id`
-- بتاع **العميل** صاحب الطلب. النتيجة: موزّع جاب ٥ محلات و١٠ مناديب مستحقه
-- صفر، وموزّع تاني ملوش أي علاقة بالمحلات بياخد على طلبات عملاء. ده غلط في
-- اتجاه الفلوس نفسه، مش في العرض.
--
-- اللي بقى:
--   · حصة التوصيل (delivery_fee × captain_commission_bps) بتتنسسب لموزّع
--     **المندوب** اللي وصّل.
--   · حصة الأكل البيتي (basket_total × home_food_commission_bps) بتتنسسب لموزّع
--     **المحل** (shop_members.is_owner → profiles.distributor_id).
--   · الاشتراك: ٢٠٪ من سعر الاشتراك × عدد اشتراكات محلاته السارية.
--     (مفيش سجل دفعات للاشتراكات لحد دلوقتي — `shop_subscriptions` فيها
--     التواريخ بس. فالحساب على الفترة السارية، ومكتوب في الرد.)
--   · البوابة زي ما هي: كل الأرقام صفر قبل ١ مارس (wallet_is_open).
--
-- الشكل الخارجي للرد ما اتغيرش: نفس المفاتيح اللي الشاشات بتقراها.

create or replace function public.distributor_earnings(p_distributor_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_dist        public.distributors;
    v_trip_cents  integer := 0;
    v_home_cents  integer := 0;
    v_subs_base   integer := 0;
    v_orders      integer := 0;
    v_subs        integer := 0;
    v_paid        integer := 0;
    v_people      integer := 0;
    v_shops       integer := 0;
    v_couriers    integer := 0;
begin
    select * into v_dist from public.distributors where id = p_distributor_id;
    if not found then raise exception 'NO_DISTRIBUTOR'; end if;

    select count(*) into v_people from public.profiles where distributor_id = p_distributor_id;
    select count(*) into v_couriers
      from public.profiles where distributor_id = p_distributor_id and role = 'courier';
    select count(distinct m.shop_id) into v_shops
      from public.shop_members m
      join public.profiles p on p.id = m.profile_id
     where m.is_owner and p.distributor_id = p_distributor_id;

    if public.wallet_is_open() then
        -- حصة التوصيل: أوردرات المناديب بتوعه.
        select coalesce(sum(round(o.delivery_fee_cents * s.captain_commission_bps / 10000.0)), 0)::integer
          into v_trip_cents
          from public.orders o
          join public.profiles p on p.id = o.courier_id
          cross join public.app_settings s
         where o.status = 'delivered'
           and p.distributor_id = p_distributor_id;

        -- حصة الأكل البيتي: أوردرات مطابخه البيتية.
        -- ملاحظة مهمة: `platform_share_cents` بتحسب الحصة دي على `orders.kind =
        -- 'home_food'`، والقيمة دي مش موجودة في الطلبات خالص (shop / buy_for_me
        -- / parcel). يعني عمولة الأكل البيتي معروضة للمطبخ (`home_food_rate`)
        -- ومش بتتحسب في أي مكان. هنا بتتحسب من نوع المحل نفسه، على مجموع
        -- طلباته في الأوردر.
        select coalesce(sum(round(os.subtotal_cents * s.home_food_commission_bps / 10000.0)), 0)::integer
          into v_home_cents
          from public.order_shops os
          join public.shops sh on sh.id = os.shop_id and sh.seller_kind = 'home_kitchen'
          join public.orders o on o.id = os.order_id and o.status = 'delivered'
          join public.shop_members m on m.shop_id = os.shop_id and m.is_owner
          join public.profiles p on p.id = m.profile_id
          cross join public.app_settings s
         where p.distributor_id = p_distributor_id;

        -- الاشتراكات السارية لمحلاته (السعر من الإعدادات).
        select coalesce(count(*) * max(s.shop_subscription_price_cents), 0)::integer
          into v_subs_base
          from public.shop_subscriptions ss
          join public.shop_members m on m.shop_id = ss.shop_id and m.is_owner
          join public.profiles p on p.id = m.profile_id
          cross join public.app_settings s
         where p.distributor_id = p_distributor_id
           and ss.is_active
           and ss.expires_at >= current_date;
    end if;

    v_orders := round((v_trip_cents + v_home_cents) * v_dist.order_share_bps / 10000.0)::integer;
    v_subs   := round(v_subs_base * v_dist.subscription_share_bps / 10000.0)::integer;

    select coalesce(sum(amount_cents), 0)::integer into v_paid
      from public.distributor_payouts where distributor_id = p_distributor_id;

    return jsonb_build_object(
        'distributor_id', p_distributor_id,
        'code', v_dist.code,
        'people', v_people,
        'shops', v_shops,
        'couriers', v_couriers,
        'platform_share_cents', v_trip_cents + v_home_cents,
        'trip_share_cents', v_trip_cents,
        'home_share_cents', v_home_cents,
        'orders_share_cents', v_orders,
        'subscription_share_cents', v_subs,
        'subscription_basis', 'current_period',
        'earned_cents', v_orders + v_subs,
        'paid_cents', v_paid,
        'due_cents', greatest(v_orders + v_subs - v_paid, 0),
        'total_cents', v_orders + v_subs,
        'payable', public.wallet_is_open(),
        'note', case when public.wallet_is_open() then null else 'يبدأ ١ مارس' end);
end $function$;

-- لوحة الموزّع: الطلبات كانت بتتحسب على عملاء الموزّع برضه. بقت على طلبات
-- محلاته ومناديبه، وهي نفس الأرقام اللي بتتحاسب عليها.
create or replace function public.distributor_my_panel()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid  uuid := auth.uid();
    v_dist public.distributors;
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_dist from public.distributors where profile_id = v_uid;
    if not found then raise exception 'NOT_A_DISTRIBUTOR'; end if;

    return jsonb_build_object(
        'code', v_dist.code,
        'display_name', v_dist.display_name,
        'earnings', public.distributor_earnings(v_dist.id),
        'people', coalesce((
            select jsonb_agg(jsonb_build_object(
                       'id', p.id,
                       'name', p.full_name,
                       'phone', p.phone,
                       'role', p.role,
                       'is_test', p.is_test,
                       'joined_at', p.created_at
                   ) order by p.created_at desc)
              from public.profiles p
             where p.distributor_id = v_dist.id
        ), '[]'::jsonb),
        'orders', coalesce((
            select jsonb_build_object(
                       'delivered', count(*) filter (where o.status = 'delivered'),
                       'cancelled', count(*) filter (where o.status in ('cancelled', 'failed')),
                       'gmv_cents', coalesce(sum(o.total_cents) filter (where o.status = 'delivered'), 0))
              from public.orders o
             where exists (select 1 from public.profiles p
                            where p.id = o.courier_id and p.distributor_id = v_dist.id)
                or exists (select 1 from public.order_shops os
                             join public.shop_members m on m.shop_id = os.shop_id and m.is_owner
                             join public.profiles p on p.id = m.profile_id
                            where os.order_id = o.id and p.distributor_id = v_dist.id)
        ), '{}'::jsonb)
    );
end $function$;
