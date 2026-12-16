-- 0170 (مطبّقة): المستند اللي المندوب قال «معنديش» عليه كان بيتخزن كأنه مرفوع:
-- storage_path = 'declined' وreview_status = 'pending'. النتيجة سلسلة كاملة:
--   * بوابة الموافقة (_recompute_review) بتعدّ الأصناف المطلوبة الخمسة، فالمندوب
--     اللي قال معنديش رخصة عمره ما يوصل approved إلا لو الإدارة قبلت صفين مفيهمش ملف.
--   * بلوك «ناقص» (my_missing_documents) بيعد الصف موجود، فبيقول ناقص تأكيد الرقم بس.
--   * الإدارة بتشوف صفوف pending على مستندات مش موجودة، ومفيش ملف يتفتح.
--
-- الإصلاح: الرفض يبقى حالة ليها اسمها، مش رفع وهمي. ومصدر واحد للأصناف المطلوبة
-- (_required_documents) يقراه الاتنين، عشان مايختلفوش تاني.

-- 1) حالة جديدة للرفض
alter table public.documents drop constraint if exists documents_review_status_check;
alter table public.documents add constraint documents_review_status_check
    check (review_status = any (array['pending'::text, 'approved'::text, 'rejected'::text, 'declined'::text]));

-- 1.5) المسار لازم يقبل null. العمود كان not null، فالرفض كان لازم يتخزن كمسار
-- وهمي من الأول. من غير السطر ده كل كتابة رفض بترمي not-null violation.
alter table public.documents alter column storage_path drop not null;

-- 1.6) الصفوف القديمة اللي اتكتبت بمسار 'declined' وحالة pending بتتحول لنفس الحالة
-- الجديدة، وإلا البوابة تفضل واقفة لكل مندوب في الطابور.
update public.documents
   set storage_path = null, review_status = 'declined'
 where storage_path = 'declined' and coalesce(review_status, 'pending') = 'pending';

-- 2) الحفظ: مسار فاضي أو 'declined' = رفض، بيتخزن بمسار null وحالة declined.
--    أي مسار حقيقي بيفضل زي ما هو: مسار + pending.
create or replace function public.save_my_document(p_kind text, p_path text)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $function$
declare
    v_uid      uuid := auth.uid();
    v_path     text := nullif(btrim(coalesce(p_path, '')), '');
    v_declined boolean := v_path is null or v_path = 'declined';
begin
    if v_uid is null then raise exception 'NOT_SIGNED_IN'; end if;
    if p_kind is null or btrim(p_kind) = '' then raise exception 'KIND_REQUIRED'; end if;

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
end;
$function$;

revoke all on function public.save_my_document(text, text) from public;
revoke all on function public.save_my_document(text, text) from anon;
grant execute on function public.save_my_document(text, text) to authenticated;

-- 3) «ناقص» و«البوابة» يقراوا نفس المعنى: الرفض مش إجابة على صنف مطلوب.
--    (الصف موجود لكن مفيش ملف، فالمندوب لسه ناقصه المستند فعلاً.)
create or replace function public.my_missing_documents()
returns text[]
language plpgsql
stable security definer
set search_path = public
as $function$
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
       and d.kind = any(v_required)
       and coalesce(d.review_status, 'pending') <> 'declined';

    return array(select unnest(v_required) except select unnest(v_have));
end;
$function$;

-- 4) نفس المعنى على شاشة المندوب: الرفض مش «مرفوع».
--    (my_review_state بترجع صفوف المستندات؛ الشاشة بتقرا الحالة، فمفيش تغيير هنا.)

-- ملاحظة: _required_documents هي المصدر الوحيد للأصناف المطلوبة. لو المنتج قرر
-- إن رخصة الموتوسيكل اختيارية، التغيير بيبقى سطر واحد جواها ومش محتاج أي حاجة تانية.
