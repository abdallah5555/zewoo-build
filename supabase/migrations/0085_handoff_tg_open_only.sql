-- 0085 إشعار «حد طلب يكلم حد» بيتضرب على التحويل المفتوح بس.
-- التحويل اللي بيتسجل مقفول من الأول (تصحيح يدوي أو استيراد) مش بيبعت إشعار.
create or replace function public._wa_handoffs_telegram()
returns trigger language plpgsql security definer set search_path = public, pg_temp as $$
begin
    if new.status <> 'open' then return null; end if;
    perform public._wa_handoff_telegram(new.id);
    return null;
end $$;
revoke all on function public._wa_handoffs_telegram() from anon, authenticated;
