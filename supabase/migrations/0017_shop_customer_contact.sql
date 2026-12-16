-- ============================================================
-- ٠٠١٧ — المحل يكلم العميل
-- ============================================================
-- لو صنف خلص أو الطلب ناقص، المحل لازم يقدر يكلم العميل. الرقم بيتفتح
-- بس للمحل اللي ليه سطر في الأوردر ده، أو للتشغيل.

create or replace function public.shop_customer_contact(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_allowed boolean;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select exists (
        select 1
          from public.order_shops os
          join public.shop_members sm on sm.shop_id = os.shop_id
         where os.order_id = p_order_id
           and sm.profile_id = auth.uid()
    ) into v_allowed;

    if not v_allowed and not public.is_ops() then
        raise exception 'NOT_ALLOWED';
    end if;

    return (
        select jsonb_build_object('name', p.full_name, 'phone', p.phone)
          from public.orders o
          join public.profiles p on p.id = o.customer_id
         where o.id = p_order_id
    );
end $$;

revoke all on function public.shop_customer_contact(uuid) from public;
grant execute on function public.shop_customer_contact(uuid) to authenticated;
