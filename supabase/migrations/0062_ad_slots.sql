-- 0062 مساحات الإعلانات: كل مساحة ليها سويتش، وكل إعلان ليه صورته أو فيديوه، وعدّ مشاهدة ودوس
-- كل السويتشات مقفولة من الأول، ومفيش إعلان بيظهر غير لما المساحة تكون شغالة والإعلان جوه مدته.

create table if not exists public.ad_slots (
    key        text primary key,
    title_ar   text not null,
    note_ar    text,
    is_on      boolean not null default false,
    sort       integer not null default 0,
    created_at timestamptz not null default now()
);

insert into public.ad_slots (key, title_ar, note_ar, sort) values
    ('home_carousel',   'الكاروسيل فوق شاشة العميل', 'أول حاجة العميل بيشوفها لما يفتح التطبيق', 1),
    ('shop_list_top',   'فوق قايمة المحلات',          'تحت الكاروسيل وفوق المحلات', 2),
    ('item_feed_top',   'فوق قايمة الأصناف',          'لما العميل يفتح تبويب كل الأصناف', 3),
    ('order_delivered', 'شاشة الأوردر بعد التسليم',    'بيظهر للعميل بعد ما أوردره يوصل', 4),
    ('courier_feed_top','فوق سلات المندوب',           'مساحة للمندوبين نفسهم', 5)
on conflict (key) do nothing;

create table if not exists public.ads (
    id          uuid primary key default gen_random_uuid(),
    slot_key    text not null references public.ad_slots(key) on delete cascade,
    media_type  text not null check (media_type in ('image', 'video')),
    media_path  text not null,
    title       text,
    body        text,
    link_url    text,
    advertiser  text,
    starts_at   timestamptz,
    ends_at     timestamptz,
    is_active   boolean not null default true,
    sort        integer not null default 0,
    views       bigint not null default 0,
    clicks      bigint not null default 0,
    created_at  timestamptz not null default now(),
    updated_at  timestamptz not null default now()
);

create index if not exists ads_slot_sort_idx on public.ads (slot_key, sort, created_at);

alter table public.ad_slots enable row level security;
alter table public.ads enable row level security;

-- مفيش سياسة قراءة أو كتابة مباشرة: الشاشات بتقرا من الدوال تحت، والإدارة بتكتب من دوال الإدارة.

-- الإعلانات اللي المفروض تظهر دلوقتي في مساحة معينة. مساحة مقفولة = مفيش حاجة.
create or replace function public.ad_slot(p_key text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_on   boolean;
    v_rows jsonb;
begin
    select is_on into v_on from public.ad_slots where key = p_key;
    if v_on is not true then
        return '[]'::jsonb;
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
                'id', a.id,
                'media_type', a.media_type,
                'media_path', a.media_path,
                'title', a.title,
                'body', a.body,
                'link_url', a.link_url,
                'advertiser', a.advertiser) order by a.sort, a.created_at), '[]'::jsonb)
      into v_rows
      from public.ads a
     where a.slot_key = p_key
       and a.is_active
       and (a.starts_at is null or a.starts_at <= now())
       and (a.ends_at is null or a.ends_at >= now());

    return v_rows;
end $$;

-- عدّ المشاهدة والدوس: مرة لكل نداء، من غير ما الشاشة تحتاج تكتب في الجدول.
create or replace function public.ad_view(p_ad uuid)
returns void language sql security definer set search_path = public as $$
    update public.ads set views = views + 1 where id = p_ad;
$$;

create or replace function public.ad_click(p_ad uuid)
returns void language sql security definer set search_path = public as $$
    update public.ads set clicks = clicks + 1 where id = p_ad;
$$;

-- شاشة الإدارة: المساحات وكل إعلان جواها.
create or replace function public.ops_ad_slots()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_rows jsonb;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.sort), '[]'::jsonb)
      into v_rows
      from (
        select s.key, s.title_ar, s.note_ar, s.is_on, s.sort,
               (select count(*)::int from public.ads a where a.slot_key = s.key) as ads_count,
               (select coalesce(jsonb_agg(jsonb_build_object(
                          'id', a.id, 'media_type', a.media_type, 'media_path', a.media_path,
                          'title', a.title, 'body', a.body, 'link_url', a.link_url,
                          'advertiser', a.advertiser, 'starts_at', a.starts_at, 'ends_at', a.ends_at,
                          'is_active', a.is_active, 'sort', a.sort,
                          'views', a.views, 'clicks', a.clicks) order by a.sort, a.created_at), '[]'::jsonb)
                  from public.ads a where a.slot_key = s.key) as ads
          from public.ad_slots s
      ) x;

    return v_rows;
end $$;

