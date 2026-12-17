-- 0276 — تنبيهات أوردرات التجربة ما توصلش لتليجرام المستخدم خالص.
--
-- القرار (١٦ ديسمبر): كل تنبيهات المكتب بتروح على شات المستخدم الشخصي،
-- وأوردرات الاختبار (is_test) كانت بتوصل عليه — يعني يشوف تنبيهات عن أوردرات
-- وهمية ويفتكر التطبيق بايظ، والشات اللي بيتكلم فيه معانا بيغرق.
--
-- الحل في مكان واحد: _ops_tg_enqueue هي البوابة الوحيدة لكل رسالة تليجرام،
-- فبنفلتر فيها. كل رسالة بتخص أوردر بتبدأ بـ«أوردر #CODE»، والكود فريد،
-- فبنقرا الكود ونسأل: العميل أو المحل is_test؟ لو أي واحد منهم تجربة،
-- الرسالة ما بتتبعتش — لكن صف التنبيه بيتسجل عادي (ops_tg_order_alerts)
-- وبيبان على لوحة الأوبس، زي ما القرار قال.
create or replace function public._ops_tg_enqueue(p_body text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $$
declare
    v_chats bigint[];
    v_code  text;
begin
    if coalesce(btrim(p_body), '') = '' then return; end if;

    v_code := (regexp_match(p_body, '#([A-Za-z0-9]{3,10})'))[1];
    if v_code is not null then
        if exists (
            select 1
              from public.orders o
              join public.profiles p on p.id = o.customer_id
             where upper(o.code) = upper(v_code)
               and (p.is_test or exists (
                     select 1 from public.order_shops os
                       join public.shops s on s.id = os.shop_id
                      where os.order_id = o.id and s.is_test)))
        then
            return;
        end if;
    end if;

    select array_agg(chat_id) into v_chats from public.ops_telegram_chats;
    if v_chats is null or array_length(v_chats, 1) is null then return; end if;

    insert into public.ops_tg_outbox (chat_id, body)
    select unnest(v_chats), p_body;

    perform public._ops_tg_kick();
end $$;
