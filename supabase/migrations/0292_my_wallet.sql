-- 0292_my_wallet.sql
-- محفظة واحدة للثلاثة (مندوب · عميل · محل): **قراية بس**.
--
-- المصدر الوحيد `wallet_entries`. مفيش أي كتابة هنا، ومفيش أي دالة جديدة
-- بتحرّك فلوس: الصفوف بتتكتب من الدوال الموجودة (`_wallet_award_promos`،
-- `_wallet_fee_sync`) ولسه مقفولة ورا `wallet_is_open()` لحد ١ مارس.
--
-- ليه دالة واحدة: الشاشة بتقرا شكل واحد مهما كان الدور، والفرق في `wallet`
-- بس. قبل كده كان فيه `courier_wallet_entries` للمندوب ومفيش حاجة للعميل
-- ولا للمحل.
create or replace function public.my_wallet(p_limit integer default 20)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_role    text := public.my_role();
  v_wallet  text;
  v_shop    uuid;
begin
  if v_role = 'courier' then
    v_wallet := 'courier';
  elsif v_role = 'customer' then
    v_wallet := 'customer';
  elsif v_role = 'shop' then
    v_wallet := 'shop';
    select m.shop_id into v_shop
      from public.shop_members m
     where m.profile_id = auth.uid() and m.role = 'owner'
     limit 1;
  else
    return jsonb_build_object('wallet', null, 'active', public.wallet_is_open(), 'balance_cents', 0, 'entries', '[]'::jsonb);
  end if;

  return jsonb_build_object(
    'wallet', v_wallet,
    'active', public.wallet_is_open(),
    'starts_on', (select wallet_starts_on from public.app_settings),
    'balance_cents', coalesce((
      select sum(e.direction * e.amount_cents)
        from public.wallet_entries e
       where e.wallet = v_wallet
         and (v_wallet <> 'courier' or e.courier_id = auth.uid())
         and (v_wallet <> 'customer' or e.customer_id = auth.uid())
         and (v_wallet <> 'shop' or e.shop_id = v_shop)
    ), 0),
    'entries', coalesce((
      select jsonb_agg(row_to_json(t) order by t.created_at desc)
        from (
          select e.id, e.kind, e.amount_cents, e.direction, e.rate_bps,
                 e.order_id, e.note, e.created_at, o.code as order_code
            from public.wallet_entries e
            left join public.orders o on o.id = e.order_id
           where e.wallet = v_wallet
             and (v_wallet <> 'courier' or e.courier_id = auth.uid())
             and (v_wallet <> 'customer' or e.customer_id = auth.uid())
             and (v_wallet <> 'shop' or e.shop_id = v_shop)
           order by e.created_at desc
           limit greatest(1, least(coalesce(p_limit, 20), 100))
        ) t
    ), '[]'::jsonb)
  );
end $function$;

revoke all on function public.my_wallet(integer) from public;
grant execute on function public.my_wallet(integer) to authenticated;
