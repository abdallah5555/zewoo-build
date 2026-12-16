-- 0071 طبقتين فوق البنك: بيانات المنطقة اللي الردود بتستخدمها، ورد البوت في التلجرام
-- بيستخدم البنك مع مكتبة المساعدة بدل ما يسيب حاجة من غير رد.
--
-- الترتيب في bot_answer2 (بالدرجة، مش بالمصدر):
--   1. مقال قريب جداً (درجة ≥ 0.55): بنبعت المقال ولو ليه فيديو، لأن المقال فيه الخطوات كاملة.
--   2. البنك: أي حالة محددة مش افتراضية. ده اللي بيغطي الترحيب، الكلام العادي، السب،
--      طلب حد بشري، الوسايط، اللغة، الرقم الغلط، الخصوصية، والأسئلة اللي مكتبة المساعدة
--      بترد عليها بمقال بعيد.
--   3. مقال بعيد شوية (≥ 0.34): أحسن من مفيش.
--   4. تحويل للإدارة، بنفس الكلام القديم.
-- كل ده بيتسجل في bot_messages زي قبل كده.

create or replace function public.wa_zone_info()
returns jsonb language sql stable security definer set search_path = public, pg_temp as $$
    select jsonb_build_object(
        'name',                  z.name,
        'opens_at',              to_char(z.opens_at, 'HH24:MI'),
        'closes_at',             to_char(z.closes_at, 'HH24:MI'),
        'base_fee_cents',        z.base_fee_cents,
        'per_km_cents',          z.per_km_cents,
        'min_fee_cents',         z.min_fee_cents,
        'max_cash_basket_cents', z.max_cash_basket_cents)
      from public.zones z
     where z.is_active
     order by z.created_at
     limit 1
$$;

revoke all on function public.wa_zone_info() from public, anon, authenticated;
grant execute on function public.wa_zone_info() to service_role;

create or replace function public.bot_answer2(
  p_chat_id bigint, p_text text, p_who text default null, p_channel text default 'telegram'
) returns jsonb language plpgsql security definer set search_path = public as $$
declare
  bank      jsonb := public.reply_answer(p_text, 'text', '{}'::jsonb, 0);
  bank_case text  := bank ->> 'case_id';
  best      record;
  clip      record;
begin
  select * into best from public.help_search(p_text, 1);

  -- 1. مقال قريب جداً
  if best.id is not null and best.score >= 0.55 then
    select c.* into clip
      from public.help_article_clips m
      join public.help_clips c on c.id = m.clip_id
     where m.article_id = best.id and c.is_active
     order by c.sort, c.id
     limit 1;

    insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
    values (p_channel, p_chat_id, p_who, p_text, true, best.id, best.score);

    return jsonb_build_object('answered', true, 'source', 'article', 'text', best.answer,
                              'article_id', best.id, 'score', best.score,
                              'clip_url', clip.url, 'clip_caption', clip.caption);
  end if;

  -- 2. البنك
  if bank_case is not null and bank_case <> 'fallback.unknown' and coalesce(bank ->> 'reply', '') <> '' then
    insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
    values (p_channel, p_chat_id, p_who, p_text, true, null, coalesce(best.score, 0));
    return jsonb_build_object('answered', true, 'source', 'bank', 'case_id', bank_case,
                              'text', bank ->> 'reply', 'handoff', (bank ->> 'handoff')::boolean);
  end if;

  -- 3. مقال بعيد
  if best.id is not null and best.score >= 0.34 then
    insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
    values (p_channel, p_chat_id, p_who, p_text, true, best.id, best.score);
    return jsonb_build_object('answered', true, 'source', 'article_weak', 'text', best.answer,
                              'article_id', best.id, 'score', best.score);
  end if;

  -- 4. تحويل للإدارة
  insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
  values (p_channel, p_chat_id, p_who, p_text, false, null, coalesce(best.score, 0));

  return jsonb_build_object(
    'answered', false, 'source', 'handover', 'case_id', bank_case,
    'text', 'السؤال ده لسه مش عندي إجابة مكتوبة له، ومش هخمّن عليك. حوّلتك للإدارة وهنرد عليك هنا أو على واتساب 01501600192.',
    'score', coalesce(best.score, 0)
  );
end $$;

revoke all on function public.bot_answer2(bigint, text, text, text) from anon, authenticated;
grant execute on function public.bot_answer2(bigint, text, text, text) to service_role;

notify pgrst, 'reload schema';
