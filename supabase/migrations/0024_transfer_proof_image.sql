-- Transfer proof becomes a picture the customer uploads, with a short thread:
-- the customer sends the screenshot and a note, the shop confirms or asks one thing
-- back. The reference number stops being required, because the picture is the proof.

create table if not exists public.order_proof_messages (
    id            uuid primary key default gen_random_uuid(),
    order_id      uuid not null references public.orders(id) on delete cascade,
    order_shop_id uuid not null references public.order_shops(id) on delete cascade,
    author_id     uuid not null references public.profiles(id),
    author_role   text not null check (author_role in ('customer','shop')),
    body          text,
    image_path    text,
    created_at    timestamptz not null default now(),
    check (image_path is null or author_role = 'customer'),
    check (image_path is not null or length(btrim(coalesce(body, ''))) > 0)
);
create index if not exists order_proof_messages_idx
    on public.order_proof_messages (order_shop_id, created_at);

alter table public.order_proof_messages enable row level security;

drop policy if exists order_proof_messages_read on public.order_proof_messages;
create policy order_proof_messages_read on public.order_proof_messages for select to authenticated
    using (exists (select 1 from public.orders o where o.id = order_id
                     and (o.customer_id = auth.uid() or o.courier_id = auth.uid() or public.is_ops()
                          or exists (select 1 from public.order_shops os
                                      where os.order_id = o.id and public.is_shop_member(os.shop_id)))));

-- الصور خاصة: اللي على الأوردر بس يقدر يفتحها، والمسار نفسه مش سهل يتخمّن
insert into storage.buckets (id, name, public)
values ('order-proofs', 'order-proofs', false)
on conflict (id) do nothing;

drop policy if exists order_proofs_read on storage.objects;
create policy order_proofs_read on storage.objects for select to authenticated
    using (bucket_id = 'order-proofs'
           and exists (select 1 from public.order_proof_messages m
                         join public.orders o on o.id = m.order_id
                        where m.image_path = storage.objects.name
                          and (o.customer_id = auth.uid() or o.courier_id = auth.uid() or public.is_ops()
                               or exists (select 1 from public.order_shops os
                                           where os.order_id = o.id and public.is_shop_member(os.shop_id)))));

drop policy if exists order_proofs_insert on storage.objects;
create policy order_proofs_insert on storage.objects for insert to authenticated
    with check (bucket_id = 'order-proofs'
                and exists (select 1 from public.orders o
                             where o.id::text = split_part(storage.objects.name, '/', 1)
                               and o.customer_id = auth.uid()));

-- ١. العميل يبعت صورة التحويل ومعاها ملاحظة، والمحل يرد مرة واحدة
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
        if v_path is null then raise exception 'PROOF_IMAGE_REQUIRED'; end if;
        if split_part(v_path, '/', 1) <> v_order.id::text then raise exception 'BAD_PROOF_PATH'; end if;
        if v_shop.payment_method <> 'wallet' then raise exception 'NOT_A_TRANSFER_SHOP'; end if;
        if v_shop.payment_status = 'transfer_confirmed' then raise exception 'ALREADY_CONFIRMED'; end if;

        insert into public.order_proof_messages (order_id, order_shop_id, author_id, author_role, body, image_path)
        values (v_order.id, p_order_shop_id, auth.uid(), 'customer', v_body, v_path)
        returning id into v_id;
    elsif public.is_shop_member(v_shop.shop_id) then
        if v_path is not null then raise exception 'SHOP_SENDS_TEXT_ONLY'; end if;
        if v_body is null then raise exception 'MESSAGE_REQUIRED'; end if;
        if exists (select 1 from public.order_proof_messages
                    where order_shop_id = p_order_shop_id and author_role = 'shop') then
            raise exception 'SHOP_ALREADY_REPLIED';
        end if;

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

-- ٢. خيط الإثبات لأي حد على الأوردر
create or replace function public.order_proof_thread(p_order_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_order public.orders;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;
    select * into v_order from public.orders where id = p_order_id;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;
    if not (v_order.customer_id = auth.uid() or v_order.courier_id = auth.uid() or public.is_ops()
            or exists (select 1 from public.order_shops os
                        where os.order_id = v_order.id and public.is_shop_member(os.shop_id))) then
        raise exception 'NOT_ALLOWED';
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

-- ٣. رقم العملية بقى اختياري: صورة أو رقم، واحد منهم على الأقل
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
    if v_ref = '' and not exists (select 1 from public.order_proof_messages
                                   where order_shop_id = p_order_shop_id
                                     and author_role = 'customer' and image_path is not null) then
        raise exception 'PROOF_OR_REFERENCE_REQUIRED';
    end if;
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

grant execute on function public.payment_claim_transfer(uuid, text, text) to authenticated;
