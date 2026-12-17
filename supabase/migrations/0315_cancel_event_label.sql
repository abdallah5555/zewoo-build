-- 0315 · ليبَل «اتلغى وهو مع المندوب» ما يقولش إنه تلقائي
--
-- عميل يلغي أوردره بإيده، فيتكتب سطر بنص «auto: order cancelled while a courier
-- held it» وباسم المندوب كأنه هو اللي لغى. اللي يقرا السجل بعد كده يحسبه
-- إلغاء تلقائي. الإصلاح: الحركة باسم النظام، والنص يقول اللي حصل فعلًا.

-- 0143: اسم الحدث يقول اللي حصل فعلاً
--
-- الحدث اللي بيتكتب لما الأوردر يتلغى والمندوب ماسكه كان اسمه courier_released،
-- وده بيقول إن المندوب رجّع الأوردر. هو ما رجّعهوش، الأوردر اتشال منه.
-- الاسم بقى order_cancelled_while_held. النص زي ما هو.
-- التسليم اليدوي (courier_release_order) بيفضل courier_released لأنه فعلاً كده.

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
        update public.orders
           set last_courier_id = old.courier_id,
               courier_id = null,
               assigned_at = null,
               updated_at = now()
         where id = new.id;
        -- 0315: السطر ده كان بيكتب «auto: …» وبيحط المندوب كأنه هو اللي عمل
        -- الحركة — فاللي يقرا السجل بعد كده يفتكر إن الأوردر اتلغى لوحده.
        -- الحركة دي أثر جانبي من النظام، والسبب الحقيقي في حدث الإلغاء فوقها.
        insert into public.order_events (order_id, actor_id, actor_role, event, from_state, to_state, note)
        values (new.id, null, 'system', 'order_cancelled_while_held', new.status, new.status,
                'الأوردر اتلغى وهو مع المندوب — شوف حدث الإلغاء فوق لمعرفة مين لغاه');
    end if;
    return null;
exception
    when others then return null;
end $function$;
