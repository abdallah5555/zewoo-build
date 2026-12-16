-- شارة «موثّق»: هل صاحب المحل عنده بطاقة (owner_id) اتقبلت؟
--
-- ليه دالة مش عمود: سياسة القراية على documents هي
--   profile_id = auth.uid() OR is_ops()
-- يعني حساب عميل ما يقدرش يقرا مستندات المحل خالص — ولا حتى حالة البطاقة.
-- الدالة دي security definer وبترجّع boolean لكل محل وخلاص: مفيش مستند،
-- مفيش مسار، مفيش مين راجعه، مفيش تاريخ. الشارة معلومة ثقة عامة مش ورق.
--
-- صاحب المحل = العضو اللي role = 'owner' في shop_members (نفس تعريف is_shop_owner).
-- البطاقة = documents.kind = 'owner_id' و review_status = 'approved'.

create or replace function public.shops_verified(p_ids uuid[])
returns table (shop_id uuid, verified boolean)
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $$
  select s.id as shop_id,
         exists (
           select 1
             from public.shop_members m
             join public.documents d
               on d.profile_id = m.profile_id
            where m.shop_id = s.id
              and m.role = 'owner'
              and d.kind = 'owner_id'
              and d.review_status = 'approved'
         ) as verified
    from public.shops s
   where s.id = any(p_ids);
$$;

revoke all on function public.shops_verified(uuid[]) from public;
grant execute on function public.shops_verified(uuid[]) to authenticated;
