-- 0295 — الشهادة الصحية: الرفض بيرجّع الإيقاف.
-- كلمة عبدالله الحرفية: «مقدرتش تستقبل أوردرات لحد ما ترفعها» — الرفع بيفك الإيقاف،
-- مش الموافقة. وبالتالي لو الأوبس رفضت الشهادة بعد كده، المطبخ يرجع موقوف بسبب
-- واضح، وكارت المطبخ يقولها إنها محتاجة ترفع واحدة تانية.
-- الحالات اللي بتفك: pending و approved. الحالات اللي بتوقف: rejected و declined
-- (declined = هي قالت إنها مش معاها) أو مفيش صف خالص.

begin;

create or replace function public.shop_health_certificate(p_shop_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public', 'pg_temp'
as $function$
declare
    v_shop    public.shops;
    v_status  text;
    v_note    text;
    v_path    text;
    v_days    integer;
    v_expired boolean;
    v_has     boolean;
    v_refused boolean;
    v_warn    boolean;
begin
    if p_shop_id is null then
        return jsonb_build_object('required', false, 'has_certificate', false,
                                  'accepts_orders', true, 'expired', false, 'refused', false);
    end if;

    select * into v_shop from public.shops where id = p_shop_id;
    if v_shop.id is null then
        return jsonb_build_object('required', false, 'has_certificate', false,
                                  'accepts_orders', true, 'expired', false, 'refused', false);
    end if;

    if coalesce(v_shop.seller_kind, '') <> 'home_kitchen' then
        return jsonb_build_object('required', false, 'has_certificate', false,
                                  'accepts_orders', true, 'expired', false, 'refused', false,
                                  'grace_ends_on', null, 'days_left', null,
                                  'certificate_status', null, 'certificate_note', null,
                                  'warning', false);
    end if;

    -- آخر صف شهادة على أي حد من أعضاء المحل — حتى لو مرفوض، عشان السبب يبان.
    select d.review_status, d.review_note, d.storage_path
      into v_status, v_note, v_path
      from public.documents d
      join public.shop_members m on m.profile_id = d.profile_id
     where m.shop_id = p_shop_id
       and d.kind = 'health_certificate'
     order by d.uploaded_at desc
     limit 1;

    -- الرفع بيفك: pending أو approved. مرفوض أو «مش معايا» = مفيش شهادة.
    v_has     := v_status in ('pending', 'approved') and v_path is not null and v_path <> 'declined';
    v_refused := v_status in ('rejected', 'declined') or (v_status is null and false);
    v_days    := case when v_shop.health_grace_ends_on is null then null
                      else v_shop.health_grace_ends_on - current_date end;
    v_expired := v_shop.health_grace_ends_on is not null
                 and current_date > v_shop.health_grace_ends_on;
    v_warn    := v_days is not null and v_days >= 0 and v_days <= 14 and not v_has;

    return jsonb_build_object(
        'required', true,
        'has_certificate', v_has,
        'refused', v_refused,
        'certificate_status', v_status,
        'certificate_note', v_note,
        'grace_ends_on', v_shop.health_grace_ends_on,
        'days_left', v_days,
        'expired', v_expired,
        'warning', v_warn,
        -- الإيقاف بيمنع أوردرات جديدة بس. الصفحة وأوردراتها الشغالة ما بيتأثروش.
        'accepts_orders', not (v_expired and not v_has)
    );
end
$function$;

create or replace function public.role_can_work(p_profile_id uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
declare
    v_id        uuid := coalesce(p_profile_id, auth.uid());
    v_profile   public.profiles;
    v_status    text;
    v_missing   text[];
    v_declined  text[];
    v_badges    text[] := array[]::text[];
    v_reasons   text[] := array[]::text[];
    v_shop_id   uuid;
    v_kind      text;
    v_health    jsonb;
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

    if v_profile.role in ('customer', 'ops') then
        return jsonb_build_object('can_work', true, 'reasons', '[]'::jsonb, 'trust_badges', to_jsonb(v_badges));
    end if;

    if v_profile.role = 'courier' then
        select coalesce(review_status, 'pending') into v_status from public.couriers where profile_id = v_id;
    elsif v_profile.role in ('shop', 'cook') then
        select coalesce(s.review_status, 'pending'), s.id, s.seller_kind
          into v_status, v_shop_id, v_kind
          from public.shops s
          join public.shop_members m on m.shop_id = s.id
         where m.profile_id = v_id
         order by s.created_at limit 1;
    end if;

    v_status := coalesce(v_status, 'pending');
    v_missing := public._missing_documents(v_id);

    -- مستند مطلوب اترفض: ما يشتغلش حتى لو الحساب متوافق عليه.
    select coalesce(array_agg(distinct d.kind), array[]::text[]) into v_declined
      from public.documents d
     where d.profile_id = v_id
       and d.kind = any(public._required_documents(v_id))
       and d.review_status = 'declined';

    if v_status <> 'approved' then
        v_reasons := array_append(v_reasons, case when v_status = 'rejected' then 'review_rejected' else 'review_pending' end);
    end if;
    if coalesce(array_length(v_missing, 1), 0) > 0 then
        v_reasons := array_append(v_reasons, 'documents_missing');
    end if;
    if coalesce(array_length(v_declined, 1), 0) > 0 then
        v_reasons := array_append(v_reasons, 'document_declined');
    end if;

    -- مطبخ البيت: مهلة الشهادة الصحية من يوم الموافقة. بعدها السبب ده بيظهر،
    -- وبيوقف استقبال أوردرات جديدة بس.
    if v_kind = 'home_kitchen' then
        v_health := public.shop_health_certificate(v_shop_id);
        if coalesce((v_health ->> 'accepts_orders')::boolean, true) is not true then
            v_reasons := array_append(v_reasons,
                case
                    when v_health ->> 'certificate_status' = 'rejected' then 'health_certificate_rejected'
                    when v_health ->> 'certificate_status' = 'declined' then 'health_certificate_declined'
                    else 'health_certificate_expired'
                end);
        end if;
        v_badges := v_badges || array['home_kitchen'];
    end if;

    return jsonb_build_object(
        'can_work', coalesce(array_length(v_reasons, 1), 0) = 0,
        'reasons', to_jsonb(v_reasons),
        'missing_documents', to_jsonb(v_missing),
        'declined_documents', to_jsonb(v_declined),
        'review_status', v_status,
        'trust_badges', to_jsonb(v_badges),
        'health', coalesce(v_health, 'null'::jsonb)
    );
end;
$function$;

create or replace function public.my_review_state()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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
        'declined_documents', v_work -> 'declined_documents',
        'can_work', (v_work ->> 'can_work')::boolean,
        'trust_badges', v_work -> 'trust_badges',
        'health', v_work -> 'health',
        'blocked_reason', case
            when (v_work ->> 'can_work')::boolean then null
            when v_status <> 'approved' then 'review'
            when (v_work -> 'declined_documents') <> '[]'::jsonb then 'document_declined'
            when coalesce(v_work -> 'reasons', '[]'::jsonb) ? 'health_certificate_rejected' then 'health'
            when coalesce(v_work -> 'reasons', '[]'::jsonb) ? 'health_certificate_declined' then 'health'
            when coalesce(v_work -> 'reasons', '[]'::jsonb) ? 'health_certificate_expired' then 'health'
            when coalesce(array_length(v_missing, 1), 0) > 0 then 'documents'
            else 'unknown'
          end
    );
end $function$;

commit;
