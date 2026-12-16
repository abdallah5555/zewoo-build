-- 0184: حالة المراجعة مش حاجة الكلاينت بيكتبها.
--
-- 0183 قفل العنوان، لكن ساب الباب اللي بيودّي للمراجعة نفسها: صاحب المحل كان
-- يقدر يعمل insert أو update على صف محله بـreview_status='approved' من غير أي
-- مستند. والأسوأ من كده: documents نفسها مفتوحة — الجدول عنده policy
-- documents_own_update لصاحب المستند، فالتاجر أو المندوب يقدر يعلّم مستنده
-- 'approved' بنفسه، و_recompute_review بعد كده بتقرا المستند وتقول آه معتمد.
-- يعني بوابة المراجعة كانت بتقبل شهادة الشاهد نفسه.
--
-- الفكرة: أي كتابة على حالة المراجعة لازم تيجي من مسار داخلي (دالة definer
-- بتشتغل لصاحب الحساب) أو من الأوبس. المسار الداخلي بيعلّم نفسه بمفتاح في
-- الجلسة اسمه delivery.review_write، والمفتاح ده مش قابل للتزوير من الكلاينت:
-- مفيش أي دالة مكشوفة بتاخد اسم المفتاح كباراميتر (اتأكدنا: switch_my_role
-- وwa_confirm بس هما اللي بينادوا set_config، وكل واحد بمفتاح ثابت جواه).
--
-- المسار اللي لازم يفضل شغال زي ما هو: رفع مستند ← ops_set_document_review
-- بترفض/تقبل ← _recompute_review بتحسب حالة الحساب. التريجر بيقف في الطريق
-- بتاع الكلاينت بس.

-- ١) _recompute_review: نفس الجسم، بس بتعلّم إن الكتابة جاية من الفحص.
create or replace function public._recompute_review(p_profile_id uuid)
returns text
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_role     text;
    v_required text[];
    v_total    integer;
    v_approved integer;
    v_rejected integer;
    v_status   text;
    v_current  text;
begin
    -- الكتابة الجاية من هنا داخلية: بتغيّر review_status بعد ما تقرا المستندات.
    perform set_config('delivery.review_write', 'on', true);

    select role into v_role from public.profiles where id = p_profile_id;
    v_required := public._required_documents(p_profile_id);
    v_total := coalesce(array_length(v_required, 1), 0);
    if v_total = 0 then
        perform set_config('delivery.review_write', 'off', true);
        return null;
    end if;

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
    if v_role in ('shop', 'cook') then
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

    if v_role in ('shop', 'cook') then
        update public.shops set review_status = v_status, updated_at = now()
         where id in (select shop_id from public.shop_members where profile_id = p_profile_id);
    elsif v_role = 'courier' then
        update public.couriers set review_status = v_status
         where profile_id = p_profile_id;
    end if;

    perform set_config('delivery.review_write', 'off', true);
    return v_status;
end $function$;

-- ٢) save_my_document: نفس الجسم، بس بتعلّم قبل ما تكتب المستند.
create or replace function public.save_my_document(p_kind text, p_path text)
returns void
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_uid      uuid := auth.uid();
    v_path     text := nullif(btrim(coalesce(p_path, '')), '');
    v_declined boolean := v_path is null or v_path = 'declined';
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    if p_kind is null or btrim(p_kind) = '' then raise exception 'KIND_REQUIRED'; end if;

    perform set_config('delivery.review_write', 'on', true);

    insert into public.documents (profile_id, kind, storage_path, review_status, uploaded_at)
    values (v_uid, p_kind, case when v_declined then null else v_path end,
            case when v_declined then 'declined' else 'pending' end, now())
    on conflict (profile_id, kind) do update
       set storage_path  = case when v_declined then null else v_path end,
           review_status = case when v_declined then 'declined' else 'pending' end,
           review_note   = null,
           reviewed_at   = null,
           reviewed_by   = null,
           uploaded_at   = now();

    -- نفس اللي الدالة القديمة كانت بتعمله: حالة الحساب تتحسب بعد أي حفظ.
    perform public._recompute_review(v_uid);

    perform set_config('delivery.review_write', 'off', true);
end;
$function$;

-- ٣) حارس صف المحل: الحالة بتتغيّر من الأوبس أو من الفحص، مش من صاحب المحل.
create or replace function public._shops_review_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_caller uuid := auth.uid();
    v_flag   text := current_setting('delivery.review_write', true);
begin
    -- الخدمة والهجرات والكرون (مفيش مستخدم) والأوبس والمسار الداخلي: بيعدّوا.
    if v_caller is null or public.is_ops() or coalesce(v_flag, '') = 'on' then
        return new;
    end if;

    if tg_op = 'INSERT' then
        -- أي محل جديد من مستخدم عادي بيبدأ pending، حتى لو الكلاينت بعت approved.
        new.review_status := 'pending';
        return new;
    end if;

    if new.review_status is distinct from old.review_status then
        raise exception using
            message = 'REVIEW_STATUS_OPS_ONLY',
            detail  = 'حالة المراجعة بتتغيّر من الإدارة أو من فحص المستندات، مش من صاحب المحل.';
    end if;

    return new;
end $function$;

drop trigger if exists shops_review_guard on public.shops;
create trigger shops_review_guard
    before insert or update on public.shops
    for each row execute function public._shops_review_guard();

-- ٤) حارس المستند: الملف وحالته بيتغيّروا من مسار الرفع أو من الإدارة.
create or replace function public._documents_review_guard()
returns trigger
language plpgsql
security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v_caller uuid := auth.uid();
    v_flag   text := current_setting('delivery.review_write', true);
begin
    if v_caller is null or public.is_ops() or coalesce(v_flag, '') = 'on' then
        return new;
    end if;

    if tg_op = 'INSERT' then
        new.review_status := 'pending';
        new.review_note   := null;
        new.reviewed_at   := null;
        new.reviewed_by   := null;
        return new;
    end if;

    if new.review_status is distinct from old.review_status
       or new.storage_path is distinct from old.storage_path
       or new.review_note  is distinct from old.review_note
       or new.reviewed_at  is distinct from old.reviewed_at
       or new.reviewed_by  is distinct from old.reviewed_by then
        raise exception using
            message = 'DOCUMENT_REVIEW_OPS_ONLY',
            detail  = 'ملف المستند وحالته بيتغيّروا من مسار الرفع أو من الإدارة، مش بتعديل مباشر.';
    end if;

    return new;
end $function$;

drop trigger if exists documents_review_guard on public.documents;
create trigger documents_review_guard
    before insert or update on public.documents
    for each row execute function public._documents_review_guard();

-- ٥) فحص أن التريجرين موجودين فعلاً بعد الهجرة.
do $$
begin
    if not exists (select 1 from pg_trigger where tgrelid = 'public.shops'::regclass
                    and tgname = 'shops_review_guard' and not tgisinternal) then
        raise exception '0184: shops_review_guard مش موجود';
    end if;
    if not exists (select 1 from pg_trigger where tgrelid = 'public.documents'::regclass
                    and tgname = 'documents_review_guard' and not tgisinternal) then
        raise exception '0184: documents_review_guard مش موجود';
    end if;
end $$;
