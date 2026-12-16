-- 0229: المحل ما يفتحش قبل ما الرقم يتأكد، و«اطلب المستند» بقى له فعل في الداتا.
--
-- قراره بالحرف: «صوره البطاقه وصوره المحل وتأكيد الرقم قبل ميقدر يشتغل بس».
-- المستندات كانت متغطية (الأوردر بيرفض محل مش approved)، والرقم كان معلومة على
-- كارت الأوبس وبس: مفيش حاجة في الداتا بتمنع محل رقمه مش متأكد من إنه يفتح
-- ويستقبل أوردرات. يعني الأوبس تقدر توافق (وده الصح، الموافقة على الورق) والمحل
-- يشتغل من غير رقم متأكد (وده الغلط). الفرق بين الاتنين هو اللي بيتقفل هنا:
-- الموافقة تفضل مسموحة، والفتح هو اللي بيتقفل.
--
-- وبعدين: كارت الأوبس كان بيوصل لطريق مسدود — حساب مستنده ناقص مالوش غير زرار
-- واحد (تأكيد الرقم)، ومفيش رفض ومفيش طريقة تطلب المستند. ops_request_document
-- بتخلي «اطلب المستند» فعل حقيقي: بتبعت إشعار لصاحب المحل/المندوب باللي ناقص.

-- ---------------------------------------------------------------------------
-- ١) بوابة الفتح: is_open من false لـ true بيتطلب رقم صاحب المحل متأكد.
--    الشرط على «التحول» مش على الحالة: محل مفتوح بالفعل ما بيتقفلش لوحده لما
--    حد يعدّل اسمه، والصفوف القديمة (بيانات التجربة) بتفضل زي ما هي.
--    أي كتابة من غير مستخدم (service_role، هجرة، كرون) بتعدّي زي ما هي.
-- ---------------------------------------------------------------------------
create or replace function public._shop_open_guard()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_owner_id  uuid;
    v_confirmed boolean;
begin
    if new.is_open is distinct from old.is_open then
        -- قبل كده كان بيرفض هنا لو فيه أوردر شغال (SHOP_HAS_LIVE_ORDER).
        -- القرار: الأوردر المقبول بيكمل لحد آخره، والوقوف بيوقف الطلبات
        -- الجديدة بس، فمفيش سبب يمنع صاحب المحل من إنه يوقف الاستقبال.
        new.open_changed_at := now();
    end if;

    -- الفتح بس هو اللي بيتقفل. القفل دايمًا مسموح: اللي عايز يقفل لازم يقدر.
    if new.is_open and old.is_open is not true and auth.uid() is not null then
        select m.profile_id, p.number_confirmed
          into v_owner_id, v_confirmed
          from public.shop_members m
          join public.profiles p on p.id = m.profile_id
         where m.shop_id = new.id
           and m.is_owner
         order by m.created_at
         limit 1;

        -- محل من غير صاحب مسجّل: مفيش رقم يتأكد، فمفيش حاجة نمنعها.
        if found and v_confirmed is not true then
            raise exception using
                message = 'NUMBER_NOT_CONFIRMED_FOR_OPEN',
                detail  = format('shop=%s owner=%s', new.id, v_owner_id),
                hint    = 'رقم صاحب المحل مش متأكد. أكّد الرقم من كارت المراجعة، وبعدها المحل يقدر يفتح.';
        end if;
    end if;

    return new;
end
$function$;

comment on function public._shop_open_guard() is
    'فتح المحل بيتطلب رقم صاحب المحل متأكد (قراره: المستندات والرقم قبل ما يشتغل). القفل دايمًا مسموح.';

-- ---------------------------------------------------------------------------
-- ٢) شيل تأكيد الرقم بيقفل المحل. لو التأكيد اتشال والمحل فاتح، معناه بيشتغل
--    برقم مش متأكد — وده بالظبط اللي البوابة فوق بتمنعه. القفل هنا صريح عشان
--    الشاشة تقول السبب، مش تسيب المحل فاتح لحد ما حد يفتكر.
-- ---------------------------------------------------------------------------
create or replace function public.ops_confirm_number(p_profile_id uuid, p_confirmed boolean)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;
    if p_confirmed is null then
        raise exception 'BAD_STATUS';
    end if;

    update public.profiles
       set number_confirmed    = p_confirmed,
           number_confirmed_by = case when p_confirmed then auth.uid() else null end,
           number_confirmed_at = case when p_confirmed then now() else null end,
           updated_at          = now()
     where id = p_profile_id;

    if not found then
        raise exception 'PROFILE_NOT_FOUND';
    end if;

    if not p_confirmed then
        update public.shops s
           set is_open = false, updated_at = now()
         where s.is_open
           and s.id in (select m.shop_id from public.shop_members m where m.profile_id = p_profile_id);
    end if;
end
$function$;

-- ---------------------------------------------------------------------------
-- ٣) أسماء المستندات بالعربي في الداتا، عشان الإشعار يقول «ناقصك إيه» بالاسم
--    مش بالكود. نفس الأسامي اللي في التطبيق (src/lib/review.ts).
-- ---------------------------------------------------------------------------
create or replace function public._doc_label_ar(p_kind text)
returns text
language sql
immutable
as $function$
    select case p_kind
        when 'owner_id'               then 'بطاقة صاحب المحل'
        when 'shop_permit'            then 'رخصة المحل'
        when 'shopfront'              then 'واجهة المحل'
        when 'national_id_front'      then 'البطاقة (الوش)'
        when 'national_id_back'       then 'البطاقة (الضهر)'
        when 'driving_licence_front'  then 'رخصة القيادة (الوش)'
        when 'driving_licence_back'   then 'رخصة القيادة (الضهر)'
        when 'driving_licence'        then 'رخصة القيادة'
        when 'motorcycle_licence_front' then 'رخصة الموتوسيكل (الوش)'
        when 'motorcycle_licence_back'  then 'رخصة الموتوسيكل (الضهر)'
        when 'motorcycle_licence'     then 'رخصة الموتوسيكل'
        when 'bike_plate'             then 'لوحة الموتوسيكل'
        when 'bike_front'             then 'الموتوسيكل من قدام'
        when 'bike_back'              then 'الموتوسيكل من ورا'
        when 'bike_right'             then 'الموتوسيكل من اليمين'
        when 'bike_left'              then 'الموتوسيكل من الشمال'
        when 'personal_photo'         then 'صورة شخصية'
        else p_kind
    end
$function$;

-- ---------------------------------------------------------------------------
-- ٤) اطلب المستند: بتحسب الناقص من نفس قايمة _required_documents، وبتبعت
--    إشعار لصاحب الحساب. لو مفيش مستند ناقص، بتطلب نسخة أوضح — الزرار يفضل
--    معنى في كل حالة، ومش زرار ميت.
--    بترجع pushed: عدد الأجهزة اللي الإشعار اتبعتلها. صفر معناه مفيش تليفون
--    مسجّل، والشاشة لازم تقول ده للأوبس بدل ما تقول «تم».
-- ---------------------------------------------------------------------------
create or replace function public.ops_request_document(p_kind text, p_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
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
        v_title := 'المراجعة محتاجة حاجة منك';
        v_body  := 'المراجعة محتاجة نسخة أوضح من مستنداتك. ارفعها من التطبيق عشان نكمّل.';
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
$function$;

grant execute on function public.ops_request_document(text, uuid) to authenticated;
