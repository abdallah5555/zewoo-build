-- 0408: عمولة الأكل البيتي كانت بتتحسب على `orders.kind = 'home_food'`،
-- والقيمة دي مش موجودة في الطلبات خالص (المستخدم: shop / buy_for_me / parcel).
-- يعني النسبة اللي المطبخ البيتي شايفها في شاشته (`home_food_rate`) **كانت
-- بتتعرض ومش بتتحسب** في أي مكان: لا في نصيب المنصة، ولا في مستحق الموزّع،
-- ولا في شاشات فلوس الأوبس.
--
-- الصح إن الحسبة تتبع **نوع المحل** نفسه مش نوع الطلب: مطبخ بيتي =
-- `shops.seller_kind = 'home_kitchen'`، والمبلغ اللي بيتحسب عليه = مجموع طلباته
-- في الأوردر (`order_shops.subtotal_cents`)، لأن الأوردر ممكن يكون فيه أكتر من
-- محل، وكل واحد ليه نوعه.
--
-- نفس التوقيع ونفس البوابة (wallet_is_open) — اللي بيتغير هو أساس الحساب بس.

create or replace function public.platform_share_cents(p_order_id uuid)
returns integer
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    select case
             when not public.wallet_is_open() then 0
             else coalesce(round(o.delivery_fee_cents * s.captain_commission_bps / 10000.0), 0)::integer
                  + coalesce((
                        select sum(round(os.subtotal_cents * s.home_food_commission_bps / 10000.0))::integer
                          from public.order_shops os
                          join public.shops sh on sh.id = os.shop_id
                         where os.order_id = o.id
                           and sh.seller_kind = 'home_kitchen'
                    ), 0)
           end
      from public.orders o
      cross join public.app_settings s
     where o.id = p_order_id
$function$;
