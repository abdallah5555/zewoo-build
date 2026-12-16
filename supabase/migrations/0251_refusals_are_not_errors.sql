-- 0251: الرفض المقصود ما يتسجلش في جدول الأخطاء — بيتعدّ في عدّاد لوحده.
--
-- القاعدة (صاحب التطبيق): «جدول الأخطاء لازم يبقى أخطاء حقيقية بس. أي رفض
-- مقصود بيتسجل فيه بيدفن الأخطاء الحقيقية». النهاردة اتسجل صف
-- SHOP_CLOSED_NOW في app_errors وهو رفض سليم، و٨ صفوف HOLDING_LIMIT_REACHED
-- كمان — الاتنين مش أعطال.
--
-- الجديد: جدول عدّاد بسيط (يوم × كود × شاشة)، من غير أي بيانات شخصية ومن غير
-- صف لكل حادثة. الدالة بتزوّد العدّاد بواحد.

create table if not exists public.refusal_counts (
    day      date    not null default ((now() at time zone 'Africa/Cairo')::date),
    code     text    not null,
    screen   text    not null default '',
    hits     integer not null default 0,
    first_at timestamptz not null default now(),
    last_at  timestamptz not null default now(),
    primary key (day, code, screen)
);

comment on table public.refusal_counts is
    'رفوضات مقصودة (المحل مقفول، المندوب وصل لآخر سلة، ...) — عدّاد يومي، مش أخطاء.';

alter table public.refusal_counts enable row level security;

drop policy if exists refusal_counts_read on public.refusal_counts;
create policy refusal_counts_read on public.refusal_counts
    for select to authenticated using (is_ops());

-- الكتابة من التطبيق عبر الدالة دي بس: التطبيق ما بيقدرش يكتب صف كامل بإيده.
create or replace function public.count_refusal(p_code text, p_screen text default '')
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_code text := left(coalesce(nullif(trim(p_code), ''), 'unknown'), 80);
    v_screen text := left(coalesce(p_screen, ''), 120);
begin
    insert into public.refusal_counts (day, code, screen, hits)
    values (((now() at time zone 'Africa/Cairo')::date), v_code, v_screen, 1)
    on conflict (day, code, screen)
    do update set hits = public.refusal_counts.hits + 1, last_at = now();
end $function$;

revoke all on function public.count_refusal(text, text) from public;
grant execute on function public.count_refusal(text, text) to authenticated;
