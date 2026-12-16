-- ============================================================
-- ٠٠٠٦ — إشعار للمناديب لما سلة تبقى جاهزة
-- ============================================================
-- المندوب مش بيشوف صفوف الأوردر بتاعة غيره (وده صح)، فمش هيوصله حدث
-- realtime من orders عن سلة لسه ما خدها. عشان كده لما أوردر يبقى جاهز
-- بنبعت إشارة على قناة broadcast اسمها courier-feed، من غير أي بيانات
-- جوه الرسالة: مجرد «فيه حاجة اتغيرت»، والتطبيق بيعيد قراءة القائمة.

create or replace function public._notify_courier_feed()
returns trigger
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if new.status in ('ready', 'assigned', 'delivering', 'delivered', 'cancelled')
       and (tg_op = 'INSERT' or new.status is distinct from old.status) then
        perform realtime.send(jsonb_build_object('changed', true),
                              'basket_changed', 'courier-feed', false);
    end if;
    return new;
end $$;

drop trigger if exists orders_courier_feed_notify on public.orders;
create trigger orders_courier_feed_notify
after insert or update of status on public.orders
for each row execute function public._notify_courier_feed();
