begin;
create temp table e5 (n serial, step text, ok boolean, detail text) on commit drop;
create or replace function pg_temp.r5(p_step text, p_ok boolean, p_detail text) returns text language sql security definer as $f$
  insert into e5 (step, ok, detail) values (p_step, coalesce(p_ok,false), coalesce(p_detail,''));
  select '';
$f$;
do $$
declare v_order public.orders; v_os uuid; v_err text; v_pay text; v_led jsonb; v_pay_rows jsonb;
  v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
  v_prod uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
  v_cust uuid := '66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0';
  v_owner uuid := '1ebe09ce-b854-40c9-bfa4-411dea548f10';
  v_lat double precision; v_lng double precision;
begin
  select lat,lng into v_lat,v_lng from public.shops where id=v_shop;

  perform set_config('request.jwt.claims', json_build_object('sub',v_cust,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin
    v_order := public.place_order(array[v_shop], jsonb_build_array(jsonb_build_object('product_id',v_prod,'quantity',1)), 'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'wallet', 'e5-'||replace(gen_random_uuid()::text,'-',''));
    v_err := null;
  exception when others then v_err := sqlerrm; end;
  execute 'reset role';
  perform pg_temp.r5('B1 place_order (wallet)', v_err is null, format('payment_mode=%s total=%s err=%s', coalesce(v_order.payment_mode,'?'), coalesce(v_order.total_cents,0), coalesce(v_err,'none')));
  if v_err is not null then return; end if;
  select id into v_os from public.order_shops where order_id=v_order.id limit 1;
  perform pg_temp.r5('B2 shop payment method', true, format('order_shop.payment_method=%s', (select payment_method from public.order_shops where id=v_os)));

  perform set_config('request.jwt.claims', json_build_object('sub',v_owner,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.order_shop_transition(v_os,'accepted',null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.r5('B3 shop accepts', v_err is null, format('status=%s err=%s',(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',v_cust,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.payment_claim_transfer(v_os,'TRX-123456','حولت من محفظتي'); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.r5('B4 customer says he transferred', v_err is null, coalesce(v_err,'ok'));
  execute 'reset role';
  select payment_status into v_pay from public.order_shops where id=v_os;
  perform pg_temp.r5('B5 payment status after claim', v_pay='transfer_claimed', format('payment_status=%s', v_pay));

  perform set_config('request.jwt.claims', json_build_object('sub',v_owner,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.payment_confirm_transfer(v_os); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.r5('B6 shop confirms the transfer', v_err is null, coalesce(v_err,'ok'));
  execute 'reset role';
  select payment_status into v_pay from public.order_shops where id=v_os;
  perform pg_temp.r5('B7 payment status after confirm', v_pay in ('transfer_confirmed','paid'), format('payment_status=%s', v_pay));

  select coalesce(jsonb_agg(jsonb_build_object('method',method,'status',status,'egp',round(amount_cents/100.0,2))),'[]'::jsonb) into v_pay_rows
    from public.payments where order_id=v_order.id;
  perform pg_temp.r5('B8 payments rows', true, v_pay_rows::text);
  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'egp',round(amount_cents/100.0,2),'status',status)),'[]'::jsonb) into v_led
    from public.cash_ledger where order_id=v_order.id;
  perform pg_temp.r5('B9 cash ledger (should be empty for wallet)', jsonb_array_length(v_led)=0, v_led::text);
end $$;
reset role;
select json_agg(json_build_object('n',n,'step',step,'ok',ok,'detail',detail) order by n)::text as report from e5;
rollback;
