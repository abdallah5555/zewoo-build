-- 0152: محاولات DELIVERY_FEE_LOCKED بتتحسب لوحدها في ملخص الأوبس
--
-- ليه: المحاولة الفاشلة ما بتسيبش سطر في الداتابيز (الترانزاكشن بيتمسح)،
-- فالتطبيق هو اللي بيسجلها في app_errors. لكن لو نزلت وسط أخطاء الشاشة
-- التانية هتغرق. الملخص اليومي بقى فيه سطر باسمها وعددها وعدد الحسابات،
-- وبيتبعت كمان لو مفيش اقتراحات أصلاً.

create or replace function public.send_app_suggestions_digest()
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_count     integer;
    v_body      text;
    v_lock      integer;
    v_lock_who  integer;
    v_lock_line text := '';
begin
    select count(*) into v_count
      from public.app_errors
     where type = 'suggestion' and digested_at is null;

    -- محاولات شيل محل من أوردر خلص: بتتحسب لوحدها باسمها، عشان ما تغرقش وسط
    -- أخطاء الشاشة التانية وأول أسبوع نعرف شائعة ولا نادرة.
    select count(*), count(distinct profile_id)
      into v_lock, v_lock_who
      from public.app_errors
     where type = 'problem'
       and created_at > now() - interval '24 hours'
       and (message ilike '%DELIVERY_FEE_LOCKED%' or coalesce(note, '') ilike '%DELIVERY_FEE_LOCKED%');

    if v_lock > 0 then
        v_lock_line := format(
            E'\n<b>محاولات شيل محل من أوردر خلص (DELIVERY_FEE_LOCKED)</b>\nعدد: %s · حسابات: %s · آخر ٢٤ ساعة',
            v_lock, v_lock_who);
    end if;

    if v_count = 0 and v_lock = 0 then return; end if;

    if v_count > 0 then
        select string_agg(line, E'\n') into v_body from (
            select format('• %s: %s', coalesce(screen, '—'), left(coalesce(note, message), 160)) as line
              from public.app_errors
             where type = 'suggestion' and digested_at is null
             order by created_at desc
             limit 12
        ) x;

        perform public._ops_tg_enqueue(format('<b>اقتراحات النهاردة (%s)</b>%s%s%s',
                                              v_count, E'\n', v_body, v_lock_line));

        update public.app_errors set digested_at = now()
         where type = 'suggestion' and digested_at is null;
    else
        perform public._ops_tg_enqueue(format('<b>ملخص النهاردة</b>%s', v_lock_line));
    end if;
end $function$;
