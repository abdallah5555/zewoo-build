-- مصفوفة RLS: كل جدول في public لازم يحمي نفسه، ومفيش دور بيتخطى حدوده.
--
-- ليه موجودة: خمس أدوار (عميل، محل، مندوب، قائد أسطول، أوبس) بيتشاركوا نفس
-- الجداول. جدول جديد من غير RLS أو سياسة مفتوحة لـanon معناها إن دور بيقرا
-- أو بيكتب حاجة مش بتاعته، ومحدش هيعرف إلا لما حد يشتكي.
--
-- الفحص ده بيتنفّذ كله جوه معاملة واحدة وبيترجع (rollback)، بياخد ثواني،
-- ومالوش أي علاقة ببناء الـAPK. القاعدة (Main، 16 ديسمبر): يتشغّل مع كل بناء،
-- لوحده مش لما حد يفتكر.
--
--   QFILE=supabase/tests/rls_matrix.sql node /tmp/dbmulti.js
--
-- الإصلاح مش هنا: الفحص بيقول اسم الجدول والسياسة، والقرار بيتاخد لوحده.

begin;

create temp table rls_results (
    n serial,
    kind text,
    step text,
    ok boolean,
    detail text
) on commit drop;

create function pg_temp.rec(p_kind text, p_step text, p_ok boolean, p_detail text default '')
returns void language sql as $fn$
    insert into rls_results (kind, step, ok, detail)
    values (p_kind, p_step, coalesce(p_ok, false), coalesce(p_detail, ''));
$fn$;

-- ١) كل جدول عادي في public عنده RLS مفعّل.
do $$
declare
    r record;
    v_bad integer := 0;
begin
    for r in
        select c.relname
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and not c.relrowsecurity
         order by c.relname
    loop
        v_bad := v_bad + 1;
        perform pg_temp.rec('rls', 'RLS مفعّل على ' || r.relname, false, 'الجدول مفتوح: مفيش RLS');
    end loop;
    perform pg_temp.rec('rls', 'كل جداول public عندها RLS', v_bad = 0, format('جداول من غير RLS = %s', v_bad));
end $$;

-- ٢) مفيش سياسة مكتوبة لدور anon (الزائر اللي مش مسجّل) — إلا المسموح بقرار مكتوب.
--
-- المسموح الوحيد دلوقتي: ci_trace · INSERT لـanon. السبب: الـCI بيكتب ترايس
-- التشغيل بالـanon key (مفيش سر في الـworkflow)، والجدول مالوش سياسة قراءة،
-- فمفيش صف بيتقرا. القرار متسجل في NOTES.md.
do $$
declare
    r record;
    v_bad integer := 0;
    v_allowed integer := 0;
begin
    for r in
        select tablename, policyname, cmd from pg_policies
         where schemaname = 'public' and 'anon' = any(roles)
         order by tablename, policyname
    loop
        if r.tablename = 'ci_trace' and r.cmd = 'INSERT' then
            v_allowed := v_allowed + 1;
            perform pg_temp.rec('info', 'سياسة anon مقصودة: ' || r.tablename, true, r.policyname || ' · ' || r.cmd);
        else
            v_bad := v_bad + 1;
            perform pg_temp.rec('rls', 'سياسة anon على ' || r.tablename, false, r.policyname || ' · ' || r.cmd);
        end if;
    end loop;
    perform pg_temp.rec('rls', 'مفيش أي سياسة anon غير المسموح', v_bad = 0,
        format('غير مسموح = %s · مسموح بقرار = %s', v_bad, v_allowed));
end $$;

-- ٣) سلوك مش صلاحيات: anon بيقرا صفر صف من كل جدول فيه RLS.
--    Supabase بيدي anon وauthenticated صلاحيات على كل الجداول افتراضيًا،
--    والحماية الحقيقية هي RLS. فالسؤال الصح: لما anon يقرا، بيرجع كام صف؟
do $$
declare
    r record;
    v_n bigint;
    v_bad integer := 0;
    v_checked integer := 0;
