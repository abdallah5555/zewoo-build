-- 0032 — طلب حذف الحساب من داخل التطبيق.
--
-- الشخص بيطلب الحذف من شاشته، والطلب بيتسجل في جدول الإدارة بتشوفه وتتصرف فيه،
-- فمفيش حاجة بتضيع في شات. الحذف بيشيل البيانات الشخصية والمستندات، وبيسيب
-- الأوردرات والفلوس لأنها أساس الحساب بين المحل والمندوب.
--
-- الحاجات اللي ما ينفعش تتشال وهى شغالة: أوردر لسه ماشي، أو فلوس في إيد المندوب
-- لسه ما اتصرفتش. دي بتظهر للشخص قبل ما يطلب، ويقدر يكمّلها الأول أو يأكد إنه
-- فاهم. المستندات اللي لسه في المراجعة بتظهر برضه، بس مش بتمنع الحذف.

create table if not exists public.account_deletion_requests (
    id           uuid primary key default gen_random_uuid(),
    profile_id   uuid not null references public.profiles(id) on delete cascade,
    role         text not null,
    phone        text,
    note         text,
    acknowledged boolean not null default false,
    blockers     jsonb not null default '[]'::jsonb,
    status       text not null default 'open' check (status in ('open', 'done', 'withdrawn')),
    created_at   timestamptz not null default now(),
    handled_by   uuid references public.profiles(id) on delete set null,
    handled_at   timestamptz,
    handled_note text
);

create unique index if not exists account_deletion_one_open
    on public.account_deletion_requests (profile_id) where status = 'open';
create index if not exists account_deletion_status_idx
    on public.account_deletion_requests (status, created_at);

alter table public.account_deletion_requests enable row level security;

drop policy if exists account_deletion_own_read on public.account_deletion_requests;
create policy account_deletion_own_read on public.account_deletion_requests
    for select to authenticated
    using (profile_id = auth.uid() or public.is_ops());

-- ---------- اللي واقف في الطريق ----------
-- بيرجّع أرقام بس، والصياغة عند التطبيق.
create or replace function public._account_blockers(p_profile_id uuid)
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
declare
    v_role      text;
    v_live      integer := 0;
    v_shop_live integer := 0;
    v_cash      integer := 0;
    v_docs      integer := 0;
begin
    select role into v_role from public.profiles where id = p_profile_id;

    select count(*) into v_live
      from public.orders
     where status in ('placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering')
       and (customer_id = p_profile_id or courier_id = p_profile_id);

    if v_role = 'shop' then
        select count(*) into v_shop_live
          from public.order_shops os
          join public.shop_members sm on sm.shop_id = os.shop_id
         where sm.profile_id = p_profile_id
           and os.status in ('pending', 'accepted', 'preparing', 'ready');
    elsif v_role = 'courier' then
        v_cash := coalesce(public.courier_open_cash_cents(p_profile_id), 0);
    end if;

    select count(*) into v_docs
      from public.documents
     where profile_id = p_profile_id and review_status = 'pending';

    return jsonb_build_object(
        'live_orders', v_live,
        'shop_live_orders', v_shop_live,
        'open_cash_cents', v_cash,
        'documents_in_review', v_docs);
end $$;

revoke all on function public._account_blockers(uuid) from public;

create or replace function public.my_account_blockers()
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$ select public._account_blockers(auth.uid()) $$;

revoke all on function public.my_account_blockers() from public;
grant execute on function public.my_account_blockers() to authenticated;

-- ---------- الشخص بيطلب ----------
create or replace function public.request_account_deletion(
    p_note text default null,
    p_acknowledged boolean default false)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_uid      uuid := auth.uid();
    v_profile  public.profiles;
    v_blockers jsonb;
    v_live     integer;
    v_shop     integer;
    v_cash     integer;
    v_docs     integer;
    v_open     public.account_deletion_requests;
    v_id       uuid;
