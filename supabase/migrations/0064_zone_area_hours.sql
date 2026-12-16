-- 0064 مساحة الشغل ومواعيده: تتغير من البيانات مش من الكود

alter table public.zones add column if not exists opens_at  time not null default '10:00';
alter table public.zones add column if not exists closes_at time not null default '00:00';

-- المساحة اللي شغالين فيها دلوقتي، بالكلام اللي هو قاله.
update public.zones
   set name = 'من المرج الجديدة للخانكة'
 where is_active;

-- الموقع العام (قبل الدخول) محتاج يعرف المساحة والمواعيد من غير حساب.
create or replace function public.public_zone()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'name', z.name,
        'opens_at', to_char(z.opens_at, 'HH24:MI'),
        'closes_at', to_char(z.closes_at, 'HH24:MI'))
      from public.zones z
     where z.is_active
     order by z.created_at
     limit 1
$$;

revoke all on function public.public_zone() from public;
grant execute on function public.public_zone() to anon;
grant execute on function public.public_zone() to authenticated;

notify pgrst, 'reload schema';
