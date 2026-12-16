-- 0058 اشتغل معانا مندوب: عميل يقدّم من نفس حسابه، والإدارة توافق أو ترفض
-- الحساب بيفضل عميل طول المراجعة. الموافقة هي اللي بتحوّله مندوب، وalso_customer
-- بتخلي واجهة العميل وأوردراته شغالة بعد كده.

alter table public.profiles add column if not exists also_customer boolean not null default false;

create table if not exists public.courier_applications (
    id           uuid primary key default gen_random_uuid(),
    profile_id   uuid not null references public.profiles(id) on delete cascade,
    vehicle_type text not null check (vehicle_type in ('bicycle', 'motorcycle')),
    area         text,
    status       text not null default 'draft' check (status in ('draft', 'pending', 'approved', 'rejected')),
    note         text,
    created_at   timestamptz not null default now(),
    submitted_at timestamptz,
    decided_at   timestamptz,
    decided_by   uuid references public.profiles(id)
);

-- طلب مفتوح واحد بس في المرة: مسودة أو مستني قرار.
create unique index if not exists courier_applications_open_idx
    on public.courier_applications (profile_id)
 where status in ('draft', 'pending');

create index if not exists courier_applications_queue_idx
    on public.courier_applications (status, submitted_at desc);

alter table public.courier_applications enable row level security;

drop policy if exists courier_applications_read on public.courier_applications;
create policy courier_applications_read on public.courier_applications for select to authenticated
    using (profile_id = auth.uid() or public.is_ops());

-- مين يقدر يعمل أوردر: العميل، وأي حساب اتقبل مندوب ومحتفظ بواجهة العميل.
create or replace function public.can_order()
returns boolean language sql stable security definer set search_path = public, pg_temp as $$
    select exists (
        select 1 from public.profiles
         where id = auth.uid()
           and (role in ('customer', 'ops') or also_customer)
    )
$$;

grant execute on function public.can_order() to authenticated;

-- مستندات المندوب بقت مطلوبة كمان من عميل قدّم على مندوب، حسب وسيلته.
create or replace function public._required_documents(p_profile_id uuid)
returns text[] language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
    v_role    text;
    v_vehicle text;
begin
    select role into v_role from public.profiles where id = p_profile_id;

    if v_role = 'shop' then
        return array['owner_id', 'shop_permit'];
    elsif v_role = 'courier' then
        select coalesce(vehicle_type, 'motorcycle') into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        if v_vehicle = 'bicycle' then
            return array['personal_photo', 'national_id_front', 'national_id_back'];
        end if;
        return array['personal_photo', 'national_id_front', 'national_id_back',
                     'motorcycle_licence', 'driving_licence'];
    else
        -- عميل عنده صف مندوب معناها إنه قدّم: نفس مستندات المندوب على وسيلته.
        select vehicle_type into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        if v_vehicle = 'bicycle' then
            return array['personal_photo', 'national_id_front', 'national_id_back'];
        elsif v_vehicle is not null then
            return array['personal_photo', 'national_id_front', 'national_id_back',
                         'motorcycle_licence', 'driving_licence'];
        end if;
    end if;

    return array[]::text[];
end $$;

create or replace function public.my_missing_documents()
returns text[] language plpgsql stable security definer set search_path = public as $$
declare
    v_required text[];
    v_have     text[];
begin
    v_required := public._required_documents(auth.uid());

    if coalesce(array_length(v_required, 1), 0) = 0 then
        return array[]::text[];
    end if;

    select coalesce(array_agg(distinct d.kind), array[]::text[]) into v_have
      from public.documents d
     where d.profile_id = auth.uid()
       and d.kind = any(v_required);

    return array(select unnest(v_required) except select unnest(v_have));
end $$;

