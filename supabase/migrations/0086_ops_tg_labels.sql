-- 0086 كل إشعار بيقول هو عن إيه من أول سطر، مش عنوان عام.
--
-- كل حالة تحويل في البنك ليها لافتة عربية قصيرة، واللافتة هي أول سطر في رسالة تليجرام
-- (تليجرام ماعندهوش عنوان منفصل، فأول سطر هو العنوان). اللافتات متجمعة في ٢٣ لافتة
-- بتغطي الـ١١٣ حالة اللي فيها تحويل. أي حالة جديدة ملهاش لافتة بتظهر باسمها اللي في البنك
-- (مثلاً «مش قادر أدخل») مش بعنوان عام.

create table if not exists public.ops_tg_labels (
    case_id text primary key,
    label   text not null
);

alter table public.ops_tg_labels enable row level security;
revoke all on public.ops_tg_labels from anon, authenticated;

truncate public.ops_tg_labels;
insert into public.ops_tg_labels (case_id, label) values
('human.emergency', 'خطر أو حالة مستعجلة'),
('courier.accident', 'خطر أو حالة مستعجلة'),
('safety.food_poisoning', 'خطر أو حالة مستعجلة'),
('safety.foreign_object', 'خطر أو حالة مستعجلة'),
('human.want', 'طالب الإدارة لمشكلة'),
('human.call_me', 'طالب الإدارة لمشكلة'),
('human.no_one_called', 'طالب الإدارة لمشكلة'),
('human.manager', 'طالب الإدارة لمشكلة'),
('complaint.bot_bad', 'شكوى من البوت'),
('account.cant_login', 'نسي كلمة السر'),
('app.login', 'نسي كلمة السر'),
('money.refund_request', 'عايز يسترجع فلوس'),
('money.refund_when', 'عايز يسترجع فلوس'),
('money.paid_rider_missing', 'عايز يسترجع فلوس'),
('money.price_changed', 'عايز يسترجع فلوس'),
('money.price_diff', 'عايز يسترجع فلوس'),
('money.no_change_return', 'عايز يسترجع فلوس'),
('money.transfer_wrong', 'عايز يسترجع فلوس'),
('money.refund_status', 'عايز يسترجع فلوس'),
('money.problem', 'مشكلة في الدفع'),
('money.receipt', 'مشكلة في الدفع'),
('money.change', 'مشكلة في الدفع'),
('money.wallet_done', 'مشكلة في الدفع'),
('customer.payment_proof', 'مشكلة في الدفع'),
('pay.change_method', 'مشكلة في الدفع'),
('pay.double_charge', 'مشكلة في الدفع'),
('pay.online_failed', 'مشكلة في الدفع'),
('pay.shop_direct', 'مشكلة في الدفع'),
('payment.no_change', 'مشكلة في الدفع'),
('courier.rude', 'شكوى من مندوب'),
('courier.money', 'شكوى من مندوب'),
('courier.rating', 'شكوى من مندوب'),
('safety.report_rider', 'شكوى من مندوب'),
('safety.rider_appearance', 'شكوى من مندوب'),
('join.courier_requirements', 'عايز ينضم مندوب'),
('join.activation', 'عايز ينضم مندوب'),
('join.other_job', 'شغل أو شراكة'),
('app.ads', 'شغل أو شراكة'),
('order.recommend_shop', 'شغل أو شراكة'),
('join.shop_docs', 'تسجيل محل أو ورق'),
('shop.add_items', 'تسجيل محل أو ورق'),
('shop.close_temp', 'تسجيل محل أو ورق'),
('shop.commission', 'تسجيل محل أو ورق'),
('shop.hours', 'تسجيل محل أو ورق'),
('shop.menu_photo', 'تسجيل محل أو ورق'),
('shop.money', 'تسجيل محل أو ورق'),
('shop.reject_order', 'تسجيل محل أو ورق'),
('shop.order_missing', 'تسجيل محل أو ورق'),
('order.big', 'استفسار عن أوردر'),
('order.buy_for_me', 'استفسار عن أوردر'),
('order.courier_call', 'استفسار عن أوردر'),
('order.prescription', 'استفسار عن أوردر'),
('order.rush_shop', 'استفسار عن أوردر'),
('items.ingredients', 'استفسار عن أوردر'),
('deliver.leave_with', 'استفسار عن أوردر'),
('safety.insurance', 'استفسار عن أوردر'),
('item.cold', 'مشكلة في أوردر'),
('item.damaged', 'مشكلة في أوردر'),
('item.missing', 'مشكلة في أوردر'),
('item.wrong', 'مشكلة في أوردر'),
('item.not_as_described', 'مشكلة في أوردر'),
('order.not_arrived', 'مشكلة في أوردر'),
('order.stuck', 'مشكلة في أوردر'),
('order.cancelled_alone', 'مشكلة في أوردر'),
('order.wrong_person', 'مشكلة في أوردر'),
('order.late_discount', 'مشكلة في أوردر'),
('order.wrong_shop_order', 'مشكلة في أوردر'),
('order.returned', 'مشكلة في أوردر'),
('late.courier_stuck', 'مشكلة في أوردر'),
('deliver.courier_left', 'مشكلة في أوردر'),
('deliver.downstairs', 'مشكلة في أوردر'),
('deliver.not_home', 'مشكلة في أوردر'),
('shop.customer_denies', 'مشكلة في أوردر'),
('cancel.request', 'عايز يلغي أو يعدل'),
('modify.request', 'عايز يلغي أو يعدل'),
('ordering.cancel_dispatched', 'عايز يلغي أو يعدل'),
('order.wrong_shop', 'عايز يلغي أو يعدل'),
('deliver.change_courier', 'عايز يلغي أو يعدل'),
('address.wrong_place', 'مشكلة في العنوان'),
('delivery.wrong_address', 'مشكلة في العنوان'),
('deliver.contact_person', 'مشكلة في العنوان'),
('courier.navigate', 'مشكلة في العنوان'),
('verify.code_missing', 'كود التسليم'),
('verify.code_wrong', 'كود التسليم'),
('deliver.wrong_code', 'كود التسليم'),
('order.delivered_no_confirm', 'كود التسليم'),
('courier.cash_handover', 'المندوب محتاج مساعدة'),
('courier.cash_short', 'المندوب محتاج مساعدة'),
('courier.code_issue', 'المندوب محتاج مساعدة'),
('courier.customer_refuses_pay', 'المندوب محتاج مساعدة'),
('courier.customer_silent', 'المندوب محتاج مساعدة'),
('courier.helmet_safety', 'المندوب محتاج مساعدة'),
('courier.payout', 'المندوب محتاج مساعدة'),
('courier.shop_cash', 'المندوب محتاج مساعدة'),
('courier.shop_late', 'المندوب محتاج مساعدة'),
('courier.wrong_number', 'رقم غلط أو حد بيدعي'),
('app.bug', 'مشكلة في التطبيق'),
('app.notifications', 'مشكلة في التطبيق'),
('media.photo', 'مشكلة في التطبيق'),
('media.document', 'مشكلة في التطبيق'),
('account.delete', 'حساب وبيانات'),
('account.phone_change', 'حساب وبيانات'),
('privacy.delete_data', 'حساب وبيانات'),
('privacy.share_my_number', 'حساب وبيانات'),
('complaint.shop', 'شكوى على محل'),
('shop.refused', 'شكوى على محل'),
('shop.no_answer', 'شكوى على محل'),
('wrong.number', 'رقم غلط أو حد بيدعي'),
('scam.impersonation', 'رقم غلط أو حد بيدعي'),
('role.admin_claim', 'رقم غلط أو حد بيدعي'),
('abuse.insult', 'سب أو كلام وحش'),
('complaint.threat', 'تهديد بالشكوى أو القضاء'),
('complaint.general', 'شكوى عامة');

