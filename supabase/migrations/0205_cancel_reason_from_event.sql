-- سبب الإلغاء كان بيتكتب في order_events بس، وorders.cancel_reason بيفضل فاضي
-- لأي مسار غير _system_cancel_order (الأوبس مثلًا). ولما لوحة المحل بقت تعرض
-- السبب من العمود، أي أوردر اتلغى من الأوبس بقى يظهر «اتلغى» من غير سبب — نفس
-- الشكوى اللي قفلناها الصبح.
--
-- قاعدة واحدة لكل المسارات بدل إصلاح دالة دالة: أول ما يتكتب حدث إلغاء لأوردر
-- عموده فاضي، بناخد ملاحظة الحدث.
create or replace function public._cancel_reason_from_event()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    if new.to_state = 'cancelled'
       and new.note is not null
       and btrim(new.note) <> '' then
        update public.orders
           set cancel_reason = new.note
         where id = new.order_id
           and cancel_reason is null;
    end if;
    return null;
end $function$;

drop trigger if exists trg_cancel_reason_from_event on public.order_events;
create trigger trg_cancel_reason_from_event
after insert on public.order_events
for each row execute function public._cancel_reason_from_event();
