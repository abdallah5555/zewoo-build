-- 0134: نسختين بالجملة للي بورد المحل بيعمله أوردر أوردر.
--
-- البورد كان بينادي order_bill و shop_customer_contact مرة لكل أوردر ظاهر،
-- ففتحة واحدة = عشرات النداءات. الدالتين دول بياخدوا مصفوفة أوردرات ويرجعوا
-- كل حاجة في رد واحد، بنفس شكل النداء الفردي بالظبط، وبنفس قواعد الأمان:
-- نفس can_see_order، ونفس شرط المندوب المسند، ونفس شرط عضوية المحل.
--
-- اللي مش مسموح له بياخد {"error": "..."} في مكانه بدل ما النداء كله يقع،
-- عشان أوردر واحد غلط ما يضيّعش البورد كله.
--
-- مفيش حاجة بتنادي الدالتين دول لحد دلوقتي، فمفيش أي سلوك اتغير.

begin;

create or replace function public.order_bills(p_order_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_out jsonb := '{}'::jsonb;
    v_key text;
    r     record;
begin
    if p_order_ids is null or array_length(p_order_ids, 1) is null then return v_out; end if;

    for r in
        select o.id, o.code, o.delivery_address_text, o.payment_mode, o.status,
               o.placed_at, o.courier_id, public.can_see_order(o.id) as can_see
          from public.orders o
         where o.id = any(p_order_ids)
    loop
        v_key := r.id::text;

        if not (public.is_ops() or r.can_see) then
            v_out := v_out || jsonb_build_object(v_key, jsonb_build_object('order_id', r.id, 'error', 'NOT_ALLOWED'));
            continue;
        end if;
        if public.my_role() = 'courier' and r.courier_id is distinct from auth.uid() then
            v_out := v_out || jsonb_build_object(v_key, jsonb_build_object('order_id', r.id, 'error', 'COURIER_NOT_ASSIGNED'));
            continue;
        end if;

        begin
            v_out := v_out || jsonb_build_object(v_key, jsonb_build_object(
                'order_id', r.id,
                'code', r.code,
                'address', r.delivery_address_text,
                'payment_mode', r.payment_mode,
                'status', r.status,
                'confirmed_at', r.placed_at,
                'baseline', (select b.snapshot from public.order_bills b where b.order_id = r.id),
                'current', public._order_bill_state(r.id)));
        exception when others then
            v_out := v_out || jsonb_build_object(v_key, jsonb_build_object('order_id', r.id, 'error', 'BILL_FAILED'));
        end;
    end loop;

    return v_out;
end $$;

create or replace function public.shop_customer_contacts(p_order_ids uuid[])
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
    v_out     jsonb := '{}'::jsonb;
    v_key     text;
    v_allowed boolean;
    r         record;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    if p_order_ids is null or array_length(p_order_ids, 1) is null then return v_out; end if;

    for r in
        select o.id, o.customer_id
          from public.orders o
         where o.id = any(p_order_ids)
    loop
        v_key := r.id::text;

        select exists (
            select 1
              from public.order_shops os
              join public.shop_members sm on sm.shop_id = os.shop_id
             where os.order_id = r.id
               and sm.profile_id = auth.uid()
        ) into v_allowed;

        if not v_allowed and not public.is_ops() then
            v_out := v_out || jsonb_build_object(v_key, jsonb_build_object('error', 'NOT_ALLOWED'));
            continue;
        end if;

        v_out := v_out || jsonb_build_object(v_key, (
            select jsonb_build_object('name', p.full_name, 'phone', p.phone)
              from public.profiles p where p.id = r.customer_id));
    end loop;

    return v_out;
end $$;

revoke all on function public.order_bills(uuid[]) from public, anon;
revoke all on function public.shop_customer_contacts(uuid[]) from public, anon;
grant execute on function public.order_bills(uuid[]) to authenticated;
grant execute on function public.shop_customer_contacts(uuid[]) to authenticated;

notify pgrst, 'reload schema';
commit;
