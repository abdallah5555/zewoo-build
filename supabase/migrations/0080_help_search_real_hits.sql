-- 0080: المساعدة ما ترجّعش مقالات مالها علاقة بالسؤال، والسؤال اللي مالوش إجابة
--       يوصل للبنك ثم للإدارة بنفس ترتيب bot_answer2.

-- 1) البحث: بس المقالات اللي فيها كلمة من السؤال أو تشابه قوي.
--    قبل كده كان بيرجّع أعلى ٣ مقالات مهما كانت النتيجة، فالعميل بيسأل عن حاجة
--    مش موجودة ويلاقي ٣ إجابات مالهاش علاقة، ويفتكر الشاشة بايظة.
create or replace function public.help_search(p_query text, p_limit integer default 3)
returns table(id integer, slug text, category text, question text, answer text, score real)
language sql
stable
as $$
  with q as (
    select public.ar_norm(p_query) as nq, public.ar_words(p_query) as qw
  ), scored as (
    select a.id, a.slug, a.category, a.question, a.answer,
      (select count(*) from unnest(q.qw) w
        where public.ar_norm(a.question || ' ' || a.keywords || ' ' || a.answer) like '%' || w || '%') as hits,
      cardinality(q.qw) as total,
      similarity(public.ar_norm(a.question || ' ' || a.keywords), q.nq) as sim
    from public.help_articles a, q
    where a.is_active
  ), rated as (
    select s.*,
      ((case when s.total = 0 then 0 else s.hits::real / s.total end) * 0.78
        + least(s.sim, 1)::real * 0.22)::real as score
    from scored s
  )
  select r.id, r.slug, r.category, r.question, r.answer, r.score
  from rated r
  where r.hits > 0 or r.sim >= 0.45
  order by r.score desc, r.id
  limit greatest(coalesce(p_limit, 3), 1);
$$;

-- 2) سؤال واحد من الشاشة: مقال قريب، ولا البنك، ولا مقال بعيد، ولا تحويل للإدارة.
--    نفس ترتيب bot_answer2 بالظبط، بس من غير ما يكتب في bot_messages.
create or replace function public.help_answer(p_text text)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
    v_text  text := nullif(btrim(coalesce(p_text, '')), '');
    v_bank  jsonb;
    v_case  text;
    v_best  record;
begin
    if v_text is null then
        return jsonb_build_object('source', 'empty');
    end if;

    v_bank := public.reply_answer(v_text, 'text', '{}'::jsonb, 0);
    v_case := v_bank ->> 'case_id';

    select * into v_best from public.help_search(v_text, 1);

    -- 1) مقال قريب جداً
    if v_best.id is not null and v_best.score >= 0.55 then
        return jsonb_build_object('source', 'article', 'article_id', v_best.id,
                                  'question', v_best.question, 'answer', v_best.answer,
                                  'score', v_best.score);
    end if;

    -- 2) البنك
    if v_case is not null and v_case <> 'fallback.unknown' and coalesce(v_bank ->> 'reply', '') <> '' then
        return jsonb_build_object('source', 'bank', 'case_id', v_case,
                                  'text', v_bank ->> 'reply',
                                  'handoff', coalesce((v_bank ->> 'handoff')::boolean, false));
    end if;

    -- 3) مقال بعيد
    if v_best.id is not null and v_best.score >= 0.34 then
        return jsonb_build_object('source', 'article_weak', 'article_id', v_best.id,
                                  'question', v_best.question, 'answer', v_best.answer,
                                  'score', v_best.score);
    end if;

    -- 4) مفيش إجابة: نقولها بصراحة ونوجّه للإدارة، مش "مفيش نتايج".
    return jsonb_build_object(
        'source', 'handover',
        'text', 'السؤال ده لسه مش عندي إجابة مكتوبة له، ومش هخمّن عليك. ابعت سؤالك للإدارة على واتساب وهنرد عليك.',
        'score', coalesce(v_best.score, 0));
end $$;

revoke all on function public.help_answer(text) from public;
grant execute on function public.help_answer(text) to anon, authenticated;
notify pgrst, 'reload schema';