create or replace function public.ops_set_ad_slot(p_key text, p_on boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;
    update public.ad_slots set is_on = coalesce(p_on, false) where key = p_key;
    if not found then raise exception 'NO_SLOT'; end if;
end $$;

create or replace function public.ops_save_ad(p_ad jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
    v_id     uuid := nullif(p_ad->>'id', '')::uuid;
    v_slot   text := p_ad->>'slot_key';
    v_type   text := coalesce(nullif(p_ad->>'media_type', ''), 'image');
    v_path   text := nullif(p_ad->>'media_path', '');
    v_sort   integer;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;
    if v_path is null then raise exception 'NO_MEDIA'; end if;
    if v_type not in ('image', 'video') then raise exception 'BAD_MEDIA_TYPE'; end if;

    if v_id is null then
        select coalesce(max(sort), 0) + 1 into v_sort from public.ads where slot_key = v_slot;
        insert into public.ads (slot_key, media_type, media_path, title, body, link_url, advertiser,
                                starts_at, ends_at, is_active, sort)
        values (v_slot, v_type, v_path,
                nullif(btrim(coalesce(p_ad->>'title', '')), ''),
                nullif(btrim(coalesce(p_ad->>'body', '')), ''),
                nullif(btrim(coalesce(p_ad->>'link_url', '')), ''),
                nullif(btrim(coalesce(p_ad->>'advertiser', '')), ''),
                nullif(p_ad->>'starts_at', '')::timestamptz,
                nullif(p_ad->>'ends_at', '')::timestamptz,
                coalesce((p_ad->>'is_active')::boolean, true),
                v_sort)
        returning id into v_id;
    else
        update public.ads
           set slot_key   = coalesce(v_slot, slot_key),
               media_type = v_type,
               media_path = v_path,
               title      = nullif(btrim(coalesce(p_ad->>'title', '')), ''),
               body       = nullif(btrim(coalesce(p_ad->>'body', '')), ''),
               link_url   = nullif(btrim(coalesce(p_ad->>'link_url', '')), ''),
               advertiser = nullif(btrim(coalesce(p_ad->>'advertiser', '')), ''),
               starts_at  = nullif(p_ad->>'starts_at', '')::timestamptz,
               ends_at    = nullif(p_ad->>'ends_at', '')::timestamptz,
               is_active  = coalesce((p_ad->>'is_active')::boolean, is_active),
               updated_at = now()
         where id = v_id;
        if not found then raise exception 'NO_AD'; end if;
    end if;

    return v_id;
end $$;

create or replace function public.ops_delete_ad(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;
    delete from public.ads where id = p_id;
end $$;

-- ترتيب الإعلانات جوه المساحة: خطوة لفوق أو لتحت.
create or replace function public.ops_move_ad(p_id uuid, p_direction integer)
returns void language plpgsql security definer set search_path = public as $$
declare
    v_ad   public.ads;
    v_swap public.ads;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;
    select * into v_ad from public.ads where id = p_id;
    if v_ad.id is null then raise exception 'NO_AD'; end if;

    if p_direction < 0 then
        select * into v_swap from public.ads
         where slot_key = v_ad.slot_key and (sort, created_at) < (v_ad.sort, v_ad.created_at)
         order by sort desc, created_at desc limit 1;
    else
        select * into v_swap from public.ads
         where slot_key = v_ad.slot_key and (sort, created_at) > (v_ad.sort, v_ad.created_at)
         order by sort asc, created_at asc limit 1;
    end if;

    if v_swap.id is null then return; end if;

    update public.ads set sort = v_swap.sort where id = v_ad.id;
    update public.ads set sort = v_ad.sort where id = v_swap.id;
end $$;

revoke all on function public.ad_slot(text) from public;
revoke all on function public.ad_view(uuid) from public;
revoke all on function public.ad_click(uuid) from public;
revoke all on function public.ops_ad_slots() from public;
revoke all on function public.ops_set_ad_slot(text, boolean) from public;
revoke all on function public.ops_save_ad(jsonb) from public;
revoke all on function public.ops_delete_ad(uuid) from public;
revoke all on function public.ops_move_ad(uuid, integer) from public;

grant execute on function public.ad_slot(text) to authenticated;
grant execute on function public.ad_view(uuid) to authenticated;
grant execute on function public.ad_click(uuid) to authenticated;
grant execute on function public.ops_ad_slots() to authenticated;
grant execute on function public.ops_set_ad_slot(text, boolean) to authenticated;
grant execute on function public.ops_save_ad(jsonb) to authenticated;
grant execute on function public.ops_delete_ad(uuid) to authenticated;
grant execute on function public.ops_move_ad(uuid, integer) to authenticated;

-- فولدر وسايط الإعلانات: قراءة عامة (الإعلان نفسه بيتعرض لكل الناس) وكتابة للإدارة بس.
insert into storage.buckets (id, name, public)
values ('ads', 'ads', true)
on conflict (id) do update set public = true;

drop policy if exists ads_media_read on storage.objects;
create policy ads_media_read on storage.objects for select
    using (bucket_id = 'ads');

drop policy if exists ads_media_write on storage.objects;
create policy ads_media_write on storage.objects for insert to authenticated
    with check (bucket_id = 'ads' and public.is_ops());

drop policy if exists ads_media_update on storage.objects;
create policy ads_media_update on storage.objects for update to authenticated
    using (bucket_id = 'ads' and public.is_ops());

drop policy if exists ads_media_delete on storage.objects;
create policy ads_media_delete on storage.objects for delete to authenticated
    using (bucket_id = 'ads' and public.is_ops());

notify pgrst, 'reload schema';
