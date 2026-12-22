-- النطاق بقى سعر مش حد (قرار عبدالله ٢١ ديسمبر)، والحد الحقيقي اللي بيمنع
-- الطلب هو أبعد مسافة بنوصلها: ٩.٥ كم = أبعد محل في قايمة الـ٥٦٢ (٧.٤٥ كم)
-- + هامش ٢ كم بيمتص أي فرق بين مركز الزون ومدرسة الحياة.
-- الرقم في الداتا، يتغير من غير كود.
alter table public.zones
  add column if not exists max_delivery_km numeric not null default 9.5
  check (max_delivery_km > 0);

-- مسافة نقطة عن مركز الزون بالكيلو (نفس حساب باقي التطبيق).
create or replace function public.zone_distance_km(p_zone_id uuid, p_lat double precision, p_lng double precision)
returns numeric language sql stable security definer set search_path to 'public','pg_temp' as $$
  select round(public.haversine_km(z.center_lat, z.center_lng, p_lat, p_lng)::numeric, 1)
  from public.zones z where z.id = p_zone_id
$$;

revoke all on function public.zone_distance_km(uuid, double precision, double precision) from public, anon;
grant execute on function public.zone_distance_km(uuid, double precision, double precision) to authenticated;

do $mig$
declare
  def text;
  n int;
begin
  -- ١) الأوردر: بدل «جوه دايرة ٧ كم» بقى «أقرب من أقصى مسافة».
  select pg_get_functiondef(p.oid) into def
  from pg_proc p join pg_namespace n2 on n2.oid=p.pronamespace
  where n2.nspname='public' and p.proname='_order_quote';

  def := replace(def,
    $old$if not public.point_in_zone(v_zone.id, p_lat, p_lng) then raise exception 'OUTSIDE_ZONE'; end if;$old$,
    $new$if public.zone_distance_km(v_zone.id, p_lat, p_lng) > v_zone.max_delivery_km then
        raise exception 'OUTSIDE_MAX_DISTANCE_%_%',
            public.zone_distance_km(v_zone.id, p_lat, p_lng), v_zone.max_delivery_km;
    end if;$new$);
  get diagnostics n = row_count;
  execute def;

  -- ٢) وصلي: نفس الفكرة، والزون بيتاخد من غير شرط الدايرة.
  select pg_get_functiondef(p.oid) into def
  from pg_proc p join pg_namespace n2 on n2.oid=p.pronamespace
  where n2.nspname='public' and p.proname='_parcel_quote';
  def := replace(def,
    $old$where z.is_active and public.point_in_zone(z.id, p_lat, p_lng)$old$,
    $new$where z.is_active$new$);
  def := replace(def,
    $old$    if not found then raise exception 'OUTSIDE_ZONE'; end if;$old$,
    $new$    if not found then raise exception 'ZONE_CLOSED'; end if;
    if public.zone_distance_km(v_zone.id, p_lat, p_lng) > v_zone.max_delivery_km then
        raise exception 'OUTSIDE_MAX_DISTANCE_%_%',
            public.zone_distance_km(v_zone.id, p_lat, p_lng), v_zone.max_delivery_km;
    end if;$new$);
  execute def;

  -- ٣) اطلبلي: نفس الفكرة.
  select pg_get_functiondef(p.oid) into def
  from pg_proc p join pg_namespace n2 on n2.oid=p.pronamespace
  where n2.nspname='public' and p.proname='_buy_for_me_quote';
  def := replace(def,
    $old$where z.is_active and public.point_in_zone(z.id, p_lat, p_lng)$old$,
    $new$where z.is_active$new$);
  def := replace(def,
    $old$    if not found then raise exception 'OUTSIDE_ZONE'; end if;$old$,
    $new$    if not found then raise exception 'ZONE_CLOSED'; end if;
    if public.zone_distance_km(v_zone.id, p_lat, p_lng) > v_zone.max_delivery_km then
        raise exception 'OUTSIDE_MAX_DISTANCE_%_%',
            public.zone_distance_km(v_zone.id, p_lat, p_lng), v_zone.max_delivery_km;
    end if;$new$);
  execute def;

  -- ٤) تسجيل محل: مفيش شرط نطاق خالص — محل في أي مكان يسجل (قراره).
  select pg_get_functiondef(p.oid) into def
  from pg_proc p join pg_namespace n2 on n2.oid=p.pronamespace
  where n2.nspname='public' and p.proname='create_my_shop';
  def := replace(def,
    $old$     where z.is_active
       and public.point_in_zone(z.id, p_lat, p_lng)$old$,
    $new$     where z.is_active$new$);
  def := replace(def,
    $old$    if not found then raise exception 'OUTSIDE_ZONE'; end if;$old$,
    $new$    if not found then raise exception 'ZONE_CLOSED'; end if;$new$);
  execute def;
end $mig$;
