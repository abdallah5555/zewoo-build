-- المحادثة بقت بين العميل والمحل والمندوب على نفس الأوردر، مفتوحة طول ما
-- الأوردر شغال ومقفولة على التلاتة أول ما يخلص (الإقفال موجود من 0028).
-- المندوب بيبعت كلام بس: بيدّي رقم تحويل المحل، والعميل هو اللي بيبعت صورة
-- التحويل عشان المندوب يوريها على الكاونتر.
-- وأرقام التليفون بتظهر بس طول ما الأوردر شغال، وبتختفي أول ما يتسلم أو يتلغي.

begin;

-- ١. المندوب بقى طرف في الخيط
alter table public.order_proof_messages drop constraint if exists order_proof_messages_author_role_check;
alter table public.order_proof_messages
    add constraint order_proof_messages_author_role_check
    check (author_role in ('customer', 'shop', 'courier'));

-- ٢. الإضافة: العميل بيكتب على أي أوردر (مش بس المحافظ)، والمندوب بيلحق بيهم
create or replace function public.order_proof_add(
    p_order_shop_id uuid,
    p_body text,
    p_image_path text)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_body  text := nullif(btrim(coalesce(p_body, '')), '');
    v_path  text := nullif(btrim(coalesce(p_image_path, '')), '');
    v_id    uuid;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_shop from public.order_shops where id = p_order_shop_id;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id;
    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    if v_order.customer_id = auth.uid() then
        if v_path is not null and split_part(v_path, '/', 1) <> v_order.id::text then
            raise exception 'BAD_PROOF_PATH';
        end if;
        if v_body is null and v_path is null then raise exception 'MESSAGE_REQUIRED'; end if;

        insert into public.order_proof_messages (order_id, order_shop_id, author_id, author_role, body, image_path)
        values (v_order.id, p_order_shop_id, auth.uid(), 'customer', v_body, v_path)
        returning id into v_id;
    elsif v_order.courier_id = auth.uid() then
        if v_path is not null then raise exception 'COURIER_SENDS_TEXT_ONLY'; end if;
        if v_body is null then raise exception 'MESSAGE_REQUIRED'; end if;

        insert into public.order_proof_messages (order_id, order_shop_id, author_id, author_role, body)
        values (v_order.id, p_order_shop_id, auth.uid(), 'courier', v_body)
        returning id into v_id;
    elsif public.is_shop_member(v_shop.shop_id) then
        if v_path is not null then raise exception 'SHOP_SENDS_TEXT_ONLY'; end if;
        if v_body is null then raise exception 'MESSAGE_REQUIRED'; end if;

        insert into public.order_proof_messages (order_id, order_shop_id, author_id, author_role, body)
        values (v_order.id, p_order_shop_id, auth.uid(), 'shop', v_body)
        returning id into v_id;
    else
        raise exception 'NOT_ALLOWED';
    end if;

    return v_id;
end $$;

revoke all on function public.order_proof_add(uuid, text, text) from public;
grant execute on function public.order_proof_add(uuid, text, text) to authenticated;

-- ٣. الأرقام بتختفي مع آخر الأوردر
create or replace function public.courier_customer_contact(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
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
    -- بعد ما الأوردر يخلص مفيش داعي الرقم يفضل مكشوف
    if v_order.status in ('cancelled', 'failed', 'delivered') and not public.is_ops() then
        return null;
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
language plpgsql stable security definer set search_path = public, pg_temp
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
    if v_order.status in ('cancelled', 'failed', 'delivered') and not public.is_ops() then
        return null;
    end if;

    return (
        select jsonb_build_object('name', p.full_name, 'phone', p.phone)
          from public.profiles p
         where p.id = v_order.courier_id
    );
end $$;

revoke all on function public.order_courier_contact(uuid) from public;
grant execute on function public.order_courier_contact(uuid) to authenticated;

notify pgrst, 'reload schema';

commit;
