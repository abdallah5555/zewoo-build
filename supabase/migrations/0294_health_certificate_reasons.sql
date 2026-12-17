-- 0294 — الشهادة الصحية: سبب في role_can_work، وحالتها في my_review_state، وقايمة للأوبس.
-- الإيقاف بيمنع استقبال أوردرات جديدة بس (الحارس في 0293 جوه _order_quote).
-- الصفحة بتفضل ظاهرة، والأوردرات الشغالة بتكمّل، والسبب ده بيوصل للتطبيق عشان
-- يعرض كارت تحذير لصاحبة المطبخ قبل المهلة وبادج للأوبس.

begin;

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
            v_reasons := array_append(v_reasons, 'health_certificate_expired');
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
            when coalesce(v_work -> 'reasons', '[]'::jsonb) ? 'health_certificate_expired' then 'health'
            when coalesce(array_length(v_missing, 1), 0) > 0 then 'documents'
            else 'unknown'
          end
    );
end $function$;

-- قايمة الأوبس: كل مطبخ بيتي وحالة شهادته. قراية بس.
create or replace function public.ops_health_certificates()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_rows jsonb;
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;

    select coalesce(jsonb_agg(jsonb_build_object(
                'shop_id', s.id,
                'name', s.name,
                'phone', s.phone,
                'review_status', s.review_status,
                'grace_ends_on', s.health_grace_ends_on,
                'days_left', case when s.health_grace_ends_on is null then null
                                  else s.health_grace_ends_on - current_date end,
                'health', public.shop_health_certificate(s.id)) order by
                case when s.health_grace_ends_on is null then 1 else 0 end,
                s.health_grace_ends_on), '[]'::jsonb)
      into v_rows
      from public.shops s
     where s.seller_kind = 'home_kitchen';

    return v_rows;
end
$function$;

commit;
