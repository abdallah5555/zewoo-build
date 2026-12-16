-- 0210: «أسئلة سريعة» تبقى من الجدول، مش مكتوبة في التطبيق.
--
-- كان في مكانين للحقيقة: الجدول فيه الإجابات الرسمية، وفي نفس الشاشة بلوك
-- «أسئلة سريعة» بيقول نصايح بكلامه. لما السياسة تتغير، الجدول بيتحدّث والبلوك
-- بيفضل يقول القديم، وده أسوأ من إنه ما يقولش حاجة.
--
-- الصفوف دي هي نفس النص اللي كان مكتوب في الكود، بالحرف، عشان الشاشة ما تتغيرش
-- في وش حد؛ اللي اتغير إن مصدرها بقى الجدول.
--
-- category لازم تفضل واحدة من المسموح (قيد على الجدول)، فبنستخدم 'general'
-- وبنفرّقها بـsection_title. الشاشة بتستثني القسم ده من الرفوف العادية عشان
-- ما يتكررش مرتين.
insert into public.help_articles (slug, category, role, question, answer, keywords, sort, is_active, section_title)
values
  ('quick-order-late',  'general', 'all', 'الأوردر متأخر',        'كلم الإدارة من الزرار فوق',        '', 1, true, 'أسئلة سريعة'),
  ('quick-suspended',   'general', 'all', 'حسابك موقوف',          'تواصل مع الإدارة وهو يراجعه',      '', 2, true, 'أسئلة سريعة'),
  ('quick-be-courier',  'general', 'all', 'حابب تشتغل مندوب',     'سجّل من شاشة البداية',             '', 3, true, 'أسئلة سريعة'),
  ('quick-open-shop',   'general', 'all', 'عايز تفتح محل',        'سجّل من شاشة البداية',             '', 4, true, 'أسئلة سريعة')
on conflict (slug) do update
  set question = excluded.question,
      answer = excluded.answer,
      category = excluded.category,
      role = excluded.role,
      sort = excluded.sort,
      section_title = excluded.section_title,
      is_active = true;
