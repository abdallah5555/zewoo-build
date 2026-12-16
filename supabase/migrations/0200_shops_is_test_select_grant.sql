-- shops عليه صلاحيات على مستوى العمود (18 عمود من 22 لـ authenticated، ومفيش
-- SELECT على الجدول نفسه). أي عمود جديد بيتولد من غير صلاحية قراءة، وأول استعلام
-- بيفلتر عليه بيرجع «permission denied» — وده اللي خلى قايمة المحلات عند العميل
-- تفضى وتظهر «الحساب ده مش مسموح له». الصلاحية هنا للعمود الجديد بس.
grant select (is_test) on public.shops to authenticated;
grant select (is_test) on public.shops to anon;
