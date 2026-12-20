begin;
create temp table e2e (n serial, step text, ok boolean, detail text) on commit drop;
create or replace function pg_temp.rec(p_step text, p_ok boolean, p_detail text) returns void language sql security definer as $f$
  insert into e2e (step, ok, detail) values (p_step, coalesce(p_ok,false), coalesce(p_detail,''));
$f$;

do $$
declare
  v_order public.orders; v_os uuid; v_err text; v_led jsonb;
  v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
  v_prod uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
  v_cust uuid := '66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0';
  v_owner uuid := '1ebe09ce-b854-40c9-bfa4-411dea548f10';
  v_cour uuid := 'edafbb98-da28-4dd1-be74-fe93b1fe5867';
  v_lat double precision; v_lng double precision; v_code text;
begin
  select lat,lng into v_lat,v_lng from public.shops where id=v_shop;
  perform set_config('request.jwt.claims', json_build_object('sub',v_cust,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  v_order := public.place_order(array[v_shop], jsonb_build_array(jsonb_build_object('product_id',v_prod,'quantity',1)), 'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash', 'e2e-'||replace(gen_random_uuid()::text,'-',''));
  execute 'reset role';
  select code into v_code from public.order_codes where order_id=v_order.id;
  perform pg_temp.rec('1 place_order', v_order.status='placed', format('code=%s basket=%s fee=%s total=%s', v_order.code, v_order.basket_total_cents, v_order.delivery_fee_cents, v_order.total_cents));
  select id into v_os from public.order_shops where order_id=v_order.id limit 1;

  perform set_config('request.jwt.claims', json_build_object('sub',v_owner,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.order_shop_transition(v_os,'accepted',null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('2a shop row accepted', v_err is null, coalesce(v_err,'ok'));
  begin perform public.order_transition(v_order.id,'confirmed',null,null,null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('2b order confirmed', (select status from public.orders where id=v_order.id)='confirmed', format('status=%s err=%s',(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  begin perform public.order_shop_transition(v_os,'preparing',null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  begin perform public.order_shop_transition(v_os,'ready',null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('2c shop ready', (select status from public.order_shops where id=v_os)='ready', format('shoprow=%s order=%s err=%s',(select status from public.order_shops where id=v_os),(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',v_cour,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  begin perform public.courier_claim_basket(v_order.id); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('3 courier claims', (select courier_id from public.orders where id=v_order.id)=v_cour, format('status=%s err=%s',(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  begin perform public.order_transition(v_order.id,'picking_up',null,null,null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4a picking_up', (select status from public.orders where id=v_order.id)='picking_up', format('status=%s err=%s',(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  begin perform public.order_shop_pickup(v_os); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4b shop pickup recorded', (select picked_up_at from public.order_shops where id=v_os) is not null, format('picked_at=%s err=%s',(select picked_up_at from public.order_shops where id=v_os),coalesce(v_err,'none')));
  begin perform public.order_transition(v_order.id,'delivering',null,null,null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4c delivering', (select status from public.orders where id=v_order.id)='delivering', format('status=%s err=%s',(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  begin perform public.courier_collect_delivery_fee(v_order.id); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4d delivery fee collected', v_err is null, coalesce(v_err,'ok'));
  begin perform public.payment_collect_cash(v_order.id); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4e customer cash collected', v_err is null, coalesce(v_err,'ok'));
  begin perform public.payment_collect_cash(v_order.id); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4f collect cash again (should be refused, no dup)', v_err is not null, coalesce(v_err,'NO ERROR — possible duplicate'));
  begin perform public.courier_collect_delivery_fee(v_order.id); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('4g collect fee again (should be refused, no dup)', v_err is not null, coalesce(v_err,'NO ERROR — possible duplicate'));
  begin perform public.order_transition(v_order.id,'delivered',null,v_code,null); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.rec('5 delivered with code', (select status from public.orders where id=v_order.id)='delivered', format('code=%s status=%s err=%s',coalesce(v_code,'null'),(select status from public.orders where id=v_order.id),coalesce(v_err,'none')));
  execute 'reset role';

  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'egp',round(amount_cents/100.0,2),'status',status) order by kind),'[]'::jsonb) into v_led
    from public.cash_ledger where order_id=v_order.id;
  perform pg_temp.rec('6 cash ledger rows', jsonb_array_length(v_led)>0, v_led::text);
  perform pg_temp.rec('6b no duplicate rows per kind', (select count(*)=count(distinct kind) from public.cash_ledger where order_id=v_order.id),
     format('rows=%s distinct_kinds=%s',(select count(*) from public.cash_ledger where order_id=v_order.id),(select count(distinct kind) from public.cash_ledger where order_id=v_order.id)));
  perform pg_temp.rec('7 order totals', true, format('basket=%s fee=%s total=%s courier=%s',(select basket_total_cents from public.orders where id=v_order.id),(select delivery_fee_cents from public.orders where id=v_order.id),(select total_cents from public.orders where id=v_order.id),(select courier_id from public.orders where id=v_order.id)));
end $$;

reset role;
select json_agg(json_build_object('n',n,'step',step,'ok',ok,'detail',detail) order by n)::text as report from e2e;
rollback;
