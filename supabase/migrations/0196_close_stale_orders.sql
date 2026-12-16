-- 0196: الساعة اللي بتقفل الأوردر المنسي — للمحل اللي مردش، وللمندوب اللي مجاش.
--
-- كان في جدولة كل ٥ دقايق بتنادي _ops_tg_stale_orders(10)، والاسم بيوحي إنها
-- بتلغي، لكنها بتعمل حاجة واحدة: تبعت تنبيه تيليجرام للأوبس «أوردر لسه مستني
-- مندوب». مفيش إلغاء في أي مكان. فداشبورد ops في الصبح كان فيه ٧ أوردرات
-- مستنية المحلات، واحد منهم واقف ٢٥١ دقيقة، وأربعة «جاهز ومفيش مندوب» —
-- وكلهم بيفضلوا مكانهم للأبد.
--
-- الدالة دي بتقفل الحالتين من نفس المكان:
--   • placed  — المحل ما ردش خلال ١٥ دقيقة.
--   • ready   — المحل جهّز ومحدش خد الأوردر خلال ٣٠ دقيقة.
-- الإلغاء نفسه بيمشي على _system_cancel_order الموجودة (بتقفل order_shops
-- وبتكتب حدث)، فالـtriggers اللي بتعرف العميل والمحل وترجّع الكميات بتشتغل
-- زي ما هي. مفيش فلوس بتتحرك هنا: مفيش دفع اتعمل في الحالتين.
--
-- الأرقام دي قابلة للتغيير من غير نشر: خدها من الجدولة.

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
