-- ---------- ١٢. التسجيل على مراحل ----------
-- The account is created at step 1. Steps 2 and 3 save against that account, so
-- someone who closes the app comes back to the step they stopped on. Nothing is
-- under review until they submit at the last step.

alter table public.shops add column if not exists details_at timestamptz;
alter table public.shops add column if not exists submitted_at timestamptz;
alter table public.couriers add column if not exists details_at timestamptz;
alter table public.couriers add column if not exists submitted_at timestamptz;

-- Which documents this account still has to send. A declared-missing licence
-- counts as answered, the same rule the ops card uses.
create or replace function public.my_missing_documents()
returns text[]
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_role text;
    v_vehicle text;
    v_required text[];
    v_have text[];
begin
    select role into v_role from public.profiles where id = auth.uid();

    if v_role = 'shop' then
        v_required := array['owner_id', 'shop_permit'];
    elsif v_role = 'courier' then
        select coalesce(vehicle_type, 'motorcycle') into v_vehicle
          from public.couriers where profile_id = auth.uid();
        if v_vehicle = 'bicycle' then
            v_required := array['personal_photo', 'national_id_front', 'national_id_back'];
        else
            v_required := array['personal_photo', 'national_id_front', 'national_id_back',
                                'motorcycle_licence', 'driving_licence'];
        end if;
    else
        return array[]::text[];
    end if;

    select coalesce(array_agg(distinct d.kind), array[]::text[]) into v_have
      from public.documents d
     where d.profile_id = auth.uid()
       and d.kind = any(v_required);

    return array(select unnest(v_required) except select unnest(v_have));
end $$;

grant execute on function public.my_missing_documents() to authenticated;

-- Submitting is the only way into the review queue.
create or replace function public.submit_my_application()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
    v_role text;
    v_details timestamptz;
    v_missing text[];
begin
    select role into v_role from public.profiles where id = auth.uid();

    if v_role = 'shop' then
        select details_at into v_details
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = auth.uid())
         order by created_at limit 1;
    elsif v_role = 'courier' then
        select details_at into v_details
          from public.couriers where profile_id = auth.uid();
    else
        return jsonb_build_object('ok', false, 'reason', 'NOT_APPLICABLE');
    end if;

    v_missing := public.my_missing_documents();

    if v_details is null then
        return jsonb_build_object('ok', false, 'reason', 'DETAILS_MISSING', 'missing', to_jsonb(v_missing));
    end if;
    if array_length(v_missing, 1) is not null then
        return jsonb_build_object('ok', false, 'reason', 'DOCUMENTS_MISSING', 'missing', to_jsonb(v_missing));
    end if;

    if v_role = 'shop' then
        update public.shops set submitted_at = now()
         where id in (select shop_id from public.shop_members where profile_id = auth.uid())
           and submitted_at is null;
    else
        update public.couriers set submitted_at = now()
         where profile_id = auth.uid() and submitted_at is null;
    end if;

    return jsonb_build_object('ok', true);
end $$;

grant execute on function public.submit_my_application() to authenticated;

-- The review state now says whether the person has submitted at all.
create or replace function public.my_review_state()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
    v_profile public.profiles;
    v_status text := 'approved';
    v_note text;
    v_docs jsonb := '[]'::jsonb;
    v_details timestamptz;
    v_submitted timestamptz;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none');
    end if;

    if v_profile.role = 'shop' then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.shops
         where id in (select shop_id from public.shop_members where profile_id = v_profile.id)
         order by created_at limit 1;
    elsif v_profile.role = 'courier' then
        select coalesce(review_status, 'pending'), review_note, details_at, submitted_at
          into v_status, v_note, v_details, v_submitted
          from public.couriers where profile_id = v_profile.id;
    end if;

    v_status := coalesce(v_status, 'approved');

    select coalesce(jsonb_agg(jsonb_build_object('kind', kind, 'status', review_status, 'path', storage_path)), '[]'::jsonb)
      into v_docs
      from public.documents where profile_id = v_profile.id;

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'needs_documents', v_profile.role in ('shop', 'courier'),
        'details_done', v_details is not null,
        'submitted', v_submitted is not null,
        'missing_documents', to_jsonb(public.my_missing_documents()),
        'can_work', (v_profile.role in ('customer', 'ops'))
                    or (v_status = 'approved' and v_profile.number_confirmed)
    );
end $$;

grant execute on function public.my_review_state() to authenticated;

notify pgrst, 'reload schema';
