-- 0055 courier wallet carries the suspension state
create or replace function public.courier_wallet()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_zone public.zones;
begin
    if public.my_role() <> 'courier' then raise exception 'NOT_A_COURIER'; end if;

    select z.* into v_zone
      from public.orders o join public.zones z on z.id = o.zone_id
     where o.courier_id = auth.uid()
     order by o.placed_at desc
     limit 1;
    if not found then
        -- لسه معملش توصيل: بناخد الزون اللي فيها أكتر محلات (المنطقة الشغالة)
        select z.* into v_zone
          from public.zones z
         where z.is_active
         order by (select count(*) from public.shops s where s.zone_id = z.id) desc,
                  z.created_at
         limit 1;
    end if;

    return jsonb_build_object(
        'is_available', (select coalesce(is_available, false) from public.couriers
                          where profile_id = auth.uid()),
        'is_suspended', (select coalesce(is_suspended, false) from public.couriers
                          where profile_id = auth.uid()),
        'suspended_reason', (select suspended_reason from public.couriers
                              where profile_id = auth.uid()),
        'deliveries_total', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'),
        'deliveries_today', (select count(*) from public.orders
                              where courier_id = auth.uid() and status = 'delivered'
                                and delivered_at >= date_trunc('day', now())),
        'earning_open_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                where courier_id = auth.uid()
                                  and kind = 'courier_delivery_earning' and status = 'open'),
        'earning_settled_cents', (select coalesce(sum(amount_cents), 0) from public.cash_ledger
                                   where courier_id = auth.uid()
                                     and kind = 'courier_delivery_earning' and status = 'settled'),
        'cash_in_hand_cents', public.courier_open_cash_cents(auth.uid()),
        'cash_limit_cents', coalesce(v_zone.courier_cash_limit_cents, 0),
        'capacity_stops', public.courier_capacity_stops(auth.uid()),
        'active_stops', public.courier_active_stops(auth.uid()));
end $$;
