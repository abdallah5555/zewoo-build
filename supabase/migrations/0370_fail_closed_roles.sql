-- 0370: fail closed على الأدوار + البطاقة مطلوبة لبائع «حاجات من البيت».
--
-- الباب اللي اتقفل: my_review_state كان بيرجّع approved لأي دور مش معروف في
-- القايمة، فكل دور جديد يتضاف بعدين كان بيعدّي المراجعة من غير ما حد ياخد باله.
-- دلوقتي أي دور مش في _known_roles() = pending ومش قادر يشتغل.
-- وبائع الحاجات من البيت: البطاقة (وش واحد) مطلوبة، ومفيش مستند تاني.

create or replace function public._known_roles()
returns text[]
language sql
immutable
as $function$
    select array['customer', 'shop', 'cook', 'home_goods', 'courier', 'ops', 'captain']::text[]
$function$;

comment on function public._known_roles() is
    'كل الأدوار المعروفة. أي دور مش هنا بيقف على pending (fail closed). لو ضفت دور، ضيفه هنا وفي الشيك اللي في regression.';

CREATE OR REPLACE FUNCTION public._required_documents(p_profile_id uuid)
 RETURNS text[]
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_role    text;
    v_vehicle text;
begin
    select role into v_role from public.profiles where id = p_profile_id;

    if v_role in ('shop', 'cook') then
        -- مفيش مستند إجباري على المحل. البطاقة اختيارية وبتدّي شارة توثيق بس.
        return array[]::text[];
    elsif v_role = 'home_goods' then
        -- بائع الحاجات من البيت بيعمل فلوس، فلازم نعرف مين هو: البطاقة بس،
        -- ومفيش أي مستند تاني (قرار main، ١٩ ديسمبر).
        return array['national_id_front'];
    elsif v_role = 'courier' then
        select vehicle_type into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        -- فاضي أو عجلة: الأساسيات بس. ما ينفعش نفترض موتوسيكل على حد ما قالش.
        if v_vehicle is null or v_vehicle = '' or v_vehicle = 'bicycle' then
            return array['personal_photo', 'national_id_front', 'national_id_back'];
        end if;
        return array['national_id_front', 'national_id_back',
                     'driving_licence_front', 'driving_licence_back',
                     'motorcycle_licence_front', 'motorcycle_licence_back',
                     'bike_plate', 'bike_front', 'bike_back', 'bike_right', 'bike_left',
                     'personal_photo'];
    else
        select vehicle_type into v_vehicle
          from public.couriers where profile_id = p_profile_id;
        if v_vehicle = 'bicycle' then
            return array['personal_photo', 'national_id_front', 'national_id_back'];
        elsif v_vehicle is not null then
            return array['national_id_front', 'national_id_back',
                         'driving_licence_front', 'driving_licence_back',
                         'motorcycle_licence_front', 'motorcycle_licence_back',
                         'bike_plate', 'bike_front', 'bike_back', 'bike_right', 'bike_left',
                         'personal_photo'];
        end if;
    end if;

    -- دور مش معروف في القايمة: fail closed — بنطلب البطاقة بدل ما نعدّيه.
    if not (v_role = any (public._known_roles())) then
        return array['national_id_front'];
    end if;

    return array[]::text[];
end;
$function$;

CREATE OR REPLACE FUNCTION public.my_review_state()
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

    if v_profile.role in ('shop', 'cook', 'home_goods') then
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

    if v_status is null and v_profile.role in ('shop', 'cook', 'home_goods', 'courier') then
        v_status := 'pending';
    end if;
    -- fail closed: أي دور مش في القايمة المعروفة بيقف على pending، مش approved.
    -- الباب ده كان مفتوح: أي دور جديد كان بيعدّي المراجعة على طول.
    if not (v_profile.role = any (public._known_roles())) then
        return jsonb_build_object(
            'role', v_profile.role,
            'status', 'pending',
            'note', 'unknown_role',
            'number_confirmed', v_profile.number_confirmed,
            'documents', '[]'::jsonb,
            'items', '[]'::jsonb,
            'needs_documents', true,
            'details_done', false,
            'missing_documents', to_jsonb(array['national_id_front']),
            'can_work', false);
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
        'needs_documents', v_profile.role in ('shop', 'cook', 'home_goods', 'courier'),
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

CREATE OR REPLACE FUNCTION public.role_can_work(p_profile_id uuid DEFAULT NULL::uuid)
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

    if not (v_profile.role = any (public._known_roles())) then
        return jsonb_build_object('can_work', false,
                                  'reasons', to_jsonb(array['unknown_role']),
                                  'trust_badges', to_jsonb(v_badges));
    end if;

    if v_profile.role in ('customer', 'ops') then
        return jsonb_build_object('can_work', true, 'reasons', '[]'::jsonb, 'trust_badges', to_jsonb(v_badges));
    end if;

    if v_profile.role = 'courier' then
        select coalesce(review_status, 'pending') into v_status from public.couriers where profile_id = v_id;
    elsif v_profile.role in ('shop', 'cook', 'home_goods') then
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
