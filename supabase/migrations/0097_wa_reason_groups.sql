-- 0097 التحويلات بتتجمّع بالسبب اللي العميل طلبه، وبالعربي.
-- قبل كده شاشة واتساب كانت بتعرض نص رسالة العميل (أو الـ case id) في كارت واحد ملخبط،
-- فمين شغال على إيه ما كانش باين. دلوقتي كل تحويل له سبب عربي ومجموعة،
-- والمجموعات دي هي نفسها اللي إشعارات تليجرام بتنادي بيها، عشان الكلمتين يبقوا واحد.

create table if not exists public.wa_reason_groups (
  key        text primary key,
  label      text not null,
  sort_order int  not null default 100
);

alter table public.wa_reason_groups enable row level security;
revoke all on public.wa_reason_groups from anon, authenticated;

insert into public.wa_reason_groups (key, label, sort_order) values
  ('problem',           'مشكلة',               10),
  ('password',          'نسي كلمة السر',       20),
  ('refund',            'استرجاع فلوس',        30),
  ('courier_complaint', 'شكوى على مندوب',      40),
  ('join',              'عايز يشتغل مندوب',    50),
  ('order_question',    'سؤال عن أوردر',       60),
  ('other',             'حاجة تانية',          90)
on conflict (key) do update set label = excluded.label, sort_order = excluded.sort_order;

-- المجموعة من الـ case id. الأولوية للقوايم الصريحة، وبعدها للتصنيف، وبعدها "حاجة تانية".
create or replace function public.wa_reason_group(p_case text)
returns text language sql immutable set search_path = public, pg_temp as $$
  select case
    when p_case is null or btrim(p_case) = '' or btrim(p_case) = 'none' then 'other'
    when p_case = any (array[
      'account.cant_login', 'app.login'
    ]) then 'password'
    when p_case = any (array[
      'money.refund_request', 'money.refund_when', 'money.refund_status',
      'money.transfer_wrong', 'pay.double_charge', 'pay.online_failed',
      'pay.shop_direct', 'money.paid_rider_missing'
    ]) then 'refund'
    when p_case = any (array[
      'courier.rude', 'courier.money', 'safety.report_rider', 'safety.rider_appearance',
      'money.no_change_return', 'deliver.courier_left'
    ]) then 'courier_complaint'
    when p_case = any (array[
      'join.courier_requirements', 'join.activation', 'join.other_job'
    ]) then 'join'
    when p_case = any (array[
      'order.stuck', 'order.rush_shop', 'order.courier_call', 'order.big',
      'modify.request', 'cancel.request', 'deliver.change_courier',
      'deliver.contact_person', 'deliver.not_home', 'deliver.leave_with',
      'deliver.downstairs', 'verify.code_missing', 'verify.code_wrong',
      'delivery.wrong_address', 'address.wrong_place', 'courier.navigate'
    ]) then 'order_question'
    when p_case = 'join.shop_docs' then 'other'
    else 'problem'
  end;
$$;

revoke all on function public.wa_reason_group(text) from public;
grant execute on function public.wa_reason_group(text) to authenticated, service_role;

-- سبب التحويل بالعربي: اسم الحالة من reply_cases، ومجموعتها، واسم المجموعة.
-- أي حد عايز يعرض السبب (شاشة الأوبس أو إشعار تليجرام) بينادي الدالة دي،
-- فمافيش حد بيعرض الـ case id على حد.
create or replace function public.wa_handoff_reason(p_case text)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_case   text := nullif(btrim(coalesce(p_case, '')), '');
  v_group  text;
  v_label  text;
  v_glabel text;
begin
  v_group := public.wa_reason_group(v_case);

  if v_case is not null and v_case <> 'none' then
    select c.title into v_label from public.reply_cases c where c.id = v_case limit 1;
  end if;

  select g.label into v_glabel from public.wa_reason_groups g where g.key = v_group;

  return jsonb_build_object(
    'group', v_group,
    'group_label', coalesce(v_glabel, 'حاجة تانية'),
    'label', coalesce(v_label, case when v_case is null or v_case = 'none' then 'حد طلب يكلم حد' else v_glabel end, 'حد طلب يكلم حد'),
    'sort_order', coalesce((select g.sort_order from public.wa_reason_groups g where g.key = v_group), 99)
  );
end $$;

revoke all on function public.wa_handoff_reason(text) from public;
grant execute on function public.wa_handoff_reason(text) to authenticated, service_role;

-- القايمة اللي شاشة الأوبس بتقراها: نفس التحويلات، بس مع السبب والمجموعة بالعربي.
create or replace function public.ops_wa_handoffs(p_only_open boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_out jsonb;
begin
  perform public._ops_guard();
  select coalesce(jsonb_agg(row order by (row ->> 'group_sort')::int, row ->> 'created_at' desc), '[]'::jsonb)
    into v_out
    from (
      select jsonb_build_object(
               'id', h.id, 'wa_phone', h.wa_phone, 'case_id', h.case_id,
               'reason', h.reason, 'status', h.status, 'created_at', h.created_at,
               'reason_group', r ->> 'group',
               'reason_group_label', r ->> 'group_label',
               'reason_label', r ->> 'label',
               'group_sort', coalesce((r ->> 'sort_order')::int, 99),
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
