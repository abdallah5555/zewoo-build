-- 0185: أول أوردر لعميل رقمه مش متأكد — البوابة في الداتا، مش في الزرار.
--
-- الشاشة (basket.tsx) كانت بتمنع الزرار لو الرقم مش متأكد، ومفيش أي حاجة في
-- مسار الأوردر بتقرا number_confirmed. اللي بيكتب أوردر على الـAPI على طول
-- بيعدّي البوابة، واللي بيحمي المحلات من أوردر لعنوان وهمي كان حالة زرار.
--
-- المكان الصح هو الصف نفسه، مش الدوال: place_order وplace_parcel و
-- place_buy_for_me كلهم بيعملوا insert على public.orders، وأي مسار تاني
-- (PostgREST مباشرة، أو دالة جديدة بكرة) بيعمل نفس الحاجة. تريجر before insert
-- على orders بيغطيهم كلهم مرة واحدة.
--
-- مسار واتساب مش بيتأثر: _wa_ensure_account بتعمل الحساب بـnumber_confirmed
-- = true وnumber_proven_by = 'whatsapp'، لأن الرقم هو اللي بيبعت الرسالة أصلاً.
--
-- الخطأ اسمه CUSTOMER_NUMBER_NOT_CONFIRMED، والجملة اللي الشاشة تقولها في الـhint.

create or replace function public._orders_number_gate()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.customer_id is null then
        return new;
    end if;

    -- اللي جاي من غير مستخدم (service_role، هجرة، كرون) أو من الأوبس: بيعدّي.
    -- الأوبس هي اللي بتأكد الرقم أصلاً، فمش منطقي إنها تتقفل.
    if auth.uid() is null or public.is_ops() then
        return new;
    end if;

    if not exists (
        select 1 from public.profiles p
         where p.id = new.customer_id
           and p.number_confirmed
    ) then
        raise exception using
            message = 'CUSTOMER_NUMBER_NOT_CONFIRMED',
            detail  = 'أول أوردر بيستنى لحد ما الرقم يتأكد. الإدارة هي اللي بتأكد الرقم من عندها، ومش بيحصل في نفس اللحظة.',
            hint    = 'قبل أول أوردر لازم نتأكد من رقمك. الإدارة بتأكد الرقم ومش بيحصل في نفس اللحظة — لو محتاج حد، كلّمنا من زر «كلّمنا» في التطبيق.';
    end if;

    return new;
end $function$;

drop trigger if exists orders_number_gate on public.orders;
create trigger orders_number_gate
    before insert on public.orders
    for each row execute function public._orders_number_gate();

-- فحص إن التريجر موجود بعد الهجرة.
do $$
begin
    if not exists (
        select 1 from pg_trigger
         where tgrelid = 'public.orders'::regclass
           and tgname = 'orders_number_gate'
           and not tgisinternal
    ) then
        raise exception '0185: orders_number_gate مش موجود';
    end if;
end $$;