-- الخطوة الأولى: العميل يختار الوسيلة والمنطقة، فيتعمل له صف مندوب مسودة.
create or replace function public.start_my_courier_application(p_vehicle text, p_area text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
    v_id  uuid := auth.uid();
    v_app uuid;
    v_role text;
begin
    if v_id is null then raise exception 'NOT_SIGNED_IN'; end if;
    if p_vehicle is null or p_vehicle not in ('bicycle', 'motorcycle') then
        raise exception 'BAD_VEHICLE';
    end if;

    select role into v_role from public.profiles where id = v_id;
    if v_role is null then raise exception 'NO_PROFILE'; end if;
    if v_role <> 'customer' then raise exception 'ALREADY_HAS_A_ROLE'; end if;

    if exists (select 1 from public.courier_applications
                where profile_id = v_id and status = 'pending') then
        raise exception 'ALREADY_SENT';
    end if;

    insert into public.couriers (profile_id, vehicle_type, review_status, details_at)
    values (v_id, p_vehicle, 'pending', now())
    on conflict (profile_id) do update
        set vehicle_type = excluded.vehicle_type,
            details_at   = coalesce(public.couriers.details_at, now()),
            review_status = 'pending',
            review_note   = null,
            submitted_at  = null;

    select id into v_app
      from public.courier_applications
     where profile_id = v_id and status = 'draft'
     order by created_at desc limit 1;

    if v_app is null then
        insert into public.courier_applications (profile_id, vehicle_type, area, status)
        values (v_id, p_vehicle, nullif(btrim(coalesce(p_area, '')), ''), 'draft')
        returning id into v_app;
    else
        update public.courier_applications
           set vehicle_type = p_vehicle,
               area = nullif(btrim(coalesce(p_area, '')), '')
         where id = v_app;
    end if;

    return v_app;
end $$;

-- الخطوة الأخيرة: الطلب يدخل طابور الإدارة لما المستندات تكون كاملة والرقم متأكد.
create or replace function public.submit_my_courier_application()
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_id      uuid := auth.uid();
    v_app     public.courier_applications;
    v_missing text[];
    v_number  boolean;
begin
    if v_id is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_app
      from public.courier_applications
     where profile_id = v_id and status in ('draft', 'rejected')
     order by created_at desc limit 1;

    if v_app.id is null then raise exception 'NO_APPLICATION'; end if;

    select number_confirmed into v_number from public.profiles where id = v_id;
    v_missing := public.my_missing_documents();

    if coalesce(array_length(v_missing, 1), 0) > 0 then
        return jsonb_build_object('ok', false, 'reason', 'MISSING_DOCUMENTS',
                                  'missing', to_jsonb(v_missing));
    end if;
    if not coalesce(v_number, false) then
        return jsonb_build_object('ok', false, 'reason', 'NUMBER_NOT_CONFIRMED');
    end if;

    update public.courier_applications
       set status = 'pending', submitted_at = now(), decided_at = null,
           decided_by = null, note = null
     where id = v_app.id;

    update public.couriers
       set submitted_at = now(), review_status = 'pending', review_note = null
     where profile_id = v_id;

    return jsonb_build_object('ok', true);
end $$;

-- شاشة العميل: طلبه فين دلوقتي.
create or replace function public.my_courier_application()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_id  uuid := auth.uid();
    v_app public.courier_applications;
    v_role text;
    v_vehicle text;
begin
    if v_id is null then raise exception 'NOT_SIGNED_IN'; end if;

    select role into v_role from public.profiles where id = v_id;
    select vehicle_type into v_vehicle from public.couriers where profile_id = v_id;

    select * into v_app
      from public.courier_applications
     where profile_id = v_id
     order by created_at desc limit 1;

    return jsonb_build_object(
        'status', coalesce(v_app.status, 'none'),
        'id', v_app.id,
        'vehicle_type', coalesce(v_app.vehicle_type, v_vehicle),
        'area', v_app.area,
        'note', v_app.note,
        'submitted_at', v_app.submitted_at,
        'decided_at', v_app.decided_at,
        'role', v_role,
        'is_courier', (v_role = 'courier'),
        'number_confirmed', (select number_confirmed from public.profiles where id = v_id),
        'required', to_jsonb(public._required_documents(v_id)),
        'missing', to_jsonb(public.my_missing_documents())
    );
end $$;

-- طابور الإدارة: كل الطلبات اللي اتبعتت، وأحدثها الأول.
create or replace function public.ops_courier_applications()
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
    v_result jsonb;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.submitted_at desc nulls last), '[]'::jsonb)
      into v_result
      from (
        select a.id, a.profile_id, a.vehicle_type, a.area, a.status, a.note,
               a.created_at, a.submitted_at, a.decided_at,
               p.full_name, p.phone, p.number_confirmed,
               public._required_documents(a.profile_id) as required,
               (select coalesce(jsonb_agg(jsonb_build_object(
                            'kind', d.kind, 'status', d.review_status,
                            'path', d.storage_path, 'note', d.review_note,
                            'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                  from public.documents d where d.profile_id = a.profile_id) as documents
          from public.courier_applications a
          join public.profiles p on p.id = a.profile_id
         where a.status <> 'draft'
      ) x;

    return v_result;
end $$;

-- قرار الإدارة. الموافقة بتحوّل نفس الحساب مندوب وتسيبله واجهة العميل.
create or replace function public.ops_decide_courier_application(
    p_id uuid, p_approve boolean, p_note text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
    v_app public.courier_applications;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;

    select * into v_app from public.courier_applications where id = p_id for update;
    if v_app.id is null then raise exception 'NOT_FOUND'; end if;
    if v_app.status <> 'pending' then raise exception 'NOT_PENDING'; end if;

    if p_approve then
        update public.profiles
           set role = 'courier', also_customer = true, updated_at = now()
         where id = v_app.profile_id;

        update public.couriers
           set review_status = 'approved', review_note = null,
               submitted_at = coalesce(submitted_at, now())
         where profile_id = v_app.profile_id;

        update public.documents
           set review_status = 'approved', review_note = null,
               reviewed_at = now(), reviewed_by = auth.uid()
         where profile_id = v_app.profile_id
           and review_status <> 'approved';

        update public.courier_applications
           set status = 'approved', decided_at = now(), decided_by = auth.uid(), note = p_note
         where id = p_id;
    else
        update public.courier_applications
           set status = 'rejected', decided_at = now(), decided_by = auth.uid(), note = p_note
         where id = p_id;

        update public.couriers
           set review_status = 'rejected', review_note = p_note
         where profile_id = v_app.profile_id;
    end if;

    return jsonb_build_object('ok', true, 'status', case when p_approve then 'approved' else 'rejected' end);
end $$;

revoke all on function public.start_my_courier_application(text, text) from public;
revoke all on function public.submit_my_courier_application() from public;
revoke all on function public.my_courier_application() from public;
revoke all on function public.ops_courier_applications() from public;
revoke all on function public.ops_decide_courier_application(uuid, boolean, text) from public;

grant execute on function public.start_my_courier_application(text, text) to authenticated;
grant execute on function public.submit_my_courier_application() to authenticated;
grant execute on function public.my_courier_application() to authenticated;
grant execute on function public.ops_courier_applications() to authenticated;
grant execute on function public.ops_decide_courier_application(uuid, boolean, text) to authenticated;

notify pgrst, 'reload schema';
