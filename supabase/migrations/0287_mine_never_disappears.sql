-- 0287: الأوردر المسند لمندوب ما يختفيش من شاشته.
-- العيب اللي كشفه QA على 504: خد الطرد TJP6، قفل التطبيق وفتحه، فبقى «٠ مشوار»
-- والأوردر لسه `courier_id = 504`. السبب: الفيد بيبني على
-- `courier_order_claimable()` اللي بتشترط `courier_id is null` — يعني أول ما
-- ياخده، الأوردر بيخرج من الفيد. والأوردر كان لسه `confirmed` (الاستلام
-- مابيغيّرش الحالة غير لو كانت `ready`)، فمفيش شاشة تانية بتجيبه.
-- القاعدة الجديدة: الفيد = (متاح للاستلام) **أو** (مسند ليّا ولسه مفتوح).

create or replace function public.courier_basket_feed()
returns jsonb
language plpgsql
security definer
set search_path TO 'public', 'pg_temp'
as $function$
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
           and coalesce((select pr.is_test from public.profiles pr where pr.id = o.customer_id), false)
               = coalesce((select pr.is_test from public.profiles pr where pr.id = auth.uid()), false)
    ), '[]'::jsonb);
end $function$;
