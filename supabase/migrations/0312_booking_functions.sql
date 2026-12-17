-- 0312 · الحجز المسبق بتحويل — الدوال
--
-- الشكل اللي اتوافق عليه (١٧ ديسمبر):
--   • العميل بيحجز سلوت، والأوردر بياخد `scheduled_for`، وما يظهرش للمندوب
--     غير قبل ميعاده بنص ساعة (الفلتر ده في `courier_basket_feed` من 0307).
--   • التحويل بين العميل والمطبخ مباشرة. المنصة مش وسيط ومش ضامن.
--   • المطبخ مالوش «رفض»: عنده «أكدت الاستلام» أو «لسه ما وصلنيش».
--   • «لسه ما وصلنيش» + انتهاء الساعة → الأوردر يتلغي، ويدخل طابور تسوية،
--     والعداد يزيد، وعند ٣ الحساب يروح مراجعة أوبس.
--   • **مفيش صف في `cash_ledger`** من أي خطوة هنا، ومفيش استرداد من المنصة.

-- ── ١. العميل يحجز سلوت ────────────────────────────────────────────────────
create or replace function public.customer_book_slot(p_order_id uuid, p_slot_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_order public.orders;
    v_slot  public.shop_slots;
    v_when  timestamptz;
    v_taken integer;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status not in ('placed', 'confirmed') then raise exception 'ORDER_TOO_LATE_TO_BOOK'; end if;

    select * into v_slot from public.shop_slots where id = p_slot_id for update;
    if not found then raise exception 'SLOT_NOT_FOUND'; end if;
    if not v_slot.is_open then raise exception 'SLOT_CLOSED'; end if;

    -- الميعاد بتوقيت القاهرة: اليوم + الساعة من السلوت.
    v_when := ((v_slot.day + v_slot.from_time) at time zone 'Africa/Cairo');
    if v_when <= now() then raise exception 'SLOT_IN_THE_PAST'; end if;

    v_taken := public.slot_taken(p_slot_id);
    if v_taken >= v_slot.capacity then raise exception 'SLOT_FULL taken=% capacity=%', v_taken, v_slot.capacity; end if;

    update public.orders
       set schedule_slot_id = p_slot_id,
           scheduled_for = v_when,
           updated_at = now()
     where id = p_order_id;

    return jsonb_build_object('order_id', p_order_id, 'scheduled_for', v_when, 'taken', v_taken + 1, 'capacity', v_slot.capacity);
end $function$;

revoke all on function public.customer_book_slot(uuid, uuid) from public;
grant execute on function public.customer_book_slot(uuid, uuid) to authenticated;

-- ── ٢. العميل يقول إنه حوّل ────────────────────────────────────────────────
create or replace function public.transfer_claim(p_order_id uuid, p_reference text)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_order public.orders;
    v_shop  uuid;
    v_row   public.order_transfers;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.schedule_slot_id is null then raise exception 'NOT_A_BOOKING'; end if;
    if v_order.transfer_state = 'confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;

    select os.shop_id into v_shop from public.order_shops os
     where os.order_id = p_order_id order by os.position limit 1;
    if v_shop is null then raise exception 'NO_SHOP_ON_ORDER'; end if;

    insert into public.order_transfers (order_id, shop_id, reference)
    values (p_order_id, v_shop, nullif(btrim(coalesce(p_reference, '')), ''))
    on conflict (order_id) do update
       set claimed_at = now(),
           reference  = coalesce(excluded.reference, public.order_transfers.reference),
           state      = 'claimed',
           expires_at = now() + interval '1 hour'
    returning * into v_row;

    update public.orders set transfer_state = 'claimed', updated_at = now() where id = p_order_id;

    return jsonb_build_object('order_id', p_order_id, 'state', 'claimed', 'expires_at', v_row.expires_at);
end $function$;

revoke all on function public.transfer_claim(uuid, text) from public;
grant execute on function public.transfer_claim(uuid, text) to authenticated;

-- ── ٣. المطبخ يأكد الاستلام ────────────────────────────────────────────────
create or replace function public.transfer_confirm(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_shop uuid;
begin
    select os.shop_id into v_shop from public.order_shops os
     where os.order_id = p_order_id order by os.position limit 1;
    if v_shop is null then raise exception 'NO_SHOP_ON_ORDER'; end if;
    if not public.is_shop_member(v_shop) and public.my_role() <> 'ops' then
        raise exception 'NOT_ALLOWED';
    end if;

    update public.order_transfers
       set state = 'confirmed', confirmed_at = now(), confirmed_by = auth.uid()
     where order_id = p_order_id and state = 'claimed';
    if not found then raise exception 'NOTHING_TO_CONFIRM'; end if;

    update public.orders set transfer_state = 'confirmed', updated_at = now() where id = p_order_id;
    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), public.my_role(), 'transfer_confirmed', null);

    return jsonb_build_object('order_id', p_order_id, 'state', 'confirmed');
