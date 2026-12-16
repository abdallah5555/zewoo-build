-- طابور المراجعة كان بيوري بس الحسابات اللي لسه مااتوافقتش. مندوب متوافق عليه
-- بيرفع مستنده بعد كده، ومحدش كان بيشوفه. دلوقتي الحساب المتوافق بيظهر في
-- الطابور طول ما فيه مستند مستني قرار.
create or replace function public.ops_review_queue()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_result jsonb;
begin
    if not public.is_ops() then
        raise exception 'NOT_OPS';
    end if;

    select jsonb_build_object(
        'shops', coalesce((
            select jsonb_agg(row_to_json(x) order by x.created_at)
            from (
                select s.id, s.name, s.category, s.review_status, s.review_note, s.created_at,
                       s.phone, s.address_text, s.wallet_number,
                       p.id as profile_id, p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.shops s
                  join public.shop_members m on m.shop_id = s.id
                  join public.profiles p on p.id = m.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where s.review_status <> 'approved'
                    or exists (select 1 from public.documents d
                                where d.profile_id = p.id
                                  and d.review_status = 'pending'
                                  and d.storage_path <> 'declined')
            ) x
        ), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(row_to_json(y) order by y.created_at)
            from (
                select c.profile_id, c.vehicle_type, c.vehicle_model, c.review_status, c.review_note, c.created_at,
                       p.full_name, p.phone as owner_phone, p.number_confirmed,
                       p.number_proven_by, p.number_confirmed_at,
                       cb.full_name as confirmed_by_name,
                       public._required_documents(p.id) as required,
                       (select coalesce(jsonb_agg(jsonb_build_object(
                                   'id', d.id, 'kind', d.kind, 'status', d.review_status,
                                   'path', d.storage_path, 'note', d.review_note,
                                   'uploaded_at', d.uploaded_at) order by d.kind), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.couriers c
                  join public.profiles p on p.id = c.profile_id
                  left join public.profiles cb on cb.id = p.number_confirmed_by
                 where c.review_status <> 'approved'
                    or exists (select 1 from public.documents d
                                where d.profile_id = p.id
                                  and d.review_status = 'pending'
                                  and d.storage_path <> 'declined')
            ) y
        ), '[]'::jsonb),
        'resets', coalesce((
            select jsonb_agg(row_to_json(g) order by g.latest desc)
            from (
                select phone, count(*) as count, max(created_at) as latest, max(note) as note
                  from public.password_reset_requests
                 where status = 'open'
                 group by phone
            ) g
        ), '[]'::jsonb)
    ) into v_result;

    return v_result;
end;
$$;

grant execute on function public.ops_review_queue() to authenticated;
