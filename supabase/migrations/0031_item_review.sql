-- ============================================================
-- 0031 — مراجعة صنف صنف
-- قبل كده القرار كان واحد لكل حساب: المحل أو المندوب إما مقبول أو مرفوض،
-- ومفيش طريقة إن الإدارة تقبل مستند وترفض التاني. عمود الحالة كان موجود
-- على المستند نفسه بس مفيش أي حاجة بتكتبه.
-- هنا القرار بقى على كل صنف لوحده، وحالة الحساب بتتحسب من الأصناف.
-- ============================================================

alter table public.documents
    add column if not exists review_note text,
    add column if not exists reviewed_at timestamptz,
    add column if not exists reviewed_by uuid references public.profiles(id);

-- الأصناف المطلوبة من أي حساب، بغض النظر عن اللي بيسأل.
create or replace function public._required_documents(p_profile_id uuid)
returns text[]
language plpgsql stable security definer set search_path = public, pg_temp
as $$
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
    end if;

    return array[]::text[];
end $$;

revoke all on function public._required_documents(uuid) from public;

-- حالة الحساب بتتحسب من أصنافه: أي صنف مرفوض = الحساب مرفوض،
-- كل الأصناف مقبولة = الحساب مقبول، غير كده لسه تحت المراجعة.
create or replace function public._recompute_review(p_profile_id uuid)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_role     text;
    v_required text[];
    v_total    integer;
    v_approved integer;
    v_rejected integer;
    v_status   text;
    v_current  text;
begin
    select role into v_role from public.profiles where id = p_profile_id;
    v_required := public._required_documents(p_profile_id);
    v_total := coalesce(array_length(v_required, 1), 0);
    if v_total = 0 then return null; end if;

    select count(*) into v_rejected
      from public.documents
     where profile_id = p_profile_id and kind = any(v_required)
       and review_status = 'rejected';

    select count(distinct kind) into v_approved
      from public.documents
     where profile_id = p_profile_id and kind = any(v_required)
       and review_status = 'approved';

    -- الحساب اللي شغال بالفعل ما بيتقفلش لمجرد إن المراجعة لسه ما خلصتش:
    -- القرار بيرجع لتحت بس لو فيه صنف مرفوض، أو لما كل الأصناف تتقبل.
    if v_role = 'shop' then
        select coalesce(review_status, 'pending') into v_current
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = p_profile_id)
         order by created_at limit 1;
    elsif v_role = 'courier' then
        select coalesce(review_status, 'pending') into v_current
          from public.couriers where profile_id = p_profile_id;
    end if;

    if v_rejected > 0 then
        v_status := 'rejected';
    elsif v_approved >= v_total then
        v_status := 'approved';
    elsif v_current = 'approved' then
        v_status := 'approved';
    else
        v_status := 'pending';
    end if;

    if v_role = 'shop' then
        update public.shops set review_status = v_status, updated_at = now()
         where id in (select shop_id from public.shop_members where profile_id = p_profile_id);
    elsif v_role = 'courier' then
        update public.couriers set review_status = v_status
         where profile_id = p_profile_id;
    end if;

    return v_status;
end $$;

revoke all on function public._recompute_review(uuid) from public;

-- الإدارة بتحكم على صنف واحد: مقبول أو مرفوض، ولازم سبب لو مرفوض.
create or replace function public.ops_set_document_review(
    p_document_id uuid,
    p_status text,
    p_note text default null)
returns jsonb
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_doc      public.documents;
    v_status   text;
begin
    if not public.is_ops() then raise exception 'OPS_ONLY'; end if;
    if p_status not in ('pending', 'approved', 'rejected') then raise exception 'BAD_STATUS'; end if;

    select * into v_doc from public.documents where id = p_document_id for update;
    if not found then raise exception 'DOCUMENT_NOT_FOUND'; end if;

    if p_status = 'rejected' and (p_note is null or length(btrim(p_note)) = 0) then
        raise exception 'NOTE_REQUIRED';
    end if;

    update public.documents
       set review_status = p_status,
           review_note = nullif(btrim(coalesce(p_note, '')), ''),
           reviewed_at = now(),
           reviewed_by = auth.uid()
     where id = p_document_id;

    v_status := public._recompute_review(v_doc.profile_id);
    return jsonb_build_object('ok', true, 'account_status', v_status);
