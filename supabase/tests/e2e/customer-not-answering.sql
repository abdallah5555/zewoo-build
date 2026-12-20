begin;
create temp table e3 (n serial, step text, ok boolean, detail text) on commit drop;
create or replace function pg_temp.r3(p_step text, p_ok boolean, p_detail text) returns void language sql security definer as $f$
  insert into e3 (step, ok, detail) values (p_step, coalesce(p_ok,false), coalesce(p_detail,''));
$f$;

do $$
declare
  v_order public.orders; v_os uuid; v_err text; v_code text; v_led jsonb;
  v_shop uuid := '1605974e-a85d-454a-9384-df676ae61c51';
  v_prod uuid := '860f6fe0-25d7-4683-a916-5a8b390d1533';
  v_cust uuid := '66c0b8a3-3b77-4b40-9b27-a5d9d2fe49e0';
  v_owner uuid := '1ebe09ce-b854-40c9-bfa4-411dea548f10';
  v_cour uuid := 'edafbb98-da28-4dd1-be74-fe93b1fe5867';
  v_lat double precision; v_lng double precision;
begin
  select lat,lng into v_lat,v_lng from public.shops where id=v_shop;

  -- ═══ سيناريو ج: العميل مش بيرد ═══
  perform set_config('request.jwt.claims', json_build_object('sub',v_cust,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  v_order := public.place_order(array[v_shop], jsonb_build_array(jsonb_build_object('product_id',v_prod,'quantity',1)), 'شارع ٩، عمارة ١٢', v_lat, v_lng, null, 'cash', 'e3c-'||replace(gen_random_uuid()::text,'-',''));
  execute 'reset role';
  select code into v_code from public.order_codes where order_id=v_order.id;
  select id into v_os from public.order_shops where order_id=v_order.id limit 1;
  perform pg_temp.r3('C1 place_order', v_order.status='placed', format('code=%s total=%s', v_order.code, v_order.total_cents));

  perform set_config('request.jwt.claims', json_build_object('sub',v_owner,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.order_shop_transition(v_os,'accepted',null);
  perform public.order_shop_transition(v_os,'preparing',null);
  perform public.order_shop_transition(v_os,'ready',null);
  execute 'reset role';

  perform set_config('request.jwt.claims', json_build_object('sub',v_cour,'role','authenticated')::text, true);
  execute 'set local role authenticated';
  perform public.courier_claim_basket(v_order.id);
  perform public.order_shop_pickup(v_os);
  begin perform public.payment_collect_cash(v_order.id); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.r3('C2 collected cash before the problem', v_err is null, coalesce(v_err,'ok'));
  begin perform public.courier_cant_reach(v_order.id, 'العميل مش بيرد على التليفون بعد ٣ محاولات'); v_err:=null; exception when others then v_err:=sqlerrm; end;
  perform pg_temp.r3('C3 courier says customer not answering', v_err is null, coalesce(v_err,'ok'));
  execute 'reset role';

  select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'egp',round(amount_cents/100.0,2),'status',status) order by kind),'[]'::jsonb) into v_led
    from public.cash_ledger where order_id=v_order.id;
  perform pg_temp.r3('C4 order state after cant-reach',
     (select status from public.orders where id=v_order.id) not in ('delivered','cancelled'),
     format('status=%s needs_help=%s reason=%s', (select status from public.orders where id=v_order.id),
            (select needs_help from public.orders where id=v_order.id),
            coalesce((select needs_help_reason from public.orders where id=v_order.id),'null')));
  perform pg_temp.r3('C5 money after cant-reach', true, v_led::text);
end $$;

reset role;
select json_agg(json_build_object('n',n,'step',step,'ok',ok,'detail',detail) order by n)::text as report from e3;
rollback;
