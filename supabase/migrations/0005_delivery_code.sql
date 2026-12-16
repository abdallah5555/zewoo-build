-- ============================================================
-- ٠٠٠٥ — كود التسليم يخرج من صف الأوردر
-- ============================================================
-- المشكلة: كود التسليم كان عمود في orders، وأي مندوب مسنَد له الأوردر
-- يقدر يقرا الصف كله، يعني يقدر يقرا الكود من غير ما يقابل العميل.
-- الحل: الكود بقى في جدول لوحده، والعميل (وصاحب الأوردر) وصاحب التشغيل بس
-- اللي يقدروا يقرّوه. المندوب بيتحقق من الكود جوه الدالة، مش من الصف.

create table if not exists public.order_codes (
    order_id   uuid primary key references public.orders(id) on delete cascade,
    code       text not null check (code ~ '^[0-9]{4}$'),
    created_at timestamptz not null default now()
);

alter table public.order_codes enable row level security;

-- نسخة من الأكواد اللي موجودة قبل ما العمود يتشال
insert into public.order_codes (order_id, code)
select id, delivery_code from public.orders
on conflict (order_id) do nothing;

-- كل أوردر جديد بياخد كود من هنا
create or replace function public._order_code_after_insert()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    insert into public.order_codes (order_id, code)
    values (new.id, lpad((floor(random() * 10000))::int::text, 4, '0'))
    on conflict (order_id) do nothing;
    return new;
end $$;

drop trigger if exists orders_code_after_insert on public.orders;
create trigger orders_code_after_insert
after insert on public.orders
for each row execute function public._order_code_after_insert();

-- الكود يتقرا من العميل صاحب الأوردر أو من الـops بس.
-- مفيش سياسة كتابة: التطبيق ما بيكتبش الكود أبدًا.
drop policy if exists order_codes_read on public.order_codes;
create policy order_codes_read on public.order_codes for select to authenticated
    using (public.is_ops()
           or exists (select 1 from public.orders o
                       where o.id = order_codes.order_id
                         and o.customer_id = auth.uid()));

grant select on public.order_codes to authenticated;
revoke all on public.order_codes from anon;

-- ============================================================
-- order_transition: التحقق من الكود بقى من order_codes
-- ============================================================
create or replace function public.order_transition(
    p_order_id uuid,
    p_target text,
    p_note text default null,
    p_code text default null,
    p_courier_id uuid default null)
returns public.orders
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order    public.orders;
    v_actor    uuid := auth.uid();
    v_role     text := public.my_role();
    v_ops      boolean := (public.my_role() = 'ops');
    v_customer boolean;
    v_courier  boolean;
    v_blocking integer;
    v_notready integer;
    v_unclosed integer;
    v_picked   integer;
    v_code     text;
begin
    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.status = p_target then raise exception 'ORDER_ALREADY_%', p_target; end if;
    if v_order.status in ('delivered', 'cancelled', 'failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    v_customer := (v_order.customer_id = v_actor);
    v_courier  := (v_order.courier_id is not null and v_order.courier_id = v_actor);

    if p_target = 'confirmed' then
        if v_order.status <> 'placed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id and status = 'pending';
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_ACCEPTED'; end if;

    elsif p_target = 'ready' then
        if v_order.status <> 'confirmed' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or public.is_order_shop_member(p_order_id)) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_notready from public.order_shops
         where order_id = p_order_id and status not in ('dropped', 'rejected', 'ready');
        if v_notready > 0 then raise exception 'SHOPS_NOT_ALL_READY'; end if;

    elsif p_target = 'assigned' then
        if v_order.status <> 'ready' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            if p_courier_id is null then raise exception 'COURIER_REQUIRED'; end if;
        else
            if v_role <> 'courier' then raise exception 'NOT_ALLOWED'; end if;
            if not exists (select 1 from public.order_offers
                           where order_id = p_order_id
                             and courier_id = v_actor and response = 'accepted') then
                raise exception 'NO_ACCEPTED_OFFER';
            end if;
            p_courier_id := v_actor;
        end if;
        update public.orders
           set courier_id = p_courier_id, assigned_at = now(), updated_at = now()
         where id = p_order_id;
        update public.couriers
           set first_order_at = coalesce(first_order_at, now())
         where profile_id = p_courier_id;

    elsif p_target = 'picking_up' then
        if v_order.status <> 'assigned' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked = 0 then raise exception 'NOTHING_PICKED_UP_YET'; end if;

    elsif p_target = 'delivering' then
        if v_order.status not in ('picking_up', 'assigned') then raise exception 'BAD_FROM_%', v_order.status; end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_blocking from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and picked_up_at is null;
        if v_blocking > 0 then raise exception 'SHOPS_NOT_ALL_PICKED_UP'; end if;

    elsif p_target = 'delivered' then
        if v_order.status <> 'delivering' then raise exception 'BAD_FROM_%', v_order.status; end if;
        if v_ops then
            null;
        elsif v_courier then
            select code into v_code from public.order_codes where order_id = p_order_id;
            if p_code is null or v_code is null or p_code <> v_code then
                raise exception 'WRONG_DELIVERY_CODE';
            end if;
        else
            raise exception 'NOT_ALLOWED';
        end if;
        select count(*) into v_unclosed from public.order_shops
         where order_id = p_order_id
           and status not in ('dropped', 'rejected')
           and payment_status not in ('cash_collected', 'transfer_confirmed');
        if v_unclosed > 0 then raise exception 'PAYMENT_NOT_CLOSED'; end if;

    elsif p_target = 'failed' then
        if v_order.status not in ('assigned', 'picking_up', 'delivering') then
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_courier) then raise exception 'NOT_ALLOWED'; end if;
        if p_note is null or length(btrim(p_note)) = 0 then raise exception 'NOTE_REQUIRED'; end if;

    elsif p_target = 'cancelled' then
        if v_order.status not in ('placed', 'confirmed', 'ready', 'assigned') then
            raise exception 'BAD_FROM_%', v_order.status;
        end if;
        if not (v_ops or v_customer) then raise exception 'NOT_ALLOWED'; end if;
        select count(*) into v_picked from public.order_shops
         where order_id = p_order_id and picked_up_at is not null;
        if v_picked > 0 then raise exception 'ALREADY_PICKED_UP_CANNOT_CANCEL'; end if;

    else
        raise exception 'UNKNOWN_TARGET_%', p_target;
    end if;

    update public.orders
       set status = p_target,
           updated_at = now(),
           ready_at = case when p_target = 'ready' then now() else ready_at end,
           delivered_at = case when p_target = 'delivered' then now() else delivered_at end,
           closed_at = case when p_target in ('delivered', 'cancelled', 'failed') then now() else closed_at end
     where id = p_order_id;

    update public.order_shops set closed_at = now()
     where order_id = p_order_id and closed_at is null
       and p_target in ('delivered', 'cancelled', 'failed');

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, v_actor, v_role, 'order_' || p_target, v_order.status, p_target, p_note);

    select * into v_order from public.orders where id = p_order_id;
    return v_order;
end $$;

-- العمود نفسه بيتشال، فمفيش صف أوردر فيه الكود خلاص
alter table public.orders drop column if exists delivery_code;

notify pgrst, 'reload schema';
