-- طلب المستند من الإدارة: لما مفيش ناقص، الرسالة تقول الحقيقة.
--
-- كان: «المراجعة محتاجة نسخة أوضح من مستنداتك» بتتبعت لحساب مفيهوش أي مستند
-- ناقص (المحل والمطبخ مالهمش مستندات مطلوبة أصلًا). طلب حاجة مش موجودة بيخلّي
-- صاحب الحساب يدوّر على مستند مالوش وجود.

CREATE OR REPLACE FUNCTION public.ops_request_document(p_kind text, p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public', 'pg_temp'
AS $function$
declare
    v_profile  uuid;
    v_required text[];
    v_missing  text[] := '{}'::text[];
    v_names    text;
    v_title    text;
    v_body     text;
    v_messages jsonb;
    v_pushed   integer := 0;
begin
    if not public.is_ops() then raise exception 'OPS_ONLY'; end if;

    if p_kind = 'shop' then
        select m.profile_id into v_profile
          from public.shops s
          join public.shop_members m on m.shop_id = s.id
         where s.id = p_id
         order by m.is_owner desc, m.created_at
         limit 1;
    elsif p_kind = 'courier' then
        select c.profile_id into v_profile from public.couriers c where c.profile_id = p_id;
    else
        raise exception 'BAD_KIND';
    end if;

    if v_profile is null then raise exception 'PROFILE_NOT_FOUND'; end if;

    v_required := public._required_documents(v_profile);

    -- ناقص = مفيش صف، أو صف مرفوض/متنازل عنه. المعلّق والمقبول موجودين.
    select coalesce(array_agg(k order by k), '{}'::text[]) into v_missing
      from unnest(coalesce(v_required, '{}'::text[])) k
     where not exists (
        select 1 from public.documents d
         where d.profile_id = v_profile
           and d.kind = k
           and d.review_status in ('pending', 'approved')
     );

    select coalesce(string_agg(public._doc_label_ar(k), ' · ' order by k), '')
      into v_names
      from unnest(v_missing) k;

    if array_length(v_missing, 1) is null or array_length(v_missing, 1) = 0 then
        -- مفيش ناقص: ما نطلبش من حد حاجة مش موجودة. الطلب الكاذب بيخلّي الناس
        -- تدوّر على مستند مالوش وجود، وده أسوأ من إننا ما نبعتش.
        v_title := 'مفيش مستند ناقص عندك';
        v_body  := 'كل المستندات المطلوبة موجودة عندك. لو احتجنا حاجة تانية هنقولك.';
    else
        v_title := 'ناقصك مستند في المراجعة';
        v_body  := format('ناقصك: %s. ارفعها من التطبيق عشان نكمّل المراجعة.', v_names);
    end if;

    select jsonb_agg(jsonb_build_object(
               'to', t.token,
               'title', v_title,
               'body', v_body,
               'sound', 'default',
               'priority', 'high',
               'channelId', 'orders',
               'data', jsonb_build_object('kind', p_kind, 'id', p_id)))
      into v_messages
      from public.push_tokens t
     where t.profile_id = v_profile
       and t.token like 'Expo%';

    if v_messages is not null then
        v_pushed := jsonb_array_length(v_messages);
        begin
            perform net.http_post(
                url := 'https://exp.host/--/api/v2/push/send',
                headers := jsonb_build_object('Content-Type', 'application/json', 'Accept', 'application/json'),
                body := v_messages,
                timeout_milliseconds := 5000
            );
        exception
            when others then
                -- إشعار ما يفشلش طلب أوبس. العدد اللي رجع هو الحقيقة.
                null;
        end;
    end if;

    return jsonb_build_object(
        'ok', true,
        'profile_id', v_profile,
        'missing', to_jsonb(v_missing),
        'missing_labels', v_names,
        'pushed', v_pushed
    );
end
$function$

