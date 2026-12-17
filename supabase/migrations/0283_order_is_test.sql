-- 0283: الأوردر نفسه لازم يقول إنه تجريبي من لحظة الخلق.
-- كل التحليلات كانت بتستنتج ده من `profiles.is_test` عند العميل، والفلاج نفسه
-- مش موثوق (٤١ حساب شكله تجريبي ومتسجل false). عمود على الأوردر بيخلي أي
-- تقرير جاي يفلتره في سطر واحد، ويثبت الحالة وقت الخلق حتى لو حساب العميل
-- اتغيّر بعدين.

alter table public.orders add column if not exists is_test boolean not null default false;

-- تعبئة رجعية من حساب العميل (نفس تعريف الأداة اللي شغالة دلوقتي).
update public.orders o
   set is_test = p.is_test
  from public.profiles p
 where p.id = o.customer_id
   and o.is_test is distinct from p.is_test;

-- من هنا ورايح: بيتحدد تلقائيًا وقت الإنشاء.
create or replace function public._order_flag_test()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
begin
    new.is_test := coalesce((select p.is_test from public.profiles p where p.id = new.customer_id), false);
    return new;
end $function$;

drop trigger if exists orders_flag_test on public.orders;
create trigger orders_flag_test
before insert on public.orders
for each row execute function public._order_flag_test();

create index if not exists orders_is_test_idx on public.orders (is_test) where is_test;
