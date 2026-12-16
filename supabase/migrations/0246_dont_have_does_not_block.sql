-- 0246: «معنديش الرخصة دي» بقى مش بيقفل المندوب.
--
-- كان الصف بيتحفظ «مرفوض» والنظام يفضل يعتبره ناقص، فالشاشة تقول «مش هتقدر
-- تتوافق من غيره» — يعني الزرار مفيدش. القرار: المستند يتشال من المطلوب،
-- والأوبس هي اللي تشوفه وتقرر (تقبله أو تطلب غيره).
--
-- الفرق المهم: صف مرفوض ومفيش عليه ملف = «معنديش» ⇒ مش بيوقف.
-- صف مرفوض وله ملف = الرفض على صورة مش مقبولة ⇒ لسه بيوقف لحد ما يترفع غيره.
create or replace function public.my_missing_documents()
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
    v_required := public._required_documents(auth.uid());
    if coalesce(array_length(v_required, 1), 0) = 0 then
        return array[]::text[];
    end if;

    select coalesce(array_agg(distinct d.kind), array[]::text[]) into v_have
      from public.documents d
     where d.profile_id = auth.uid()
       and d.kind = any(v_required)
       -- «معنديش» = مرفوض ومفيش ملف. أي حاجة تانية (بما فيها رفض على ملف
       -- مرفوع) بتفضل ناقصة.
       and not (coalesce(d.review_status, 'pending') = 'declined' and d.storage_path is not null);

    return array(select unnest(v_required) except select unnest(v_have));
end;
$function$;
