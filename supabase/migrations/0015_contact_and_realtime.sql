-- ============================================================
-- ٠٠١٥ — الوصول لبعض بالتفون، والتحديث الحيّ للشاشات
-- ============================================================
-- ١. المندوب يشوف اسم العميل ورقمه وهو على البسكوت، علشان يكلمه عند الباب.
-- ٢. العميل يشوف اسم المندوب ورقمه لما الطلب يتسند، علشان يعرف مين جاي.
-- ٣. الشاشات اللي لازم تتحدث لوحدها (طلبات المحل، حالة الطلب عند العميل)
--    بتقرأ من الـrealtime، والجدولين بيتضافوا للنشر مرة واحدة.
-- الأرقام مش بتتفتح لحد غير صاحبها: كل دالة بتتأكد إن اللي بيسأل هو
-- المندوب المسنود على الطلب، أو العميل صاحب الطلب، أو التشغيل.

create or replace function public.courier_customer_contact(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if v_order.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.courier_id is distinct from auth.uid() and not public.is_ops() then
        raise exception 'NOT_ASSIGNED_COURIER';
    end if;

    return (
        select jsonb_build_object('name', p.full_name, 'phone', p.phone)
          from public.profiles p
         where p.id = v_order.customer_id
    );
end $$;

revoke all on function public.courier_customer_contact(uuid) from public;
grant execute on function public.courier_customer_contact(uuid) to authenticated;

create or replace function public.order_courier_contact(p_order_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_order from public.orders where id = p_order_id;
    if v_order.id is null then raise exception 'ORDER_NOT_FOUND'; end if;
    if v_order.customer_id <> auth.uid() and not public.is_ops() then
        raise exception 'NOT_ALLOWED';
    end if;
    if v_order.courier_id is null then return null; end if;

    return (
        select jsonb_build_object('name', p.full_name, 'phone', p.phone)
          from public.profiles p
         where p.id = v_order.courier_id
    );
end $$;

revoke all on function public.order_courier_contact(uuid) from public;
grant execute on function public.order_courier_contact(uuid) to authenticated;

-- ---------- ٣. التحديث الحيّ ----------
do $$
begin
    begin
        alter publication supabase_realtime add table public.orders;
    exception
        when duplicate_object then null;
    end;
    begin
        alter publication supabase_realtime add table public.order_shops;
    exception
        when duplicate_object then null;
    end;
end $$;
