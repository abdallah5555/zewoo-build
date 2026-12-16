-- 0241: التلات دوال اللي بتنادي على Expo بتروح لـ_fcm_send.
--
-- هجرة 0236 وقفت توكنات Expo وخلّت التوكنات الحقيقية FCM. التلات دوال دي
-- فضلت بتفلتر `t.token like 'Expo%'` وبتبعت على exp.host، يعني بتدوّر على
-- توكنات مش موجودة وبتخرج من غير ما تبعت حاجة — بصمت، من غير أي خطأ:
--   * _notify_ops          → تنبيهات الأوبس
--   * _push_to_profile     → تنبيهات المندوب (تأخير الاستلام والطريق)
--   * _push_customer_order → تنبيهات العميل (تأخير الأوردر)
--
-- اللي بيتغيّر: **مسار الإرسال بس**. نفس العنوان، نفس النص، ونفس البيانات
-- المرفوعة (order_id، وkind في تنبيه العميل). مفيش أي تغيير في الشكل.
-- _fcm_send هي نفس اللي `_notify` بتستخدمها، وهي اللي بتوصل فعلًا.

create or replace function public._push_to_profile(
    p_profile_id uuid, p_title text, p_body text, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if p_profile_id is null then return; end if;
    perform public._fcm_send(
        array[p_profile_id],
        p_title,
        p_body,
        jsonb_build_object('order_id', p_order_id));
end $function$;

create or replace function public._notify_ops(
    p_title text, p_body text, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    perform public._fcm_send(
        (select array_agg(p.id) from public.profiles p where p.role = 'ops'),
        p_title,
        p_body,
        jsonb_build_object('order_id', p_order_id));
end $function$;

create or replace function public._push_customer_order(
    p_order_id uuid, p_title text, p_body text, p_kind text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_customer uuid;
begin
    select customer_id into v_customer from public.orders where id = p_order_id;
    if v_customer is null then return; end if;
    perform public._fcm_send(
        array[v_customer],
        p_title,
        p_body,
        jsonb_build_object('order_id', p_order_id, 'kind', p_kind));
end $function$;
