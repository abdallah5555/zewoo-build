-- ---------- ١١. طلبات استرجاع كلمة السر: كارت واحد لكل رقم ----------
-- A person who asks twice still wants one reset, so the queue shows one card per
-- number with the number of requests on it, and خلصت closes all of them at once.

-- QA rows from the screenshot runs, so the queue starts clean.
delete from public.password_reset_requests where phone = '+201122334455';

create or replace function public.ops_resolve_resets(p_phone text)
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
    v_count integer;
begin
    if not public.is_ops() then
        raise exception 'OPS_ONLY';
    end if;
    update public.password_reset_requests
       set status = 'done', handled_at = now(), handled_by = auth.uid()
     where status = 'open' and phone = p_phone;
    get diagnostics v_count = row_count;
    return v_count;
end $$;

grant execute on function public.ops_resolve_resets(text) to authenticated;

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
                       (select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'status', d.review_status, 'path', d.storage_path)), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.shops s
                  join public.shop_members m on m.shop_id = s.id
                  join public.profiles p on p.id = m.profile_id
                 where s.review_status <> 'approved'
            ) x
        ), '[]'::jsonb),
        'couriers', coalesce((
            select jsonb_agg(row_to_json(y) order by y.created_at)
            from (
                select c.profile_id, c.vehicle_type, c.vehicle_model, c.review_status, c.review_note, c.created_at,
                       p.full_name, p.phone as owner_phone, p.number_confirmed,
                       (select coalesce(jsonb_agg(jsonb_build_object('kind', d.kind, 'status', d.review_status, 'path', d.storage_path)), '[]'::jsonb)
                          from public.documents d where d.profile_id = p.id) as documents
                  from public.couriers c
                  join public.profiles p on p.id = c.profile_id
                 where c.review_status <> 'approved'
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
