-- The Arabic help library the free support bot answers from.
-- No model: a question is normalised, compared with the written articles, and
-- the closest article's answer is returned verbatim. When nothing is close the
-- bot says so and hands the person to a human, and the question is logged so
-- the library can grow.

create table if not exists public.help_articles (
  id          serial primary key,
  slug        text not null unique,
  category    text not null check (category in ('shop','courier','customer','general')),
  question    text not null,
  answer      text not null,
  keywords    text not null default '',
  sort        int  not null default 100,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create extension if not exists pg_trgm;

create or replace function public.ar_norm(p text)
returns text language sql immutable as $$
  select regexp_replace(
    regexp_replace(
      translate(lower(coalesce(p,'')), 'أإآٱىةؤئءًٌٍَُِّْـ', 'اااايييوهه'),
      '[^ء-يa-z0-9 ]', ' ', 'g'
    ),
    '\s+', ' ', 'g'
  );
$$;

create or replace function public.ar_words(p text)
returns text[] language sql immutable as $$
  select coalesce(array(
    select w from unnest(string_to_array(public.ar_norm(p), ' ')) w
    where length(w) > 2
      and w not in ('ازاي','ايه','ليه','فين','امتي','مين','علي','على','عن','في','من','مع','ولا','هو','هي','انا','انت','احنا','عايز','عاوز','ممكن','كان','كانت','بعد','قبل','كل','ده','دي','دا','لو','او','يا','مش','بس','بقي','كده','علشان','عشان','ازاى','اكون','اعمل','بتاع','بتاعة','يعني','بكام','كام','دلوقتي','تاني','خالص','جدا')
  ), '{}'::text[]);
$$;

create or replace function public.help_search(p_query text, p_limit int default 3)
returns table (id int, slug text, category text, question text, answer text, score real)
language sql stable as $$
  with q as (
    select public.ar_norm(p_query) as nq, public.ar_words(p_query) as qw
  ), scored as (
    select a.id, a.slug, a.category, a.question, a.answer,
      (select count(*) from unnest(q.qw) w where public.ar_norm(a.question || ' ' || a.keywords || ' ' || a.answer) like '%' || w || '%') as hits,
      cardinality(q.qw) as total,
      similarity(public.ar_norm(a.question || ' ' || a.keywords), q.nq) as sim
    from public.help_articles a, q
    where a.is_active
  )
  select id, slug, category, question, answer,
    ( (case when total = 0 then 0 else hits::real / total end) * 0.78
      + least(sim, 1)::real * 0.22 )::real as score
  from scored
  order by score desc, id
  limit p_limit;
$$;

create table if not exists public.bot_messages (
  id          bigserial primary key,
  channel     text not null default 'telegram',
  chat_id     bigint not null,
  who         text,
  asked       text not null,
  answered    boolean not null,
  article_id  int,
  score       real,
  created_at  timestamptz not null default now()
);

create or replace function public.bot_reply(p_chat_id bigint, p_text text, p_who text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  best record;
begin
  select * into best from public.help_search(p_text, 1);

  if best.id is not null and best.score >= 0.34 then
    insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
    values ('telegram', p_chat_id, p_who, p_text, true, best.id, best.score);
    return best.answer;
  end if;

  insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
  values ('telegram', p_chat_id, p_who, p_text, false, null, coalesce(best.score, 0));

  return 'السؤال ده لسه مش عندي إجابة مكتوبة له، ومش هخمّن عليك. حوّلتك للإدارة وهنرد عليك هنا أو على واتساب 01501600192.';
end $$;

alter table public.help_articles enable row level security;
alter table public.bot_messages  enable row level security;
drop policy if exists help_articles_read on public.help_articles;
create policy help_articles_read on public.help_articles for select using (true);
revoke all on public.bot_messages from anon, authenticated;
revoke all on function public.bot_reply(bigint, text, text) from anon, authenticated;
grant execute on function public.help_search(text, int) to anon, authenticated;