end $$;

revoke all on function public.ops_set_document_review(uuid, text, text) from public;
grant execute on function public.ops_set_document_review(uuid, text, text) to authenticated;

-- رفع مستند جديد بيرجّعه للانتظار وبيمسح ملاحظة الرفض القديمة،
-- والحساب بيرجع يتقيّم من الأول.
create or replace function public.save_my_document(p_kind text, p_path text)
returns void
language plpgsql security definer set search_path = public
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
                  review_status = 'pending',
                  review_note = null,
                  reviewed_at = null,
                  reviewed_by = null;
    perform public._recompute_review(auth.uid());
end $$;

grant execute on function public.save_my_document(text, text) to authenticated;

-- الحالة للشخص نفسه: صنف صنف، بالحالة والملاحظة.
create or replace function public.my_review_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_profile   public.profiles;
    v_status    text := 'approved';
    v_note      text;
    v_docs      jsonb := '[]'::jsonb;
    v_items     jsonb := '[]'::jsonb;
    v_details   timestamptz;
    v_submitted timestamptz;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none');
    end if;

    if v_profile.role = 'shop' then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = v_profile.id)
         order by created_at limit 1;
    elsif v_profile.role = 'courier' then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.couriers where profile_id = v_profile.id;
    end if;

    v_status := coalesce(v_status, 'approved');

    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'status', review_status,
                                                 'path', storage_path, 'note', review_note)), '[]'::jsonb)
      into v_docs
      from public.documents where profile_id = v_profile.id;

    select coalesce(jsonb_agg(jsonb_build_object(
                'kind', k.kind,
                'status', coalesce(d.review_status, 'missing'),
                'note', d.review_note,
                'declined', (d.storage_path = 'declined')) order by k.ord), '[]'::jsonb)
      into v_items
      from unnest(public._required_documents(v_profile.id)) with ordinality as k(kind, ord)
      left join public.documents d
             on d.profile_id = v_profile.id and d.kind = k.kind;

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'items', v_items,
        'needs_documents', v_profile.role in ('shop', 'courier'),
        'details_done', v_details is not null,
        'submitted', v_submitted is not null,
        'missing_documents', to_jsonb(public.my_missing_documents()),
        'can_work', (v_profile.role in ('customer', 'ops'))
                    or (v_status = 'approved' and v_profile.number_confirmed)
    );
end $$;

grant execute on function public.my_review_state() to authenticated;

-- طابور الإدارة: كل مستند لوحده، بالملاحظة والوقت، والأصناف المطلوبة كلها.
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
        raise exception 'NOT_OPS';
    end if;

    select jsonb_build_object(
        'shops', coalesce((
            select jsonb_agg(row_to_json(x) order by x.created_at)
            from (
                select s.id, s.name, s.category, s.review_status, s.review_note, s.created_at,
                       s.phone, s.address_text, s.wallet_number,
                       p.id as profile_id, p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.shops s
                  join public.shop_members m on m.shop_id = s.id
                  join public.profiles p on p.id = m.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where s.review_status <> 'approved'
            ) x
        ), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(row_to_json(y) order by y.created_at)
            from (
                select c.profile_id, c.vehicle_type, c.vehicle_model, c.review_status, c.review_note, c.created_at,
                       p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.couriers c
                  join public.profiles p on p.id = c.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where c.review_status <> 'approved'
            ) y
        ), '[]'::jsonb),
        'resets', coalesce((
            select jsonb_agg(row_to_json(g) order by g.latest desc)
            from (
                select phone, count(*) as count, max(created_at) as latest, max(note) as note
                  from public.password_reset_requests
                 where status = 'open'
                 group by phone
            ) g
        ), '[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$$;

grant execute on function public.ops_review_queue() to authenticated;

notify pgrst, 'reload schema';
