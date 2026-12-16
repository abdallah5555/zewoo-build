-- 0194: مستندات طلب المندوب لازم ترجع بالـid، وإلا «اقبل المستند ده» مش بتعمل حاجة.
--
-- ops_courier_applications كانت بترجّع كل مستند بـkind وstatus وpath وnote
-- وuploaded_at — من غير id. والشاشة بتنادي ops_set_document_review(doc.id)
-- بقيمة undefined، فالنداء بيروح فاضي وما بيكتبش حاجة، والمستند بيفضل
-- «مستني المراجعة» مهما اتداس. وطالما المستندات مش مقبولة، زرار «وافق» على
-- الطلب نفسه بيفضل مخفي. يعني مندوب حقيقي ما كانش هيتقبل أبدًا.
--
-- الإصلاح: id في كل مستند. مفيش تغيير في الشكل التاني.

create or replace function public.ops_courier_applications()
returns jsonb
language plpgsql
stable security definer
set search_path to 'public'
as $function$
declare
    v_result jsonb;
begin
    if not public.is_ops() then raise exception 'NOT_OPS'; end if;

    select coalesce(jsonb_agg(row_to_json(x) order by x.submitted_at desc nulls last), '[]'::jsonb)
      into v_result
      from (
        select a.id, a.profile_id, a.vehicle_type, a.area, a.status, a.note,
               a.created_at, a.submitted_at, a.decided_at,
               p.full_name, p.phone, p.number_confirmed,
               public._required_documents(a.profile_id) as required,
               (select coalesce(jsonb_agg(jsonb_build_object(
                            'id', d.id,
                            'kind', d.kind, 'status', d.review_status,
                            'path', d.storage_path, 'note', d.review_note,
                            'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                  from public.documents d where d.profile_id = a.profile_id) as documents
          from public.courier_applications a
          join public.profiles p on p.id = a.profile_id
         where a.status <> 'draft'
      ) x;

    return v_result;
end $function$;