begin
    if v_uid is null then raise exception 'SIGN_IN_REQUIRED'; end if;
    select * into v_profile from public.profiles where id = v_uid;
    if not found then raise exception 'NO_PROFILE'; end if;

    select * into v_open from public.account_deletion_requests
     where profile_id = v_uid and status = 'open' limit 1;
    if found then
        return jsonb_build_object('ok', true, 'already', true, 'request_id', v_open.id,
                                  'blockers', v_open.blockers, 'acknowledged', v_open.acknowledged);
    end if;

    v_blockers := public._account_blockers(v_uid);
    v_live := coalesce((v_blockers->>'live_orders')::int, 0);
    v_shop := coalesce((v_blockers->>'shop_live_orders')::int, 0);
    v_cash := coalesce((v_blockers->>'open_cash_cents')::int, 0);
    v_docs := coalesce((v_blockers->>'documents_in_review')::int, 0);

    -- حاجة شغالة أو فلوس مفتوحة: التطبيق يقول الأول، والشخص هو اللي يقرر.
    if (v_live > 0 or v_shop > 0 or v_cash > 0 or v_docs > 0) and not p_acknowledged then
        return jsonb_build_object('ok', false, 'needs_confirmation', true, 'blockers', v_blockers);
    end if;

    insert into public.account_deletion_requests (profile_id, role, phone, note, acknowledged, blockers)
    values (v_uid, v_profile.role, v_profile.phone,
            nullif(btrim(coalesce(p_note, '')), ''), p_acknowledged, v_blockers)
    returning id into v_id;

    return jsonb_build_object('ok', true, 'request_id', v_id, 'blockers', v_blockers);
end $$;

revoke all on function public.request_account_deletion(text, boolean) from public;
grant execute on function public.request_account_deletion(text, boolean) to authenticated;

create or replace function public.withdraw_account_deletion()
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_n integer;
begin
    if auth.uid() is null then raise exception 'SIGN_IN_REQUIRED'; end if;
    update public.account_deletion_requests
       set status = 'withdrawn', handled_at = now()
     where profile_id = auth.uid() and status = 'open';
    get diagnostics v_n = row_count;
    return jsonb_build_object('ok', true, 'withdrawn', v_n);
end $$;

revoke all on function public.withdraw_account_deletion() from public;
grant execute on function public.withdraw_account_deletion() to authenticated;

create or replace function public.my_deletion_request()
returns jsonb
language sql stable security definer set search_path = public, pg_temp
as $$
    select coalesce(
        (select jsonb_build_object('id', r.id, 'status', r.status, 'created_at', r.created_at,
                                    'acknowledged', r.acknowledged, 'blockers', r.blockers)
           from public.account_deletion_requests r
          where r.profile_id = auth.uid() and r.status = 'open'
          order by r.created_at desc limit 1),
        'null'::jsonb)
$$;

revoke all on function public.my_deletion_request() from public;
grant execute on function public.my_deletion_request() to authenticated;

-- ---------- الإدارة ----------
create or replace function public.ops_deletion_queue()
returns jsonb
language plpgsql stable security definer set search_path = public, pg_temp
as $$
begin
    if not public.is_ops() then raise exception 'OPS_ONLY'; end if;

    return coalesce((
        select jsonb_agg(jsonb_build_object(
                   'id', r.id,
                   'profile_id', r.profile_id,
                   'role', r.role,
                   'name', p.full_name,
                   'phone', coalesce(r.phone, p.phone),
                   'note', r.note,
                   'acknowledged', r.acknowledged,
                   'created_at', r.created_at,
                   'blockers', public._account_blockers(r.profile_id)) order by r.created_at)
          from public.account_deletion_requests r
          join public.profiles p on p.id = r.profile_id
         where r.status = 'open'), '[]'::jsonb);
end $$;

revoke all on function public.ops_deletion_queue() from public;
grant execute on function public.ops_deletion_queue() to authenticated;

