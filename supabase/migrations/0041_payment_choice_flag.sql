-- العميل بيقول بيدفع إزاي: محفظة ولا فيزا. ده علم للعرض بس: بيتسجّل ويتشاف
-- للمندوب، ومفيش أي حركة فلوس وراه. التحويل نفسه لسه بيتظبط معاه.

begin;

alter table public.orders add column if not exists customer_payment_choice text;
alter table public.orders drop constraint if exists orders_customer_payment_choice_check;
alter table public.orders
    add constraint orders_customer_payment_choice_check
    check (customer_payment_choice is null or customer_payment_choice in ('wallet', 'card'));

create or replace function public.set_customer_payment_choice(p_order_id uuid, p_choice text)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_choice text := nullif(btrim(coalesce(p_choice, '')), '');
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;
    if v_choice is not null and v_choice not in ('wallet', 'card') then
        raise exception 'BAD_PAYMENT_CHOICE';
    end if;

    update public.orders set customer_payment_choice = v_choice where id = p_order_id;
end $$;

revoke all on function public.set_customer_payment_choice(uuid, text) from public;
grant execute on function public.set_customer_payment_choice(uuid, text) to authenticated;

-- العميل والمندوب اللي ماسك الأوردر والأوبس بس هما اللي بيقروا العلم ده.
create or replace function public.order_payment_choice(p_order_id uuid)
returns text
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if v_order.customer_id <> auth.uid()
       and v_order.courier_id is distinct from auth.uid()
       and not public.is_ops() then
        raise exception 'NOT_ALLOWED';
    end if;

    return v_order.customer_payment_choice;
end $$;

revoke all on function public.order_payment_choice(uuid) from public;
grant execute on function public.order_payment_choice(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
