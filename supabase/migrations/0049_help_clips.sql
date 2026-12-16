-- The shop videos, and the mapping from a help article to the clip the bot
-- sends with its answer.
--
-- The clips live next to the library, not in the bot's code: the bot asks the
-- database, gets the article, and gets the clip attached to that article. A new
-- clip is a row here plus a row in help_article_clips, nothing to redeploy.

create table if not exists public.help_clips (
  id          serial primary key,
  slug        text not null unique,
  role        text not null default 'shop' check (role in ('shop','courier','customer')),
  step        int  not null default 0,     -- 0 is the full walkthrough
  title       text not null,
  url         text not null,
  caption     text not null,               -- the one line the bot sends with the clip
  sort        int  not null default 100,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

create table if not exists public.help_article_clips (
  article_id int not null references public.help_articles(id) on delete cascade,
  clip_id    int not null references public.help_clips(id)    on delete cascade,
  primary key (article_id, clip_id)
);

insert into public.help_clips (slug, role, step, title, url, caption, sort) values
  ('shop-full','shop',0,'الفيديو الكامل: المحل من التسجيل لحد تسليم الأوردر',
   'https://jgodjcugfzwrxhunvwof.supabase.co/storage/v1/object/public/help-videos/shop-video-long.mp4',
   'الفيديو الكامل — خمس خطوات في أربع دقايق ونص.', 0),
  ('shop-1','shop',1,'تسجيل المحل ورفع الأوراق',
   'https://jgodjcugfzwrxhunvwof.supabase.co/storage/v1/object/public/help-videos/shop-step-1.mp4',
   'فيديو: تسجيل المحل ورفع بطاقة صاحب المحل ورخصة المحل، خطوة خطوة.', 1),
  ('shop-2','shop',2,'بيانات المحل ورقم المحفظة ووقت التحضير',
   'https://jgodjcugfzwrxhunvwof.supabase.co/storage/v1/object/public/help-videos/shop-step-2.mp4',
   'فيديو: بيانات المحل، ورقم المحفظة اللي الفلوس بتوصل عليه، ووقت التحضير.', 2),
  ('shop-3','shop',3,'إضافة صنف وصورته، والفرق بين إخفاء وامسح',
   'https://jgodjcugfzwrxhunvwof.supabase.co/storage/v1/object/public/help-videos/shop-step-3.mp4',
   'فيديو: إضافة صنف بالسعر والصورة، والفرق بين إخفاء وامسح.', 3),
  ('shop-4','shop',4,'لوحة الطلبات: الدفع، اقبل، ارفض',
   'https://jgodjcugfzwrxhunvwof.supabase.co/storage/v1/object/public/help-videos/shop-step-4.mp4',
   'فيديو: لوحة الطلبات، سطر الدفع (كاش أو تحويل محفظة)، واقبل وارفض.', 4),
  ('shop-5','shop',5,'التحضير وجاهز للاستلام والفلوس',
   'https://jgodjcugfzwrxhunvwof.supabase.co/storage/v1/object/public/help-videos/shop-step-5.mp4',
   'فيديو: ابدأ التحضير، جاهز للاستلام، وسطر الفلوس والتوصيل.', 5)
on conflict (slug) do update set
  role = excluded.role, step = excluded.step, title = excluded.title,
  url = excluded.url, caption = excluded.caption, sort = excluded.sort, is_active = true;

insert into public.help_article_clips (article_id, clip_id)
select a.id, c.id
from (values
  ('shop-documents','shop-1'),
  ('shop-not-showing','shop-1'),
  ('shop-prep-time','shop-2'),
  ('shop-no-wallet-number','shop-2'),
  ('shop-add-products','shop-3'),
  ('shop-add-photo','shop-3'),
  ('shop-hide-vs-delete','shop-3'),
  ('shop-edit-product','shop-3'),
  ('shop-out-of-stock','shop-3'),
  ('shop-product-prep-override','shop-3'),
  ('shop-toggle-available','shop-3'),
  ('shop-get-paid','shop-4'),
  ('shop-accept-order','shop-4'),
  ('shop-reject-order','shop-4'),
  ('shop-price-while-order','shop-4'),
  ('shop-order-late-accept','shop-4'),
  ('shop-cash-not-received','shop-4'),
  ('shop-cash-who-pays-shop','shop-4'),
  ('shop-wallet-order-flow','shop-4'),
  ('shop-confirm-transfer','shop-4'),
  ('shop-cash-basket-limit','shop-4'),
  ('shop-commission','shop-5'),
  ('shop-zero-commission','shop-5')
) as v(article_slug, clip_slug)
join public.help_articles a on a.slug = v.article_slug
join public.help_clips    c on c.slug = v.clip_slug
on conflict do nothing;

-- One answer, with the clip when the article has one. bot_reply stays as the
-- text-only wrapper so nothing that already calls it changes.
create or replace function public.bot_answer(
  p_chat_id bigint, p_text text, p_who text default null, p_channel text default 'telegram'
)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  best record;
  clip record;
begin
  select * into best from public.help_search(p_text, 1);

  if best.id is not null and best.score >= 0.34 then
    select c.* into clip
    from public.help_article_clips m
    join public.help_clips c on c.id = m.clip_id
    where m.article_id = best.id and c.is_active
    order by c.sort, c.id
    limit 1;

    insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
    values (p_channel, p_chat_id, p_who, p_text, true, best.id, best.score);

    return jsonb_build_object(
      'answered', true,
      'text', best.answer,
      'article_id', best.id,
      'score', best.score,
      'clip_url', clip.url,
      'clip_caption', clip.caption
    );
  end if;

  insert into public.bot_messages(channel, chat_id, who, asked, answered, article_id, score)
  values (p_channel, p_chat_id, p_who, p_text, false, null, coalesce(best.score, 0));

  return jsonb_build_object(
    'answered', false,
    'text', 'السؤال ده لسه مش عندي إجابة مكتوبة له، ومش هخمّن عليك. حوّلتك للإدارة وهنرد عليك هنا أو على واتساب 01501600192.',
    'score', coalesce(best.score, 0)
  );
end $$;

create or replace function public.bot_reply(p_chat_id bigint, p_text text, p_who text default null)
returns text language sql security definer set search_path = public as $$
  select public.bot_answer(p_chat_id, p_text, p_who, 'telegram') ->> 'text';
$$;

alter table public.help_clips        enable row level security;
alter table public.help_article_clips enable row level security;

drop policy if exists help_clips_read on public.help_clips;
create policy help_clips_read on public.help_clips for select using (is_active);

drop policy if exists help_article_clips_read on public.help_article_clips;
create policy help_article_clips_read on public.help_article_clips for select using (true);

revoke all on public.help_clips, public.help_article_clips from anon, authenticated;
grant select on public.help_clips, public.help_article_clips to anon, authenticated;
revoke all on function public.bot_answer(bigint, text, text, text) from anon, authenticated;
revoke all on function public.bot_reply(bigint, text, text) from anon, authenticated;
