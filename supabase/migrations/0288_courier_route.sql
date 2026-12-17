-- 0288_courier_route.sql
-- «ترتيب أوردرات المندوب»: التطبيق يقترح، والمندوب يوافق أو يرتب بإيده.
--
-- إضافي بحت: جدول جديد + دالتين قراية/كتابة. مفيش أي تغيير على orders،
-- ولا على cash_ledger، ولا على أي حالة أوردر. الموافقة على الخطة بتكتب
-- المواضع بس.
--
-- ليه: قايمة الأوردرات في إيد المندوب كانت بتتعرض بترتيب ما بيعرفوش، وهو
-- شايل ٢–٣ أوردرات ومش عارف يبدأ بمين. الأكل ما يبردش أهم من أقصر طريق
-- (قرار main 15 ديسمبر): الأقدم الأول، والتعادل بالأقرب.

-- ── ١) ترتيب المندوب بإيده ────────────────────────────────────────────────
create table if not exists public.courier_route (
  courier_id uuid not null references public.profiles (id) on delete cascade,
  order_id   uuid not null references public.orders (id) on delete cascade,
  pos        integer not null check (pos >= 1),
  set_by     text not null default 'courier' check (set_by in ('app', 'courier')),
  updated_at timestamptz not null default now(),
  primary key (courier_id, order_id)
);

comment on table public.courier_route is
  'ترتيب المندوب اليدوي لأوردراته. غياب الصف معناه «لسه ما رتبش»، والتطبيق بيقترح.';

alter table public.courier_route enable row level security;

drop policy if exists courier_route_own on public.courier_route;
create policy courier_route_own on public.courier_route
  for all
  using (courier_id = auth.uid())
  with check (courier_id = auth.uid());

-- ── ٢) كتابة الترتيب ──────────────────────────────────────────────────────
-- بتتحقق إن كل الأوردر المذكورة مسندة للمندوب اللي بينده ولسه مفتوحة،
-- وبعدها بتكتب المواضع بالترتيب اللي اتبعت. مفيش تغيير حالة أوردر.
create or replace function public.courier_route_set(p_order_ids uuid[])
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid   uuid := auth.uid();
  v_count integer;
begin
  if public.my_role() <> 'courier' then
    raise exception 'NOT_A_COURIER';
  end if;
  if p_order_ids is null or cardinality(p_order_ids) = 0 then
    return;
  end if;

  select count(*) into v_count
    from public.orders o
   where o.id = any(p_order_ids)
     and o.courier_id = v_uid
     and o.status not in ('delivered', 'cancelled', 'failed');
  if v_count <> cardinality(p_order_ids) then
    raise exception 'ROUTE_NOT_YOURS';
  end if;

  delete from public.courier_route r
   where r.courier_id = v_uid
     and r.order_id = any(p_order_ids);

  insert into public.courier_route (courier_id, order_id, pos, set_by)
  select v_uid, t.order_id, t.pos, 'courier'
    from unnest(p_order_ids) with ordinality as t (order_id, pos);
end $function$;

revoke all on function public.courier_route_set(uuid[]) from public;
grant execute on function public.courier_route_set(uuid[]) to authenticated;

-- ── ٣) الخطة المقترحة ─────────────────────────────────────────────────────
-- الأقدم الأول (created_at تصاعدي)، والتعادل: اللي فرقه أقل من ٥ دقايق
-- بيتحسم بالأقرب (straight_km). سبب واحد قصير لكل أوردر.
-- «في نفس الاتجاه» = نقطة التسليم قريبة (أقل من ٢ كم) من نقطة التسليم اللي
-- قبلها في الترتيب — مسافة خط مستقيم، مفيش API طرق.
create or replace function public.courier_plan()
returns table (
  order_id uuid,
  code text,
  pos integer,
  reason text,
  age_minutes integer,
  straight_km numeric,
  shops_count integer,
  delivery_address_text text,
  from_manual boolean
)
language plpgsql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
  v_uid uuid := auth.uid();
begin
  if public.my_role() <> 'courier' then
    raise exception 'NOT_A_COURIER';
  end if;

  return query
  with open_orders as (
    select o.id,
           o.code,
           o.created_at,
           o.straight_km,
           o.shops_count,
           o.delivery_address_text,
           o.delivery_lat,
           o.delivery_lng,
           extract(epoch from (now() - o.created_at)) / 60 as age_min,
           coalesce((select r.pos from public.courier_route r
                      where r.courier_id = v_uid and r.order_id = o.id), null) as manual_pos,
           row_number() over (
             order by o.created_at asc,
                      case when o.straight_km is null then 1 else 0 end,
                      o.straight_km asc
           ) as suggested_pos
      from public.orders o
     where o.courier_id = v_uid
       and o.status not in ('delivered', 'cancelled', 'failed')
  ),
  placed as (
    select x.*,
           row_number() over (
             order by case when x.manual_pos is null then 1 else 0 end,
                      x.manual_pos nulls last,
                      x.suggested_pos
           ) as final_pos,
           lag(x.delivery_lat) over (
             order by case when x.manual_pos is null then 1 else 0 end,
                      x.manual_pos nulls last,
                      x.suggested_pos
           ) as prev_lat,
           lag(x.delivery_lng) over (
             order by case when x.manual_pos is null then 1 else 0 end,
                      x.manual_pos nulls last,
                      x.suggested_pos
           ) as prev_lng
      from open_orders x
  )
  select p.id,
         p.code,
         p.final_pos::integer,
         case
           when p.final_pos = 1 then 'أقدم أوردر'
           when p.straight_km is not null and p.straight_km <= 1.5 then 'قريب منك'
           when p.prev_lat is not null and p.delivery_lat is not null
                and (
                  6371 * 2 * asin(least(1, sqrt(
                    power(sin(radians((p.delivery_lat - p.prev_lat) / 2)), 2)
                    + cos(radians(p.prev_lat)) * cos(radians(p.delivery_lat))
                      * power(sin(radians((p.delivery_lng - p.prev_lng) / 2)), 2)
                  )))
                ) <= 2 then 'في نفس الاتجاه'
           else 'أقدم أوردر'
         end,
         round(p.age_min)::integer,
         p.straight_km,
         p.shops_count,
         p.delivery_address_text,
         p.manual_pos is not null
    from placed p
   order by p.final_pos;
end $function$;

revoke all on function public.courier_plan() from public;
grant execute on function public.courier_plan() to authenticated;
