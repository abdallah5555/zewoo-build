-- نفس تسريب العنوان، بس لرقم الدفع: wallet_number كان بيرجع لأي مندوب في القايمة
-- المفتوحة قبل ما ياخد الأوردر. المندوب محتاجه عشان يحوّل للمحل، والاحتياج ده
-- مش موجود قبل الاستلام — اللي بيقرر بيه هو subtotal_cents وسطور الكاش.
create or replace function public.courier_basket(p_order_id uuid)
returns jsonb
language plpgsql
stable security definer
set search_path to 'public', 'pg_temp'
as $function$
declare
    v       jsonb;
    v_mine  boolean;
    v_stops jsonb;
begin
    v := public.courier_basket_old(p_order_id);
    if v is null then return null; end if;

    v_mine := coalesce((v->>'mine')::boolean, false);
    if v_mine then return v; end if;

    v := jsonb_set(v, '{status}', '"placed"');
    v := jsonb_set(v, '{ready_at}', 'null');

    select jsonb_agg(
             (s - 'address' - 'lat' - 'lng' - 'wallet_number')
             || jsonb_build_object('status', null, 'picked_up_at', null)
           )
      into v_stops
      from jsonb_array_elements(coalesce(v->'shops', '[]'::jsonb)) s;

    return jsonb_set(v, '{shops}', coalesce(v_stops, '[]'::jsonb));
end $function$;
