-- 0098 سببين لكل تحويل: مجموعة عريضة للشاشة، وسبب محدد للكارت ولإشعار تليجرام.
-- السبب المحدد بيتحدد من الـ case id بتاع البوت، وكل سبب محدد تابع لمجموعة واحدة بس.
-- مفيش حد بيحتفظ بقايمة لوحده: الشاشة والإشعارات بيقروا من wa_handoff_reason().

create table if not exists public.wa_reason_labels (
  key        text primary key,
  label      text not null,
  group_key  text not null references public.wa_reason_groups(key),
  sort_order int  not null default 100
);

create table if not exists public.wa_case_reason (
  case_id    text primary key,
  reason_key text not null references public.wa_reason_labels(key)
);

alter table public.wa_reason_labels enable row level security;
alter table public.wa_case_reason  enable row level security;
revoke all on public.wa_reason_labels from anon, authenticated;
revoke all on public.wa_case_reason  from anon, authenticated;

insert into public.wa_reason_groups (key, label, sort_order) values ('shop_join','عايز يسجل محل',55) on conflict (key) do update set label=excluded.label, sort_order=excluded.sort_order;

insert into public.wa_reason_labels (key, label, group_key, sort_order) values
  ('order_not_arrived', 'الأوردر مجاش', 'problem', 10),
  ('item_missing', 'ناقص صنف', 'problem', 20),
  ('item_wrong', 'صنف غلط أو مش زي الصورة', 'problem', 30),
  ('item_damaged', 'الأوردر اتكسر أو بارد', 'problem', 40),
  ('shop_refused', 'المحل رفض أو مش بيرد', 'problem', 50),
  ('courier_help', 'المندوب محتاج مساعدة', 'problem', 60),
  ('safety', 'خطر أو حادثة', 'problem', 70),
  ('account', 'الحساب أو التطبيق', 'problem', 80),
  ('shop_ops', 'المحل بيسأل عن حسابه أو مواعيده', 'problem', 90),
  ('money_other', 'مشكلة في الفلوس', 'problem', 100),
  ('human', 'عايز حد بشري', 'problem', 110),
  ('complaint_other', 'شكوى عامة', 'problem', 120),
  ('login', 'مش قادر أدخل', 'password', 130),
  ('refund_request', 'طلب استرجاع فلوس', 'refund', 140),
  ('refund_transfer', 'تحويل راح غلط', 'refund', 150),
  ('refund_double', 'اتخصم مرتين أو دفع مكرر', 'refund', 160),
  ('courier_rude', 'المندوب اتكلم وحش', 'courier_complaint', 170),
  ('courier_extra_money', 'المندوب خد فلوس زيادة', 'courier_complaint', 180),
  ('courier_left', 'المندوب ساب الأوردر ومشي', 'courier_complaint', 190),
  ('join_courier', 'عايز يشتغل مندوب', 'join', 200),
  ('order_stuck', 'مفيش مندوب خد الأوردر', 'order_question', 210),
  ('order_change', 'تعديل أو إلغاء أوردر', 'order_question', 220),
  ('order_address', 'العنوان أو الوصول', 'order_question', 230),
  ('order_code', 'كود التسليم', 'order_question', 240),
  ('order_ask', 'سؤال عن أوردر', 'order_question', 250),
  ('join_shop', 'ورق تسجيل المحل', 'shop_join', 260)
on conflict (key) do update set label=excluded.label, group_key=excluded.group_key, sort_order=excluded.sort_order;