-- اللافتة، أو اسم الحالة من البنك لو لسه مفيش لافتة، وعمرها ما ترجع عنوان عام.
create or replace function public._ops_tg_label(p_case text)
returns text language sql stable security definer set search_path = public, pg_temp as $$
    select coalesce(
        (select l.label from public.ops_tg_labels l where l.case_id = p_case),
        (select nullif(btrim(c.title), '') from public.reply_cases c where c.id = p_case),
        'رسالة من عميل محتاجة رد'
    );
$$;
revoke all on function public._ops_tg_label(text) from anon, authenticated;

-- التحويل فتح: اللافتة أول سطر، وبعدها الرقم والكلام واللينك.
create or replace function public._wa_handoff_telegram(p_handoff_id bigint)
returns void language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_row    public.wa_handoffs;
    v_digits text;
    v_body   text;
begin
    select * into v_row from public.wa_handoffs where id = p_handoff_id;
    if v_row.id is null then return; end if;

    v_digits := regexp_replace(coalesce(v_row.wa_phone, ''), '[^0-9]', '', 'g');
    v_body := public._ops_tg_label(v_row.case_id) || ' · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || coalesce(v_row.wa_phone, 'رقم مش معروف');
    if coalesce(btrim(v_row.reason), '') <> '' then
        v_body := v_body || E'\n' || 'الطلب: ' || left(btrim(v_row.reason), 300);
    end if;
    if v_digits <> '' then
        v_body := v_body || E'\n' || 'https://wa.me/' || v_digits;
    end if;

    perform public._ops_tg_enqueue(v_body);
end $$;
revoke all on function public._wa_handoff_telegram(bigint) from anon, authenticated;

-- كل رسالة جديدة: نفس لافتة التحويل المفتوح، والرقم، وكلام العميل، واللينك.
create or replace function public._wa_messages_tg()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
declare
    v_case   text;
    v_text   text;
    v_digits text;
    v_body   text;
begin
    if new.direction <> 'in' or new.author <> 'customer' then return null; end if;

    select case_id into v_case from public.wa_handoffs
     where wa_phone = new.wa_phone and status = 'open'
     order by id desc limit 1;
    if not found then return null; end if;

    v_text := coalesce(nullif(btrim(coalesce(new.body, '')), ''),
        case new.kind
            when 'location' then '📍 موقع'
            when 'image'    then '📷 صورة'
            when 'audio'    then '🎤 رسالة صوتية'
            when 'document' then '📎 ملف'
            else '[رسالة]'
        end);
    v_digits := regexp_replace(coalesce(new.wa_phone, ''), '[^0-9]', '', 'g');

    v_body := public._ops_tg_label(v_case) || ' · '
              || to_char(now() at time zone 'Africa/Cairo', 'HH24:MI')
              || E'\n' || 'الرقم: ' || coalesce(new.wa_phone, '')
              || E'\n' || left(v_text, 900);
    if v_digits <> '' then
        v_body := v_body || E'\n' || 'https://wa.me/' || v_digits;
    end if;

    perform public._ops_tg_enqueue(v_body);
    return null;
end $$;
revoke all on function public._wa_messages_tg() from anon, authenticated;
