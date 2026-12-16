-- ============================================================
-- 0009 — التسجيل الكامل والموافقة
-- المحل والمندوب بيسجلوا بياناتهم ومستنداتهم، ومحدش بيشتغل قبل
-- ما الإدارة تراجع: المستندات + تأكيد الرقم.
-- ============================================================

-- ---------- ١. حالة المراجعة ----------
alter table public.shops
    add column if not exists category text,
    add column if not exists review_status text not null default 'pending',
    add column if not exists review_note text;

alter table public.shops drop constraint if exists shops_review_status_check;
alter table public.shops add constraint shops_review_status_check
    check (review_status in ('pending', 'approved', 'rejected'));

alter table public.couriers
    add column if not exists review_status text not null default 'pending',
    add column if not exists review_note text;

alter table public.couriers drop constraint if exists couriers_review_status_check;
alter table public.couriers add constraint couriers_review_status_check
    check (review_status in ('pending', 'approved', 'rejected'));

alter table public.profiles
    add column if not exists number_confirmed boolean not null default false;

-- اللي شغال بالفعل ما يتقفلش بالترحيل: القاعدة تبدأ من الجداد.
update public.shops set review_status = 'approved' where review_status = 'pending';
update public.couriers set review_status = 'approved' where review_status = 'pending';
update public.profiles set number_confirmed = true
 where role in ('shop', 'courier', 'ops') and number_confirmed = false;

-- ---------- ٢. المستندات ----------
create table if not exists public.documents (
    id            uuid primary key default gen_random_uuid(),
    profile_id    uuid not null references public.profiles(id) on delete cascade,
    kind          text not null,
    storage_path  text not null,
    note          text,
    review_status text not null default 'pending'
                  check (review_status in ('pending', 'approved', 'rejected')),
    uploaded_at   timestamptz not null default now(),
    unique (profile_id, kind)
);
create index if not exists documents_profile_idx on public.documents (profile_id);

alter table public.documents enable row level security;

drop policy if exists documents_own_read on public.documents;
create policy documents_own_read on public.documents for select to authenticated
    using (profile_id = auth.uid() or public.is_ops());

drop policy if exists documents_own_write on public.documents;
create policy documents_own_write on public.documents for insert to authenticated
    with check (profile_id = auth.uid());

drop policy if exists documents_own_update on public.documents;
create policy documents_own_update on public.documents for update to authenticated
    using (profile_id = auth.uid()) with check (profile_id = auth.uid());

-- باكت خاص للمستندات: مش عام، وصاحبه بس (والإدارة) اللي يقراه.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documents', 'documents', false, 10485760,
        array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'])
on conflict (id) do update
    set public = false,
        file_size_limit = 10485760,
        allowed_mime_types = array['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];

drop policy if exists documents_read on storage.objects;
create policy documents_read on storage.objects for select to authenticated
    using (bucket_id = 'documents'
           and (public.is_ops() or (storage.foldername(name))[1] = auth.uid()::text));

drop policy if exists documents_write on storage.objects;
create policy documents_write on storage.objects for insert to authenticated
    with check (bucket_id = 'documents'
                and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists documents_delete on storage.objects;
create policy documents_delete on storage.objects for delete to authenticated
    using (bucket_id = 'documents'
           and (public.is_ops() or (storage.foldername(name))[1] = auth.uid()::text));

-- ---------- ٣. طلبات استرجاع كلمة السر ----------
create table if not exists public.password_reset_requests (
    id         uuid primary key default gen_random_uuid(),
    phone      text not null,
    profile_id uuid references public.profiles(id) on delete set null,
    note       text,
    status     text not null default 'open' check (status in ('open', 'done')),
    created_at timestamptz not null default now(),
    handled_at timestamptz,
    handled_by uuid references public.profiles(id) on delete set null
);
create index if not exists password_reset_open_idx
    on public.password_reset_requests (created_at) where status = 'open';

alter table public.password_reset_requests enable row level security;

drop policy if exists reset_ops_read on public.password_reset_requests;
create policy reset_ops_read on public.password_reset_requests for select to authenticated
    using (public.is_ops());

-- الشخص بيسأل من غير ما يسجل دخول، والرد واحد سواء الرقم موجود أو لأ.
create or replace function public.request_password_reset(p_phone text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
    v_phone text := public.normalize_phone(p_phone);
    v_profile uuid;
begin
    if v_phone is null then
        return;
    end if;
    select id into v_profile from public.profiles where public.normalize_phone(phone) = v_phone limit 1;
    insert into public.password_reset_requests (phone, profile_id)
    values (v_phone, v_profile);
end $$;

grant execute on function public.request_password_reset(text) to anon, authenticated;

-- ---------- ٤. هل الحساب مسموح له يشتغل؟ ----------
create or replace function public.my_review_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_profile public.profiles;
    v_status text := 'approved';
    v_note text;
    v_docs jsonb := '[]'::jsonb;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none');
    end if;

    if v_profile.role = 'shop' then
        select coalesce(review_status, 'pending'), review_note into v_status, v_note
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = v_profile.id)
         order by created_at limit 1;
    elsif v_profile.role = 'courier' then
        select coalesce(review_status, 'pending'), review_note into v_status, v_note
          from public.couriers where profile_id = v_profile.id;
    end if;

    v_status := coalesce(v_status, 'approved');

    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'status', review_status)), '[]'::jsonb)
      into v_docs
      from public.documents where profile_id = v_profile.id;

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'needs_documents', v_profile.role in ('shop', 'courier'),
        'can_work', (v_profile.role in ('customer', 'ops'))
                    or (v_status = 'approved' and v_profile.number_confirmed)
    );