insert into public.wa_case_reason (case_id, reason_key) values
  ('order.not_arrived','order_not_arrived'),
  ('order.wrong_person','order_not_arrived'),
  ('order.delivered_no_confirm','order_not_arrived'),
  ('order.returned','order_not_arrived'),
  ('item.missing','item_missing'),
  ('item.wrong','item_wrong'),
  ('item.not_as_described','item_wrong'),
  ('items.ingredients','item_wrong'),
  ('item.damaged','item_damaged'),
  ('item.cold','item_damaged'),
  ('shop.refused','shop_refused'),
  ('shop.no_answer','shop_refused'),
  ('shop.reject_order','shop_refused'),
  ('shop.customer_denies','shop_refused'),
  ('shop.order_missing','shop_refused'),
  ('courier.wrong_number','courier_help'),
  ('courier.customer_refuses_pay','courier_help'),
  ('courier.customer_silent','courier_help'),
  ('courier.shop_cash','courier_help'),
  ('courier.shop_late','courier_help'),
  ('courier.payout','courier_help'),
  ('courier.cash_handover','courier_help'),
  ('courier.cash_short','courier_help'),
  ('courier.rating','courier_help'),
  ('courier.helmet_safety','courier_help'),
  ('human.emergency','safety'),
  ('courier.accident','safety'),
  ('safety.food_poisoning','safety'),
  ('safety.foreign_object','safety'),
  ('safety.insurance','safety'),
  ('complaint.threat','safety'),
  ('scam.impersonation','safety'),
  ('abuse.insult','safety'),
  ('account.delete','account'),
  ('account.phone_change','account'),
  ('privacy.delete_data','account'),
  ('privacy.share_my_number','account'),
  ('role.admin_claim','account'),
  ('app.bug','account'),
  ('app.notifications','account'),
  ('app.ads','account'),
  ('media.photo','account'),
  ('media.document','account'),
  ('wrong.number','account'),
  ('shop.commission','shop_ops'),
  ('shop.money','shop_ops'),
  ('shop.hours','shop_ops'),
  ('shop.close_temp','shop_ops'),
  ('shop.add_items','shop_ops'),
  ('shop.menu_photo','shop_ops'),
  ('money.problem','money_other'),
  ('money.receipt','money_other'),
  ('pay.change_method','money_other'),
  ('human.want','human'),
  ('human.call_me','human'),
  ('human.manager','human'),
  ('human.no_one_called','human'),
  ('complaint.general','complaint_other'),
  ('complaint.shop','complaint_other'),
  ('complaint.bot_bad','complaint_other'),
  ('account.cant_login','login'),
  ('app.login','login'),
  ('money.refund_request','refund_request'),
  ('money.refund_when','refund_request'),
  ('money.refund_status','refund_request'),
  ('money.transfer_wrong','refund_transfer'),
  ('customer.payment_proof','refund_transfer'),
  ('money.wallet_done','refund_transfer'),
  ('pay.double_charge','refund_double'),
  ('pay.online_failed','refund_double'),
  ('pay.shop_direct','refund_double'),
  ('money.paid_rider_missing','refund_double'),
  ('money.price_diff','refund_double'),
  ('money.price_changed','refund_double'),
  ('order.late_discount','refund_double'),
  ('courier.rude','courier_rude'),
  ('safety.report_rider','courier_rude'),
  ('safety.rider_appearance','courier_rude'),
  ('courier.money','courier_extra_money'),
  ('money.no_change_return','courier_extra_money'),
  ('payment.no_change','courier_extra_money'),
  ('money.change','courier_extra_money'),
  ('deliver.courier_left','courier_left'),
  ('join.courier_requirements','join_courier'),
  ('join.activation','join_courier'),
  ('join.other_job','join_courier'),
  ('order.stuck','order_stuck'),
  ('late.courier_stuck','order_stuck'),
  ('modify.request','order_change'),
  ('cancel.request','order_change'),
  ('ordering.cancel_dispatched','order_change'),
  ('order.cancelled_alone','order_change'),
  ('deliver.change_courier','order_change'),
  ('address.wrong_place','order_address'),
  ('delivery.wrong_address','order_address'),
  ('courier.navigate','order_address'),
  ('deliver.not_home','order_address'),
  ('deliver.downstairs','order_address'),
  ('deliver.leave_with','order_address'),
  ('deliver.contact_person','order_address'),
  ('verify.code_missing','order_code'),
  ('verify.code_wrong','order_code'),
  ('deliver.wrong_code','order_code'),
  ('courier.code_issue','order_code'),
  ('order.rush_shop','order_ask'),
  ('order.courier_call','order_ask'),
  ('order.big','order_ask'),
  ('order.prescription','order_ask'),
  ('order.buy_for_me','order_ask'),
  ('order.wrong_shop','order_ask'),
  ('order.wrong_shop_order','order_ask'),
  ('order.recommend_shop','order_ask'),
  ('join.shop_docs','join_shop')
