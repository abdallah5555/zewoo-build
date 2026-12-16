-- 0142: الرابط بين المندوب والأوردر ما يتمسحش وقت الإلغاء
--
-- ليه: الـtrigger بتاع الإلغاء كان بيصفّر courier_id، فالرابط بين المندوب
-- والأوردر كان بيتمسح في اللحظة اللي فيها المعلومة بقت مهمة. النتيجة إن
-- courier_recent_closed مستحيل تلاقي حاجة، والأهم إن مفيش سطر في النظام
-- يقدر يشهد إن المندوب ده كان ماسك الأوردر ده لو حصل خلاف.
--
-- الحل: عمود last_courier_id بيتكتب قبل التصفير، وحدث الإلغاء بيبقى فيه
-- المندوب (actor_id) بدل ما يكون null.

alter table public.orders
  add column if not exists last_courier_id uuid references public.profiles(id) on delete set null;

create or replace function public._notify_courier_cancelled()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'net', 'pg_temp'
as $function$
begin
    if new.status = 'cancelled' and old.courier_id is not null then
        perform public._push_to_profile(
            old.courier_id,
            format('أوردر #%s اتلغى', new.code),
            'مش مطلوب منك، شيله من قائمتك',
            new.id);
        -- المندوب بيتسجل في العمود الجديد قبل ما courier_id يتصفّر، عشان
        -- الأوردر يفضل معروف لمين كان.
        update public.orders
           set last_courier_id = old.courier_id,
               courier_id = null,
               assigned_at = null,
               updated_at = now()
         where id = new.id;
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
        values (new.id, old.courier_id, 'courier', 'courier_released', new.status, new.status,
                'auto: order cancelled while a courier held it');
    end if;
    return null;
exception
    when others then return null;
end $function$;

-- نفس التوقيع ونفس شكل الإرجاع بالحرف. الفرق إنها بتقرا last_courier_id كمان،
-- وبتغطي الأوردرات الفاشلة اللي لسه courier_id فيها.
create or replace function public.courier_recent_closed()
returns jsonb language sql stable security definer set search_path to 'public','pg_temp' as $function$
    select to_jsonb(t) from (
        select o.id, o.code, o.status, o.cancel_reason, o.updated_at
          from public.orders o
         where coalesce(o.last_courier_id, o.courier_id) = auth.uid()
           and o.status in ('cancelled','failed')
           and o.updated_at > now() - interval '6 hours'
         order by o.updated_at desc
         limit 1
    ) t;
$function$;
revoke all on function public.courier_recent_closed() from public;
grant execute on function public.courier_recent_closed() to authenticated;
