-- 0224: عتبة التقييم ٤.٥ في مكان واحد.
--
-- كلامه: «لا 4.5 ده يفتحلو كل الميزات». يعني العتبة ٤.٥، وفوقها المحل فاتح
-- كل حاجة. اللي لسه مش متحدد هو إيه بالظبط اللي بيتقفل تحت ٤.٥، فالدالة دي
-- بتحسب العتبة بس ومفيش حاجة بتتخبى بسببها دلوقتي. أي ميزة تتحدد بعد كده
-- بتقرا من هنا، عشان العتبة ما تتكتبش في مكانين وتختلف.
--
-- محددات:
--   * المحل اللي لسه مالوش ٣ تقييمات ما بيتقفلش: لسه مفيش حكم عليه.
--   * العتبة ٤.٥ بالظبط بتفتح.

create or replace function public._shop_rating_unlocks(p_shop_id uuid)
returns boolean
language sql
stable
security definer
set search_path to 'public', 'pg_temp'
as $function$
    with r as (
        select count(*)::int as n,
               coalesce(avg(stars), 0)::numeric as avg_rating
          from public.shop_ratings
         where shop_id = p_shop_id
    )
    select case
        when n < 3 then true
        else avg_rating >= 4.5
    end
    from r;
$function$;

revoke all on function public._shop_rating_unlocks(uuid) from public;
grant execute on function public._shop_rating_unlocks(uuid) to authenticated;

comment on function public._shop_rating_unlocks(uuid) is
    'العتبة ٤.٥: true = المحل فاتح كل الميزات. لسه مفيش ميزة مقفولة تحتها لحد ما الليسته تتحدد.';
