-- 0298 — إغلاق صف واحد من دفتر الكاش بإيد الأوبس
-- النسخة القديمة (ops_settle_courier_cash) بتقفل كل صفوف مندوب مرة واحدة: لو
-- فيها صف غلط، الأثر بيضيع. دي بتقفل صف واحد بس، بشرط سبب مكتوب وsettled_by.
-- قراية وتأكيد بس: مفيش تحويل فلوس من التطبيق.

begin;

create or replace function public.ops_settle_ledger_row(p_ledger_id uuid, p_note text)
returns jsonb
language plpgsql
security definer
set search_path = 'public', 'pg_temp'
as $fn$
declare
    v_row public.cash_ledger;
    v_note text := nullif(btrim(coalesce(p_note, '')), '');
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;
    if v_note is null or length(v_note) < 5 then raise exception 'NOTE_REQUIRED'; end if;

    select * into v_row from public.cash_ledger where id = p_ledger_id for update;
    if not found then raise exception 'LEDGER_ROW_NOT_FOUND'; end if;
    if v_row.status <> 'open' then raise exception 'LEDGER_ROW_ALREADY_%', v_row.status; end if;

    update public.cash_ledger
       set status = 'settled',
           settled_at = now(),
           settled_by = auth.uid(),
           note = v_note
     where id = p_ledger_id;

    select * into v_row from public.cash_ledger where id = p_ledger_id;

    return jsonb_build_object(
        'id', v_row.id,
        'kind', v_row.kind,
        'amount_cents', v_row.amount_cents,
        'status', v_row.status,
        'settled_by', v_row.settled_by,
        'note', v_row.note,
        'order_id', v_row.order_id);
end
$fn$;

-- الصفوف المفتوحة كلها في مكان واحد، عشان الأوبس تختار صف بعينه.
create or replace function public.ops_open_ledger_rows(p_limit integer default 100)
returns jsonb
language plpgsql
stable
security definer
set search_path = 'public', 'pg_temp'
as $fn$
declare
    v_rows jsonb;
begin
    if public.my_role() <> 'ops' then raise exception 'NOT_ALLOWED'; end if;

    select coalesce(jsonb_agg(row_json), '[]'::jsonb) into v_rows
      from (
        select jsonb_build_object(
                    'id', l.id,
                    'kind', l.kind,
                    'amount_cents', l.amount_cents,
                    'created_at', l.created_at,
                    'note', l.note,
                    'order_id', l.order_id,
                    'order_code', o.code,
                    'order_status', o.status,
                    'courier_id', l.courier_id,
                    'courier_name', p.full_name,
                    'shop_name', s.name) as row_json
          from public.cash_ledger l
          left join public.orders o on o.id = l.order_id
          left join public.profiles p on p.id = l.courier_id
          left join public.shops s on s.id = l.shop_id
         where l.status = 'open'
         order by l.created_at
         limit greatest(1, least(coalesce(p_limit, 100), 500))
      ) q;

    return v_rows;
end
$fn$;

commit;
