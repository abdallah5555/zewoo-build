-- 0285: تأكيد الرقم علامة ثقة، مش بوابة شغل. دالة واحدة `role_can_work`
-- هي اللي بتقرر، وكل الشاشات والحراس بيقروا منها.
--
-- قرار main (١٧ ديسمبر): المندوب = الموافقة على المستندات. المحل = الموافقة.
-- العميل زي ما هو (أوردر واحد قبل التأكيد). والواتساب موقوف، فلو الرقم فضل
-- بوابة يبقى الإطلاق مستحيل.

-- نفس منطق my_missing_documents بس لأي حساب (مش بس اللي داخل).
create or replace function public._missing_documents(p_profile_id uuid)
returns text[]
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
    v_required text[];
    v_have     text[];
begin
    v_required := public._required_documents(p_profile_id);
    if coalesce(array_length(v_required, 1), 0) = 0 then
        return array[]::text[];
    end if;

    select coalesce(array_agg(distinct d.kind), array[]::text[]) into v_have
      from public.documents d
     where d.profile_id = p_profile_id
       and d.kind = any(v_required)
       and not (coalesce(d.review_status, 'pending') = 'declined' and d.storage_path is not null);

    return array(select unnest(v_required) except select unnest(v_have));
end;
$function$;

-- المصدر الوحيد للحقيقة: مين يقدر يشتغل دلوقتي، وليه لأ، وإيه علاماته.
create or replace function public.role_can_work(p_profile_id uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
declare
    v_id      uuid := coalesce(p_profile_id, auth.uid());
    v_profile public.profiles;
    v_status  text;
    v_missing text[];
    v_badges  text[] := array[]::text[];
    v_reasons text[] := array[]::text[];
begin
    if v_id is null then
        return jsonb_build_object('can_work', false, 'reasons', to_jsonb(array['not_signed_in']), 'trust_badges', '[]'::jsonb);
    end if;

    select * into v_profile from public.profiles where id = v_id;
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'reasons', to_jsonb(array['no_profile']), 'trust_badges', '[]'::jsonb);
    end if;

    if v_profile.number_confirmed then
        v_badges := array['number_confirmed'];
    end if;

    -- العميل: يقدر يطلب على طول. قاعدة «أوردر واحد قبل تأكيد الرقم» مكانها
    -- حارس الطلب نفسه، مش هنا.
    if v_profile.role in ('customer', 'ops') then
        return jsonb_build_object('can_work', true, 'reasons', '[]'::jsonb, 'trust_badges', to_jsonb(v_badges));
    end if;

    if v_profile.role = 'courier' then
        select coalesce(review_status, 'pending') into v_status from public.couriers where profile_id = v_id;
    elsif v_profile.role in ('shop', 'cook') then
        select coalesce(s.review_status, 'pending') into v_status
          from public.shops s
          join public.shop_members m on m.shop_id = s.id
         where m.profile_id = v_id
         order by s.created_at limit 1;
    end if;

    v_status := coalesce(v_status, 'pending');
    v_missing := public._missing_documents(v_id);

    if v_status <> 'approved' then
        v_reasons := array_append(v_reasons, case when v_status = 'rejected' then 'review_rejected' else 'review_pending' end);
    end if;
    if coalesce(array_length(v_missing, 1), 0) > 0 then
        v_reasons := array_append(v_reasons, 'documents_missing');
    end if;

    return jsonb_build_object(
        'can_work', coalesce(array_length(v_reasons, 1), 0) = 0,
        'reasons', to_jsonb(v_reasons),
        'missing_documents', to_jsonb(v_missing),
        'review_status', v_status,
        'trust_badges', to_jsonb(v_badges)
    );
end;
$function$;

grant execute on function public.role_can_work(uuid) to authenticated, anon;

