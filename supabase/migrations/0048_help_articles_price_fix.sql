-- Small fixes found by re-testing after each batch.
insert into help_articles (slug,category,question,answer,keywords,sort) values
('customer-delivery-price','customer','التوصيل بكام؟',
 '15 جنيه + 6 جنيه لكل كيلومتر بحد أدنى 21 جنيه، والعميل هو اللي بيدفعهم. السعر بيظهر في السلة قبل ما تأكد، وبيتحسب تاني وقت التأكيد.',
 'التوصيل بكام سعر كام التوصيل حساب',214)
on conflict (slug) do update set answer=excluded.answer, keywords=excluded.keywords, question=excluded.question;
