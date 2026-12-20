-- 0384: dispatch_sweep بتكتب needs_help_reason وهي بتعلّم الأوردر.
--
-- العطل: dispatch_sweep كانت بتحدّد needs_help = true من غير سبب، و
-- _orders_help_needs_reason بترفض التحديث بـHELP_REASON_REQUIRED لو auth.uid()
-- مش null (يعني لما المكتب نفسه يفتح اللوحة). النتيجة: أول أوردر ready بيستنى
-- أكتر من 4 دقايق كان بيوقّع ops_board() كلها، فاللوحة ما بتفتحش خالص.
-- (المسار الآلي — auth.uid() = null — كان بيكتب السبب بنفسه، عشان كده العطل
-- ما ظهرش في الاختبارات اللي بتشتغل من غير مستخدم.)
--
-- الإصلاح: نفس السبب اللي المسار الآلي بيكتبه، مكتوب هنا صريح. مفيش تغيير في
-- أي منطق تاني: نفس الشرط، نفس الـevent، نفس العداد.
CREATE OR REPLACE FUNCTION public.dispatch_sweep(p_minutes integer DEFAULT 4)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_row   record;
    v_count integer := 0;
    v_reason text;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_minutes is null or p_minutes < 0 or p_minutes > 60 then
        raise exception 'BAD_MINUTES';
    end if;

    v_reason := format('مفيش مندوب خد الأوردر في %s دقايق — محتاج متابعة', p_minutes);

    for v_row in
        select id from public.orders
         where status = 'ready'
           and courier_id is null
           and needs_help = false
           and ready_at is not null
           and ready_at < now() - make_interval(mins => p_minutes)
         for update
    loop
        update public.orders
           set needs_help = true,
               needs_help_at = now(),
               needs_help_reason = v_reason,
               updated_at = now()
         where id = v_row.id;
        insert into public.order_events (order_id, actor_id, actor_role, event, note)
        values (v_row.id, auth.uid(), 'system', 'needs_help',
                format('no courier took it in %s minutes', p_minutes));
        v_count := v_count + 1;
    end loop;

    return v_count;
end $function$;