-- المسارات اللي التطبيق بيشيلها من التخزين قبل ما الدالة تمسح صفوف المستندات.
create or replace function public.ops_deletion_storage_paths(p_request_id uuid)
returns text[]
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_profile uuid;
begin
    if not public.is_ops() then raise exception 'OPS_ONLY'; end if;
    select profile_id into v_profile from public.account_deletion_requests where id = p_request_id;
    if v_profile is null then raise exception 'REQUEST_NOT_FOUND'; end if;
    return coalesce((
        select array_agg(storage_path)
          from public.documents
         where profile_id = v_profile and storage_path is not null
    ), '{}'::text[]);
end $$;

create or replace function public.ops_complete_account_deletion(
    p_request_id uuid,
    p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_req  public.account_deletion_requests;
    v_live integer;
    v_shop integer;
    v_cash integer;
    v_role text;
begin
    if not public.is_ops() then raise exception 'OPS_ONLY'; end if;

    select * into v_req from public.account_deletion_requests where id = p_request_id for update;
    if not found then raise exception 'REQUEST_NOT_FOUND'; end if;
    if v_req.status <> 'open' then raise exception 'REQUEST_NOT_OPEN'; end if;

    select role into v_role from public.profiles where id = v_req.profile_id;

    -- أوردر لسه ماشي أو فلوس في إيد المندوب ما ينفعش يتشالوا: الحساب بيستنى.
    select count(*) into v_live
      from public.orders
     where status in ('placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering')
       and (customer_id = v_req.profile_id or courier_id = v_req.profile_id);
    if v_live > 0 then raise exception 'LIVE_ORDER'; end if;

    if v_role = 'shop' then
        select count(*) into v_shop
          from public.order_shops os
          join public.shop_members sm on sm.shop_id = os.shop_id
         where sm.profile_id = v_req.profile_id
           and os.status in ('pending', 'accepted', 'preparing', 'ready');
        if v_shop > 0 then raise exception 'SHOP_HAS_LIVE_ORDERS'; end if;
    elsif v_role = 'courier' then
        v_cash := coalesce(public.courier_open_cash_cents(v_req.profile_id), 0);
        if v_cash > 0 then raise exception 'OPEN_CASH'; end if;
    end if;

    -- ١. المستندات: الملفات بتتشال من التطبيق عن طريق Storage API (سياسة documents_delete
    -- بتسمح للإدارة)، والدالة بتتأكد إن مفيش ملف لسه موجود قبل ما تمسح الصفوف.
    if exists (
        select 1
          from storage.objects o
          join public.documents d on d.storage_path = o.name
         where o.bucket_id = 'documents'
           and d.profile_id = v_req.profile_id
    ) then
        raise exception 'DOCUMENTS_STILL_THERE';
    end if;
    delete from public.documents where profile_id = v_req.profile_id;

    -- ٢. حاجات شخصية بحتة.
    delete from public.customer_addresses where profile_id = v_req.profile_id;
    delete from public.push_tokens where profile_id = v_req.profile_id;
    delete from public.order_proof_messages where author_id = v_req.profile_id;
    delete from public.number_verifications where profile_id = v_req.profile_id;

    -- ٣. البروفايل بيفضل علشان الأوردرات والفلوس، بس من غير بيانات شخصية.
    update public.profiles
       set full_name = 'حساب محذوف',
           phone = null,
           number_confirmed = false,
           number_proven_by = null,
           number_confirmed_by = null,
           number_confirmed_at = null,
           updated_at = now()
     where id = v_req.profile_id;

    -- ٤. الدخول بيتقفل خالص.
    update auth.users
       set email = 'deleted+' || v_req.profile_id::text || '@deleted.invalid',
           encrypted_password = null,
           banned_until = 'infinity',
           updated_at = now()
     where id = v_req.profile_id;

    -- ٥. الطلب نفسه.
    update public.account_deletion_requests
       set status = 'done',
           handled_by = auth.uid(),
           handled_at = now(),
           handled_note = nullif(btrim(coalesce(p_note, '')), '')
     where id = p_request_id;

    return jsonb_build_object('ok', true, 'profile_id', v_req.profile_id);
end $$;

revoke all on function public.ops_complete_account_deletion(uuid, text) from public;
grant execute on function public.ops_complete_account_deletion(uuid, text) to authenticated;

notify pgrst, 'reload schema';
