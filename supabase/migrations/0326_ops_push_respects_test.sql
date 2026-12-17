-- 0326 — إشعارات الأوبس تحترم `is_test` زي البوابة 0269.
--
-- ١٧ ديسمبر: main سأل عن رقم ٤٨٧٨ إشعار في يوم واحد. الحقيقة: **٤٨٧٨ إشعار
-- كلهم على توكن واحد** — رقمه التاني `+201501600192` (بروفايل `b3a993cd`،
-- role=ops، is_test=false). منهم ٢٦٦٧ «أوردر جديد» و٢١٤٩ «اتلغى»، وكلهم
-- أوردرات `is_test=true` (٢٢١٠ أوردر النهاردة كلهم تجريبي).
--
-- السبب: `_ops_recipients` (0269) بترجّع مصفوفة فاضية لأي أوردر تجريبي، لكن
-- `_notify_ops` **ما كانتش بتناديها** — كانت بتاخد كل بروفايل role='ops' على
-- طول. يعني البوابة كانت موجودة ومتخطّية.
--
-- الإصلاح: `_notify_ops` بقت بتاخد مستقبليها من `_ops_recipients(p_order_id)`.
-- أوردر تجريبي = صفر مستقبلين = صفر إشعار. أوردر حقيقي = زي ما هو بالحرف.
-- مفيش أي تغيير في نص ولا في توقيت ولا في قناة تانية (تليجرام مسار منفصل).

create or replace function public._notify_ops(p_title text, p_body text, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
    v_ids uuid[];
begin
    v_ids := public._ops_recipients(p_order_id);
    if v_ids is null or array_length(v_ids, 1) is null then
        return;
    end if;
    perform public._fcm_send(v_ids, p_title, p_body, jsonb_build_object('order_id', p_order_id));
end;
$$;