end $function$;

revoke all on function public.transfer_confirm(uuid) from public;
grant execute on function public.transfer_confirm(uuid) to authenticated;

-- ── ٤. المطبخ يقول «لسه ما وصلنيش» ────────────────────────────────────────
-- مش رفض: بيسجّل إنه ما استلمش، والساعة بتكمل. الانتهاء بيلغي الأوردر.
create or replace function public.transfer_not_received(p_order_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_shop uuid;
begin
    select os.shop_id into v_shop from public.order_shops os
     where os.order_id = p_order_id order by os.position limit 1;
    if v_shop is null then raise exception 'NO_SHOP_ON_ORDER'; end if;
    if not public.is_shop_member(v_shop) then raise exception 'NOT_ALLOWED'; end if;

    update public.order_transfers set state = 'claimed' where order_id = p_order_id and state = 'claimed';
    if not found then raise exception 'NOTHING_TO_MARK'; end if;

    insert into public.order_events (order_id, actor_id, actor_role, event, note)
    values (p_order_id, auth.uid(), 'shop', 'transfer_not_received', 'المطبخ لسه ما استلمش التحويل');

    return jsonb_build_object('order_id', p_order_id, 'state', 'claimed', 'noted', true);
end $function$;

revoke all on function public.transfer_not_received(uuid) from public;
grant execute on function public.transfer_not_received(uuid) to authenticated;

-- ── ٥. الـcron: انتهاء الساعة ─────────────────────────────────────────────
-- الأوردر بيتلغي (نفس مسار الإلغاء النظامي)، وبيتفتح صف تسوية، والعداد بيزيد،
-- وعند ٣ الحساب يروح مراجعة أوبس. **مفيش فلوس بتتحرك.**
create or replace function public._transfer_expire()
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_row     record;
    v_shop    uuid;
    v_orders  integer := 0;
    v_flags   integer := 0;
    v_count   integer;
begin
    for v_row in
        select t.id, t.order_id, t.shop_id
          from public.order_transfers t
          join public.orders o on o.id = t.order_id
         where t.state = 'claimed'
           and t.expires_at < now()
           and o.status not in ('delivered', 'cancelled', 'failed')
         order by t.expires_at
         limit 50
    loop
        begin
            update public.order_transfers set state = 'expired' where id = v_row.id;

            insert into public.transfer_disputes (order_id, shop_id, state, note)
            values (v_row.order_id, v_row.shop_id, 'open', 'العميل قال حوّل، والمطبخ ما أكّدش خلال ساعة.');

            update public.shops
               set transfer_unconfirmed_count = transfer_unconfirmed_count + 1
             where id = v_row.shop_id
             returning transfer_unconfirmed_count into v_count;

            if v_count >= 3 then
                update public.shops set review_status = 'needs_review' where id = v_row.shop_id;
                v_flags := v_flags + 1;
            end if;

            perform set_config('delivery.system_transition', 'on', true);
            perform public.order_transition(v_row.order_id, 'cancelled', 'تحويل ما اتأكدش خلال ساعة', null, null);
            perform set_config('delivery.system_transition', 'off', true);

            update public.orders set transfer_state = 'expired' where id = v_row.order_id;
            v_orders := v_orders + 1;
        exception when others then
            -- صف واحد ما يوقّفش الباقي
            raise notice 'transfer_expire skipped %: %', v_row.order_id, sqlerrm;
        end;
    end loop;

    return jsonb_build_object('expired', v_orders, 'flagged', v_flags);
end $function$;

revoke all on function public._transfer_expire() from public;
grant execute on function public._transfer_expire() to service_role;

-- كل ٥ دقايق
select cron.unschedule('transfer-expire')
 where exists (select 1 from cron.job where jobname = 'transfer-expire');
select cron.schedule('transfer-expire', '*/5 * * * *', $$select public._transfer_expire()$$);
