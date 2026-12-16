-- 0215: «الخطوة ٢ خلصت» تتقرا من البيانات، مش من علم بيتكتب آخر خطوة.
--
-- العلم details_at بيتكتب في آخر الحفظ بعد رفع اللوجو، فأي فشل في النص بيسيب
-- المحل ببياناته كاملة وعلمه فاضي، والمعالج بيرجّعه لنفس الخطوة للأبد. عشر
-- محلات عندها اسم وعنوان وتصنيف و details_at فاضي، وواحدة منهم كانت بتلف.
--
-- الشرط الجديد: العلم مكتوب، أو الحقول التلاتة موجودة. ده مش تخفيف — الصف اللي
-- فيه اسم وعنوان وتصنيف عمل الخطوة ٢ فعلاً.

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
    -- الحقول اللي بتقول إن الخطوة ٢ اتعملت فعلاً، مستقلة عن العلم.
    v_name      text;
    v_address   text;
    v_category  text;
    v_submitted timestamptz;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none');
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

    -- حساب لسه ما عملش صفه (مطبخ/محل/مندوب) مش «مقبول» — هو فاضي.
    -- قبل كده الافتراضي كان 'approved'، فطبّاخة لسه ما عملتش مطبخ بتقرا
    -- «حسابك مقبول» وهي مش موجودة أصلاً.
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

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'items', v_items,
        'needs_documents', v_profile.role in ('shop', 'cook', 'courier'),
        -- الخطوة ٢ خلصت لو العلم مكتوب، أو لو الحقول نفسها موجودة. العلم بيتكتب
        -- آخر خطوة في الحفظ، فحفظ فشل في النص (رفع اللوجو مثلاً) كان بيخلي
        -- المحل ببياناته وعلمه فاضي، فيرجع لنفس الخطوة للأبد. الصف اللي فيه
        -- اسم وعنوان وتصنيف عمل الخطوة ٢، مش محتاج تصديق علم.
        'details_done', v_details is not null
            or (coalesce(btrim(v_name), '') <> ''
                and coalesce(btrim(v_address), '') <> ''
                and coalesce(btrim(v_category), '') <> ''),
        'submitted', v_submitted is not null,
        'missing_documents', to_jsonb(public.my_missing_documents()),
        'can_work', (v_profile.role in ('customer', 'ops'))
                    or (v_status = 'approved' and v_profile.number_confirmed)
    );
end $function$
