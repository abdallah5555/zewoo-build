-- 0284: الرقم اللي مش متأكد ما يبقاش طريق مسدود.
-- العيب: مندوب مستنداته ١٢/١٢ وreview_status=approved بيفضل واقف على شاشة
-- المستندات، لأن `can_work` بيشترط `number_confirmed`. وكارته بتختفي من /ops
-- بعد الموافقة، وقايمة `ops_unverified_numbers` كانت بتجيب **العملاء بس**،
-- فمكانش فيه أي مكان الإدارة تدوس فيه «أكد الرقم».
-- هنا: (١) القايمة بقت تشمل المناديب والمحلات والمطابخ، و(٢) حالة الحساب
-- بترجّع سبب الوقوف بالاسم عشان الشاشة تقول السبب والحل.

drop function if exists public.ops_unverified_numbers();

create or replace function public.ops_unverified_numbers()
returns table (
  profile_id uuid,
  full_name text,
  phone text,
  role text,
  review_status text,
  signed_up_at timestamptz,
  active_orders bigint,
  last_order_at timestamptz
)
language plpgsql
stable
security definer
set search_path to 'public'
as $function$
begin
    if not public.is_ops() then raise exception 'NOT_ALLOWED'; end if;
    return query
        select p.id,
               p.full_name,
               p.phone,
               p.role,
               case
                 when p.role = 'courier' then (select c.review_status from public.couriers c where c.profile_id = p.id)
                 when p.role in ('shop', 'cook') then (
                    select s.review_status from public.shops s
                     join public.shop_members m on m.shop_id = s.id
                    where m.profile_id = p.id order by s.created_at limit 1)
                 else null
               end as review_status,
               p.created_at,
               (select count(*) from public.orders o
                 where o.customer_id = p.id
                   and o.status in ('placed', 'confirmed', 'ready', 'assigned', 'picking_up', 'delivering')),
               (select max(o.created_at) from public.orders o where o.customer_id = p.id)
          from public.profiles p
         where coalesce(p.number_confirmed, false) = false
           and p.role in ('customer', 'courier', 'shop', 'cook')
         -- اللي واخد موافقة ومش قادر يشتغل الأول: ده اللي بيوقف شغل حقيقي.
         order by (case when p.role = 'courier' then (select c.review_status from public.couriers c where c.profile_id = p.id)
                        when p.role in ('shop','cook') then (select s.review_status from public.shops s join public.shop_members m on m.shop_id = s.id where m.profile_id = p.id order by s.created_at limit 1)
                   end = 'approved') desc nulls last,
                  case p.role when 'courier' then 0 when 'shop' then 1 when 'cook' then 2 else 3 end,
                  p.created_at desc
         limit 300;
end $function$;

-- سبب الوقوف بالاسم: الشاشة بتقول «رقمك محتاج تأكيد» بدل «المستندات كاملة».
create or replace function public.my_review_state()
returns jsonb
language plpgsql
stable
security definer
set search_path TO 'public'
as $function$
declare
    v_profile   public.profiles;
    v_status    text := 'approved';
    v_note      text;
    v_docs      jsonb := '[]'::jsonb;
    v_items     jsonb := '[]'::jsonb;
    v_details   timestamptz;
    v_name      text;
    v_address   text;
    v_category  text;
    v_submitted timestamptz;
    v_missing   text[];
    v_can_work  boolean;
begin
    select * into v_profile from public.profiles where id = auth.uid();
    if v_profile.id is null then
        return jsonb_build_object('can_work', false, 'status', 'none', 'blocked_reason', 'not_signed_in');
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

    v_missing := public.my_missing_documents();
    v_can_work := (v_profile.role in ('customer', 'ops'))
                  or (v_status = 'approved' and v_profile.number_confirmed);

    return jsonb_build_object(
        'role', v_profile.role,
        'status', v_status,
        'note', v_note,
        'number_confirmed', v_profile.number_confirmed,
        'documents', v_docs,
        'items', v_items,
        'needs_documents', v_profile.role in ('shop', 'cook', 'courier'),
        'details_done', v_details is not null
            or (coalesce(btrim(v_name), '') <> ''
                and coalesce(btrim(v_address), '') <> ''
                and coalesce(btrim(v_category), '') <> ''),
        'submitted', v_submitted is not null,
        'missing_documents', to_jsonb(v_missing),
        'can_work', v_can_work,
        -- السبب الأول اللي واقف في الطريق، بالترتيب: المستندات، بعدين الرقم.
        'blocked_reason', case
            when v_can_work then null
            when v_status <> 'approved' then 'review'
            when coalesce(array_length(v_missing, 1), 0) > 0 then 'documents'
            when not v_profile.number_confirmed then 'number_not_confirmed'
            else 'unknown'
          end
    );
end $function$;