end $$;

grant execute on function public.my_review_state() to authenticated;

-- ---------- ٥. شاشة المراجعة في لوحة الإدارة ----------
create or replace function public.ops_review_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_result jsonb;
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;

    select jsonb_build_object(
        'shops', coalesce((
            select jsonb_agg(row_to_json(x) order by x.created_at)
            from (
                select s.id, s.name, s.category, s.review_status, s.review_note, s.created_at,
                       s.phone, s.address_text, s.wallet_number,
                       p.id as profile_id, p.full_name, p.phone as owner_phone, p.number_confirmed,
                       (select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'status', d.review_status, 'path', d.storage_path)), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.shops s
                  join public.shop_members m on m.shop_id = s.id
                  join public.profiles p on p.id = m.profile_id
                 where s.review_status <> 'approved'
            ) x
        ), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(row_to_json(y) order by y.created_at)
            from (
                select c.profile_id, c.vehicle_type, c.review_status, c.review_note, c.created_at,
                       p.full_name, p.phone as owner_phone, p.number_confirmed,
                       (select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'status', d.review_status, 'path', d.storage_path)), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.couriers c
                  join public.profiles p on p.id = c.profile_id
                 where c.review_status <> 'approved'
            ) y
        ), '[]'::jsonb),
        'resets', coalesce((
            select jsonb_agg(jsonb_build_object('id', r.id, 'phone', r.phone, 'note', r.note, 'created_at', r.created_at))
            from public.password_reset_requests r where r.status = 'open'
        ), '[]'::jsonb)
    ) into v_result;

    return v_result;
end $$;

grant execute on function public.ops_review_queue() to authenticated;

create or replace function public.ops_set_review(p_kind text, p_id uuid, p_status text, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;
    if p_status not in ('pending', 'approved', 'rejected') then
        raise exception 'BAD_STATUS';
    end if;

    if p_kind = 'shop' then
        update public.shops set review_status = p_status, review_note = p_note, updated_at = now()
         where id = p_id;
    elsif p_kind = 'courier' then
        update public.couriers set review_status = p_status, review_note = p_note
         where profile_id = p_id;
    else
        raise exception 'BAD_KIND';
    end if;
end $$;

grant execute on function public.ops_set_review(text, uuid, text, text) to authenticated;

create or replace function public.ops_confirm_number(p_profile_id uuid, p_confirmed boolean)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;
    update public.profiles set number_confirmed = p_confirmed, updated_at = now()
     where id = p_profile_id;
end $$;

grant execute on function public.ops_confirm_number(uuid, boolean) to authenticated;

create or replace function public.ops_resolve_reset(p_id uuid, p_note text default null)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;
    update public.password_reset_requests
       set status = 'done', handled_at = now(), handled_by = auth.uid(),
           note = coalesce(p_note, note)
     where id = p_id;
end $$;

grant execute on function public.ops_resolve_reset(uuid, text) to authenticated;

-- ---------- ٦. تسجيل مستند ----------
create or replace function public.save_my_document(p_kind text, p_path text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
    if auth.uid() is null then
        raise exception 'NOT_SIGNED_IN';
    end if;
    insert into public.documents (profile_id, kind, storage_path)
    values (auth.uid(), p_kind, p_path)
    on conflict (profile_id, kind)
    do update set storage_path = excluded.storage_path,
                  uploaded_at = now(),
                  review_status = 'pending';
end $$;

grant execute on function public.save_my_document(text, text) to authenticated;

notify pgrst, 'reload schema';
