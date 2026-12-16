-- 0197: تعليق أوردرين من ساعة الإلغاء لمدة ساعة، والسبب مكتوب في الكود نفسه.
-- lane الحسابات بيوصّل #E48X دلوقتي، و#45UM معاه في نفس الاختبار. الساعة
-- (١٥/٣٠) اتثبتت على أربعة أوردرات تانية، فمش خسرانين حاجة لو استنينا
-- ساعة على الاتنين دول. الحجز بينتهي لوحده الساعة ٠٩:١٥ — مش محتاج حد
-- يفتكر يشيله.

create or replace function public._close_stale_orders(
    p_shop_minutes integer default 15,
    p_courier_minutes integer default 30
) returns jsonb
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_shop    integer := 0;
    v_courier integer := 0;
    v_row     record;
begin
    -- المحل اللي مردش: الأوردر لسه placed ومحدش لمسه.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'placed'
           and o.courier_id is null
           -- ماسكين أوردرين مؤقتًا لحد ما سلسلة التوصيل تخلص (طلب من المين).
           -- الحجز بينتهي لوحده بعد الساعة، مش محتاج حد يفتكر يشيله.
           and not (o.code in ('E48X', '45UM') and now() < timestamptz '2026-12-14 09:15:00+02')
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_shop_minutes, 15), 1))
         order by o.created_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'المحل مردش على الأوردر خلال ' || greatest(coalesce(p_shop_minutes, 15), 1) || ' دقيقة، فالأوردر اتقفل لوحده.'
        );
        v_shop := v_shop + 1;
    end loop;

    -- المحل جهّز ومحدش خد الأوردر.
    for v_row in
        select o.id, o.code
          from public.orders o
         where o.status = 'ready'
           and o.courier_id is null
           and not (o.code in ('E48X', '45UM') and now() < timestamptz '2026-12-14 09:15:00+02')
           and o.created_at < now() - make_interval(mins => greatest(coalesce(p_courier_minutes, 30), 1))
         order by o.created_at
         limit 50
    loop
        perform public._system_cancel_order(
            v_row.id,
            'محدش خد الأوردر خلال ' || greatest(coalesce(p_courier_minutes, 30), 1) || ' دقيقة بعد ما بقى جاهز، فاتقفل لوحده.'
        );
        v_courier := v_courier + 1;
    end loop;

    return jsonb_build_object('shop_unanswered', v_shop, 'no_courier', v_courier);
end $function$;

-- نفس الساعة كل ٥ دقايق. لو الجدولة موجودة بنفس الاسم بنستبدلها بدل ما نكررها.
select cron.unschedule('close-stale-orders')
 where exists (select 1 from cron.job where jobname = 'close-stale-orders');

select cron.schedule(
    'close-stale-orders',
    '*/5 * * * *',
    $$select public._close_stale_orders(15, 30)$$
);