begin
    for r in
        select c.relname
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
         order by c.relname
    loop
        execute 'set local role anon';
        begin
            execute format('select count(*) from public.%I', r.relname) into v_n;
        exception when others then
            v_n := 0;  -- صلاحية مرفوعة = مقفول، وده المطلوب
        end;
        execute 'reset role';
        v_checked := v_checked + 1;
        -- مركز المساعدة مقروء للزائر عن قصد (صفحة المساعدة بتفتح قبل تسجيل الدخول):
        -- السياسة عليها SELECT لـpublic، ومفيش كتابة. أي جدول تاني مكشوف لـanon عيب.
        if v_n > 0 and r.relname not in ('help_articles', 'help_article_clips', 'help_clips') then
            v_bad := v_bad + 1;
            perform pg_temp.rec('rls', 'anon بيقرا من ' || r.relname, false, format('صفوف ظاهرة لـanon = %s', v_n));
        end if;
    end loop;
    perform pg_temp.rec('rls', 'anon بيقرا صفر صف من كل جدول', v_bad = 0, format('جداول اتفحصت = %s · جداول مكشوفة = %s', v_checked, v_bad));
end $$;

-- ٣ب) مستخدم مسجّل من غير ملف شخصي (sub مش موجود في profiles) ما يشوفش
--     بيانات حد تاني في الجداول الحساسة.
do $$
declare
    r record;
    v_n bigint;
    v_bad integer := 0;
    v_tables text[] := array['profiles','orders','order_shops','documents','customer_addresses',
                             'wallet_entries','courier_locations','push_tokens','app_errors',
                             'shop_members','couriers','number_verifications'];
begin
    perform set_config('request.jwt.claims',
        json_build_object('sub', gen_random_uuid()::text, 'role', 'authenticated')::text, true);
    for r in select unnest(v_tables) as relname loop
        if not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
                        where n.nspname = 'public' and c.relname = r.relname and c.relkind = 'r') then
            continue;
        end if;
        execute 'set local role authenticated';
        begin
            execute format('select count(*) from public.%I', r.relname) into v_n;
        exception when others then
            v_n := 0;
        end;
        execute 'reset role';
        if v_n > 0 then
            v_bad := v_bad + 1;
            perform pg_temp.rec('rls', 'مستخدم غريب بيقرا من ' || r.relname, false, format('صفوف ظاهرة = %s', v_n));
        end if;
    end loop;
    perform set_config('request.jwt.claims', '', true);
    perform pg_temp.rec('rls', 'مستخدم من غير ملف شخصي ما بيشوفش بيانات حد', v_bad = 0, format('جداول مكشوفة = %s', v_bad));
end $$;

-- ٣ج) مركز المساعدة: الزائر يشوف المقالات المفعّلة بس، مش المسودات.
do $$
declare
    v_drafts bigint;
begin
    execute 'set local role anon';
    execute 'select count(*) from public.help_articles where not is_active' into v_drafts;
    execute 'reset role';
    perform pg_temp.rec('rls', 'الزائر ما بيشوفش مسودات مركز المساعدة', v_drafts = 0,
        format('مسودات ظاهرة للزائر = %s', v_drafts));
end $$;

-- ٤) كل جدول فيه بيانات شخصية وRLS مفعّل لازم يكون فيه سياسة واحدة على الأقل
--    للقراءة أو الكتابة لدور authenticated — وإلا الجدول مقفول على الكل (وممكن
--    يكون ده مقصود لجداول داخلية، فده تقرير مش فشل).
do $$
declare
    r record;
    v_no integer := 0;
begin
    for r in
        select c.relname
          from pg_class c join pg_namespace n on n.oid = c.relnamespace
         where n.nspname = 'public' and c.relkind = 'r' and c.relrowsecurity
           and not exists (select 1 from pg_policy p where p.polrelid = c.oid)
         order by c.relname
    loop
        v_no := v_no + 1;
    end loop;
    perform pg_temp.rec('info', 'جداول مقفولة تمامًا (مفيش سياسة)', true, format('عددها = %s', v_no));
end $$;

-- سطر JSON واحد في الآخر: نفس شكل regression.sql، عشان نفس المشغّل يقراه
-- ويكتبه في public.regression_runs (kind = 'rls').
select json_build_object(
    'total', count(*),
    'passed', count(*) filter (where ok),
    'failed', count(*) filter (where not ok),
    'existing_failed', count(*) filter (where not ok),
    'checks', json_agg(json_build_object('n', n, 'kind', kind, 'step', step, 'ok', ok) order by n)
)::text as report
  from rls_results;

rollback;
