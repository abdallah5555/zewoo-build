-- 0327 — الـping بقى ٥ طلبات متوازية، مش طلب واحد.
--
-- ليه (main، ١٧ ديسمبر ٥:١٣ م): أرقام تجربة السكون بتقول إن الوقت **مش بيتصرف
-- جوه الاستعلام**. `statement_timeout` = ٨ ثانية، والموجة الباردة أعلى زمن فيها
-- ٣٣٫٤٦ ث — يعني الوقت بيتصرف **قبل** ما الاستعلام يبدأ: الحصول على اتصال من
-- البول + المصادقة + الطابور. وطلب واحد كل ٥ دقايق بيسخّن **اتصال واحد**،
-- والموجة بتفتح ٢٥.
--
-- فالتجربة: ٥ طلبات متوازية كل ٥ دقايق (٥ اتصالات صاحية على الأقل).
-- `net.http_get` غير حاجز (بيطابور ويرجع فورًا)، فالخمسة بيتبعتوا مع بعض.
--
-- التكلفة: ٥ × ٢٨٨ = **١٤٤٠ طلب في اليوم**.
--
-- ما يكتبش صف في أي جدول تطبيق، وما بيسجّلش في `app_errors`، ويفشل بهدوء.

create or replace function public._warm_ping()
returns void
language plpgsql
security definer
set search_path to public, pg_temp
as $$
declare
    v_key text;
    i int;
begin
    select decrypted_secret into v_key
      from vault.decrypted_secrets
     where name = 'rest_ping_anon_key';

    if v_key is null or v_key = '' then
        return;
    end if;

    for i in 1..5 loop
        perform net.http_get(
            url := 'https://jgodjcugfzwrxhunvwof.supabase.co/rest/v1/app_settings?select=id&limit=1',
            headers := jsonb_build_object(
                'apikey', v_key,
                'Authorization', 'Bearer ' || v_key,
                'Accept', 'application/json'),
            timeout_milliseconds := 4000);
    end loop;

    -- وقراية خفيفة على الجدول الساخن نفسه.
    perform 1 from public.orders order by created_at desc limit 1;
exception
    when others then
        return;
end;
$$;

revoke all on function public._warm_ping() from public;
revoke all on function public._warm_ping() from anon;
revoke all on function public._warm_ping() from authenticated;