CREATE OR REPLACE FUNCTION public._shop_open_guard()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
begin
    if new.is_open is distinct from old.is_open then
        -- قبل كده كان بيرفض هنا لو فيه أوردر شغال (SHOP_HAS_LIVE_ORDER).
        -- القرار: الأوردر المقبول بيكمل لحد آخره، والوقوف بيوقف الطلبات
        -- الجديدة بس، فمفيش سبب يمنع صاحب المحل من إنه يوقف الاستقبال.
        new.open_changed_at := now();
    end if;

    -- الفتح بس هو اللي بيتقفل. القفل دايمًا مسموح: اللي عايز يقفل لازم يقدر.
    -- الفتح بس هو اللي بيتقفل. القفل دايمًا مسموح: اللي عايز يقفل لازم يقدر.
    -- قرار main (١٧ ديسمبر): تأكيد الرقم **مش بوابة فتح**. الموافقة على
    -- المستندات هي اللي بتفتح، والرقم علامة ثقة. الحارس القديم كان بيرفض
    -- الفتح لما رقم صاحب المحل مش متأكد، وطريق التأكيد الوحيد (واتساب) موقوف.
    return new;
end
$function$
;

CREATE OR REPLACE FUNCTION public.submit_my_courier_application()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_id      uuid := auth.uid();
    v_app     public.courier_applications;
    v_missing text[];
begin
    if v_id is null then raise exception 'NOT_SIGNED_IN'; end if;

    select * into v_app
      from public.courier_applications
     where profile_id = v_id and status in ('draft', 'rejected')
     order by created_at desc limit 1;

    if v_app.id is null then raise exception 'NO_APPLICATION'; end if;

    v_missing := public.my_missing_documents();

    if coalesce(array_length(v_missing, 1), 0) > 0 then
        return jsonb_build_object('ok', false, 'reason', 'MISSING_DOCUMENTS',
                                  'missing', to_jsonb(v_missing));
    end if;

    update public.courier_applications
       set status = 'pending', submitted_at = now(), decided_at = null,
           decided_by = null, note = null
     where id = v_app.id;

    update public.couriers
       set submitted_at = now(), review_status = 'pending', review_note = null
     where profile_id = v_id;

    return jsonb_build_object('ok', true);
end $function$
;

-- الحالة اللي الشاشات بتقراها: can_work و blocked_reason من نفس الدالة.
create or replace function public.my_review_state()
returns jsonb
language plpgsql
stable
security definer
set search_path TO 'public'
as $function$
declare
    v_profile   public.profiles;
    v_status    text := 'approved';
    v_note      text;
    v_docs      jsonb := '[]'::jsonb;
    v_items     jsonb := '[]'::jsonb;
    v_details   timestamptz;
    v_name      text;
    v_address   text;
    v_category  text;
    v_submitted timestamptz;
    v_missing   text[];
    v_work      jsonb;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none', 'blocked_reason', 'not_signed_in');
    end if;

    if v_profile.role in ('shop', 'cook') then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at, name, address_text, category
          into v_status, v_note, v_details, v_submitted, v_name, v_address, v_category
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = v_profile.id)
         order by created_at limit 1;
    elsif v_profile.role = 'courier' then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.couriers where profile_id = v_profile.id;
    end if;

    if v_status is null and v_profile.role in ('shop', 'cook', 'courier') then
        v_status := 'pending';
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

    v_missing := public._missing_documents(v_profile.id);
    v_work := public.role_can_work(v_profile.id);

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'items', v_items,
        'needs_documents', v_profile.role in ('shop', 'cook', 'courier'),
        'details_done', v_details is not null
            or (coalesce(btrim(v_name), '') <> ''
                and coalesce(btrim(v_address), '') <> ''
                and coalesce(btrim(v_category), '') <> ''),
        'submitted', v_submitted is not null,
        'missing_documents', to_jsonb(v_missing),
        'can_work', (v_work ->> 'can_work')::boolean,
        'trust_badges', v_work -> 'trust_badges',
        'blocked_reason', case
            when (v_work ->> 'can_work')::boolean then null
            when v_status <> 'approved' then 'review'
            when coalesce(array_length(v_missing, 1), 0) > 0 then 'documents'
            else 'unknown'
          end
    );
end $function$;