on conflict (case_id) do update set reason_key=excluded.reason_key;

-- مجموعة السبب: من جدول الأسباب المحددة. أي case مش معروف بيروح "حاجة تانية".
create or replace function public.wa_reason_group(p_case text)
returns text language sql stable set search_path = public, pg_temp as $$
  select coalesce(
    (select l.group_key from public.wa_case_reason r
       join public.wa_reason_labels l on l.key = r.reason_key
      where r.case_id = btrim(coalesce(p_case, ''))),
    'other');
$$;

revoke all on function public.wa_reason_group(text) from public;
grant execute on function public.wa_reason_group(text) to authenticated, service_role;

-- السبب المحدد + مجموعته + ترتيب الاتنين. ده اللي الشاشة والإشعارات بيقروا منه.
create or replace function public.wa_handoff_reason(p_case text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_case   text := nullif(btrim(coalesce(p_case, '')), '');
  v_key    text;
  v_label  text;
  v_group  text;
  v_glabel text;
  v_gsort  int;
  v_rsort  int;
begin
  if v_case is not null and v_case <> 'none' then
    select l.key, l.label, l.group_key, l.sort_order
      into v_key, v_label, v_group, v_rsort
      from public.wa_case_reason r
      join public.wa_reason_labels l on l.key = r.reason_key
     where r.case_id = v_case;
  end if;

  v_group := coalesce(v_group, 'other');

  select g.label, g.sort_order into v_glabel, v_gsort
    from public.wa_reason_groups g where g.key = v_group;

  return jsonb_build_object(
    'group', v_group,
    'group_label', coalesce(v_glabel, 'حاجة تانية'),
    'group_sort', coalesce(v_gsort, 99),
    'reason_key', coalesce(v_key, 'unknown'),
    'label', coalesce(v_label, 'حد طلب يكلم حد'),
    'reason_sort', coalesce(v_rsort, 999)
  );
end $$;

revoke all on function public.wa_handoff_reason(text) from public;
grant execute on function public.wa_handoff_reason(text) to authenticated, service_role;

create or replace function public.ops_wa_handoffs(p_only_open boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_out jsonb;
begin
  perform public._ops_guard();
  select coalesce(jsonb_agg(row order by (row ->> 'group_sort')::int, (row ->> 'reason_sort')::int, row ->> 'created_at' desc), '[]'::jsonb)
    into v_out
    from (
      select jsonb_build_object(
               'id', h.id, 'wa_phone', h.wa_phone, 'case_id', h.case_id,
               'reason', h.reason, 'status', h.status, 'created_at', h.created_at,
               'reason_group', r ->> 'group',
               'reason_group_label', r ->> 'group_label',
               'reason_key', r ->> 'reason_key',
               'reason_label', r ->> 'label',
               'group_sort', (r ->> 'group_sort')::int,
               'reason_sort', (r ->> 'reason_sort')::int,
               'last_customer_message', (
                 select left(m.body, 200) from public.whatsapp_messages m
                  where m.wa_phone = h.wa_phone and m.direction = 'in'
                  order by m.id desc limit 1)
             ) as row
        from public.wa_handoffs h
        cross join lateral public.wa_handoff_reason(h.case_id) r
       where (not p_only_open or h.status = 'open')
       order by h.created_at desc
       limit 100
    ) t;
  return v_out;
end $$;

revoke all on function public.ops_wa_handoffs(boolean) from anon;
grant execute on function public.ops_wa_handoffs(boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
