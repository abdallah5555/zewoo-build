-- الخيط بقى محادثة مفتوحة على الأوردر طول ما هو شغال: مفيش حد لرد واحد،
-- والعميل يقدر يبعت كلام وصور براحته. لما الأوردر يخلص (اتسلّم أو اتلغى)
-- المحادثة تختفي عن العميل والمحل، وتفضل مقروءة للأوبس بس.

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
        if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;

        insert into public.order_proof_messages (order_id, order_shop_id, author_id, author_role, body, image_path)
        values (v_order.id, p_order_shop_id, auth.uid(), 'customer', v_body, v_path)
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

-- الخيط: مفتوح للعميل والمحل والمندوب طول ما الأوردر شغال، ومقفول عليهم بعد كده.
-- الأوبس بتفضل تقراه في أي وقت، عشان لو حصل خلاف على تحويل يبقى فيه دليل.
create or replace function public.order_proof_thread(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
    v_ops   boolean := public.is_ops();
    v_part  boolean;
    v_live  boolean;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    v_live := v_order.status not in ('cancelled', 'failed', 'delivered');
    v_part := coalesce(v_order.customer_id = auth.uid()
                       or v_order.courier_id = auth.uid()
                       or exists (select 1 from public.order_shops os
                                   where os.order_id = v_order.id and public.is_shop_member(os.shop_id)),
                       false);

    if not v_ops then
        if v_part is not true then raise exception 'NOT_ALLOWED'; end if;
        if v_live is not true then return '[]'::jsonb; end if;
    end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', m.id,
                   'order_shop_id', m.order_shop_id,
                   'author_role', m.author_role,
                   'body', m.body,
                   'image_path', m.image_path,
                   'created_at', m.created_at) order by m.created_at)
          from public.order_proof_messages m
         where m.order_id = v_order.id), '[]'::jsonb);
end $$;

revoke all on function public.order_proof_thread(uuid) from public;
grant execute on function public.order_proof_thread(uuid) to authenticated;

-- نفس القاعدة على الصور نفسها: العميل والمحل والمندوب بيشوفوها وهم على أوردر شغال،
-- والأوبس بعد ما يقفل. رفع الصورة نفسه بيحصل والأوردر شغال.
create or replace function public.can_read_proof(p_name text)
returns boolean
language sql stable security definer set search_path = public, pg_temp
as $$
    select exists (
               select 1 from public.orders o
                where o.id::text = split_part(p_name, '/', 1)
                  and o.customer_id = auth.uid()
                  and o.status not in ('cancelled', 'failed', 'delivered'))
        or exists (
               select 1
                 from public.order_proof_messages m
                 join public.orders o on o.id = m.order_id
                where m.image_path = p_name
                  and (public.is_ops()
                       or (o.status not in ('cancelled', 'failed', 'delivered')
                           and coalesce(o.customer_id = auth.uid()
                                        or o.courier_id = auth.uid()
                                        or exists (select 1 from public.order_shops os
                                                    where os.order_id = o.id and public.is_shop_member(os.shop_id)),
                                        false))))
$$;

-- الإثبات مش شرط: المحل مش بيسلّم البضاعة قبل ما الفلوس تبقى معاه، فتأكيده هو
-- البوابة. العميل يقدر يدوس "أنا حوّلت" من غير صورة ومن غير رقم، والاتنين
-- فضلوا اختياريين. التأكيد لسه عند المحل ومش بيتحرك لوحده.
create or replace function public.payment_claim_transfer(
    p_order_shop_id uuid,
    p_reference text,
    p_note text default null)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_shop  public.order_shops;
    v_order public.orders;
    v_ref   text := btrim(coalesce(p_reference, ''));
begin
    select * into v_shop from public.order_shops where id = p_order_shop_id for update;
    if not found then raise exception 'ORDER_SHOP_NOT_FOUND'; end if;
    select * into v_order from public.orders where id = v_shop.order_id for update;

    if v_order.customer_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
    if length(v_ref) > 40 then raise exception 'BAD_REFERENCE'; end if;
    if v_ref <> '' and v_ref !~ '^[0-9A-Za-z /._-]+$' then raise exception 'BAD_REFERENCE'; end if;
    if v_ref <> '' and length(v_ref) < 4 then raise exception 'REFERENCE_REQUIRED'; end if;
    if v_shop.payment_status = 'transfer_confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;
    if v_shop.payment_status not in ('unpaid', 'transfer_claimed') then
        raise exception 'PAYMENT_ALREADY_%', v_shop.payment_status;
    end if;

    update public.order_shops set payment_status = 'transfer_claimed'
     where id = p_order_shop_id;

    insert into public.payments (order_id, order_shop_id, method, status, amount_cents,
                                 claimed_at, transfer_reference, transfer_note)
    values (v_order.id, p_order_shop_id, 'wallet', 'transfer_claimed', v_shop.subtotal_cents,
            now(), nullif(v_ref, ''), nullif(btrim(coalesce(p_note, '')), ''))
    on conflict (order_shop_id) do update
        set status = 'transfer_claimed',
            claimed_at = now(),
            transfer_reference = excluded.transfer_reference,
            transfer_note = excluded.transfer_note;

    insert into public.order_events (order_id, order_shop_id, actor_id, actor_role, event, from_state, to_state)
    values (v_order.id, p_order_shop_id, auth.uid(), public.my_role(), 'transfer_claimed',
            v_shop.payment_status, 'transfer_claimed');
end $$;

revoke all on function public.payment_claim_transfer(uuid, text, text) from public;
grant execute on function public.payment_claim_transfer(uuid, text, text) to authenticated;
