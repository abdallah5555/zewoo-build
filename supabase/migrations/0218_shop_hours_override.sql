-- 0218: المواعيد افتراضي، وإيد صاحب المحل هي اللي بتحكم.
--
-- كلامه: «ومش اجباري بردو علشان لو هوا عايز يتأخر عن معادو ف تبقا ف ايدو ومش
-- عايزين نربطهم». يعني المواعيد بتوقف الطلبات الجديدة لوحدها، بس المحل اللي
-- عايز يكمّل بعد معاده لازم يقدر يعملها من غير ما يعدّل جدول المواعيد نفسه.
--
-- اللي بيتضاف: عمود واحد shops.open_override_on (تاريخ).
--   * null = مفيش استثناء، المواعيد هي اللي بتحكم.
--   * تاريخ النهاردة بتوقيت القاهرة = المحل فتح بإيده النهاردة، فالمواعيد ما
--     بتوقفش الطلبات لحد آخر اليوم.
--   * بكرة بيرجع لوحده من غير أي كورن ومن غير ما حد يفتكر: التاريخ بيعدي.
--
-- ليه تاريخ مش boolean ولا وقت: الـboolean بيفضل مفتوح للأبد لو حد نسي يقفله،
-- والوقت محتاج حساب ومحتاج حد يمسحه. التاريخ بينتهي لوحده عند نص الليل.
--
-- مش بيلمس أي أوردر متقبول: الشرط على الإدخال بس، زي ٠٢١٧.

alter table public.shops
  add column if not exists open_override_on date;

comment on column public.shops.open_override_on is
  'اليوم اللي صاحب المحل قرر فيه يكمّل بعد معاده. تاريخ القاهرة. بينتهي لوحده عند نص الليل، والمواعيد بترجع تحكم.';

create or replace function public._shop_open_now(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    with today as (
        select extract(dow from (now() at time zone 'Africa/Cairo'))::integer as dow,
               (now() at time zone 'Africa/Cairo')::date as day,
               (now() at time zone 'Africa/Cairo')::time as at
    )
    select case
        -- إيد صاحب المحل: فتح النهاردة بنفسه، فالمواعيد ما بتوقفش حد.
        when exists (select 1 from public.shops s, today
                      where s.id = p_shop_id and s.open_override_on = today.day) then true
        -- مفيش مواعيد = مفتوح دايماً (مش إجباري).
        when not exists (select 1 from public.shop_hours h where h.shop_id = p_shop_id) then true
        else coalesce((
            select case
                when h.is_closed then false
                when h.closes_at < h.opens_at then
                    (select at from today) >= h.opens_at or (select at from today) < h.closes_at
                else
                    (select at from today) >= h.opens_at and (select at from today) < h.closes_at
            end
              from public.shop_hours h, today
             where h.shop_id = p_shop_id and h.weekday = today.dow
        ), true)
    end;
$function$;

revoke all on function public._shop_open_now(uuid) from public;
grant execute on function public._shop_open_now(uuid) to anon, authenticated;

-- المفتاح اللي الشاشة بتستخدمه: دوسة واحدة.
--   open_shop_today()   = سيب المحل مفتوح النهاردة (بعد معاده).
--   close_shop_today()  = رجّع المواعيد تتحكم تاني.
create or replace function public.open_shop_today(p_shop_id uuid)
returns date
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_day date;
begin
    if not exists (select 1 from public.shop_members sm
                    where sm.shop_id = p_shop_id and sm.profile_id = auth.uid()) then
        raise exception 'NOT_A_SHOP_MEMBER';
    end if;
    v_day := (now() at time zone 'Africa/Cairo')::date;
    update public.shops set open_override_on = v_day, updated_at = now() where id = p_shop_id;
    return v_day;
end $function$;

create or replace function public.close_shop_today(p_shop_id uuid)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if not exists (select 1 from public.shop_members sm
                    where sm.shop_id = p_shop_id and sm.profile_id = auth.uid()) then
        raise exception 'NOT_A_SHOP_MEMBER';
    end if;
    update public.shops set open_override_on = null, updated_at = now() where id = p_shop_id;
end $function$;

revoke all on function public.open_shop_today(uuid) from public;
revoke all on function public.open_shop_today(uuid) from anon;
grant execute on function public.open_shop_today(uuid) to authenticated;

revoke all on function public.close_shop_today(uuid) from public;
revoke all on function public.close_shop_today(uuid) from anon;
grant execute on function public.close_shop_today(uuid) to authenticated;
