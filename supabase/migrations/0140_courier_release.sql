create table if not exists public.courier_releases (
    id          uuid primary key default gen_random_uuid(),
    order_id    uuid not null references public.orders(id) on delete cascade,
    courier_id  uuid not null references public.profiles(id) on delete cascade,
    reason      text not null,
    released_at timestamptz not null default now()
);
create index if not exists courier_releases_courier_idx
    on public.courier_releases (courier_id, released_at desc);

alter table public.courier_releases enable row level security;
drop policy if exists courier_releases_read on public.courier_releases;
create policy courier_releases_read on public.courier_releases
    for select to authenticated
    using (courier_id = auth.uid() or public.is_ops());

create or replace function public.courier_release_order(p_order_id uuid, p_reason text)
returns public.orders
language plpgsql
security definer
set search_path to 'public','pg_temp'
as $function$
declare
    v_order  public.orders;
    v_reason text := nullif(btrim(coalesce(p_reason, '')), '');
    v_allowed constant text[] := array[
        'العجلة باظت.',
        'مش قادر أوصل للمحل.',
        'المحل مقفول أو مش موجود.',
        'المنطقة مش آمنة دلوقتي.',
        'حاجة طارئة عندي.'
    ];
    v_back   text;
    v_picked integer;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;
    if v_reason is null or not (v_reason = any (v_allowed)) then
        raise exception 'REASON_NOT_ALLOWED';
    end if;

    select * into v_order from public.orders where id = p_order_id for update;
    if not found then raise exception 'ORDER_NOT_FOUND'; end if;

    if v_order.courier_id is null then return v_order; end if;
    if v_order.courier_id <> auth.uid() then raise exception 'NOT_YOUR_ORDER'; end if;
    if v_order.status in ('delivered','cancelled','failed') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    select count(*) into v_picked
      from public.order_shops
     where order_id = p_order_id and picked_up_at is not null;
    if v_picked > 0 then raise exception 'ALREADY_PICKED_UP'; end if;

    select e.from_state into v_back
      from public.order_events e
     where e.order_id = p_order_id and e.to_state = 'assigned'
     order by e.created_at desc limit 1;
    v_back := coalesce(v_back, 'ready');

    insert into public.courier_releases (order_id, courier_id, reason)
    values (p_order_id, auth.uid(), v_reason);

    insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
    values (p_order_id, auth.uid(), 'courier', 'courier_released', v_order.status, v_back, v_reason);

    update public.orders
       set courier_id = null,
           assigned_at = null,
           status = v_back,
           updated_at = now()
     where id = p_order_id
     returning * into v_order;

    return v_order;
end $function$;

revoke all on function public.courier_release_order(uuid, text) from public;
grant execute on function public.courier_release_order(uuid, text) to authenticated;
