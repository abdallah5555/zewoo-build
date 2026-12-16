-- صاحب الصورة يقدر يشيلها بندم، طول ما الأوردر شغال. صورة التحويل فيها بيانات
-- شخصية، فحق العميل إنه يمسحها. بعد ما الأوردر يخلص المحادثة والصور بتتقفل
-- خلاص (0028)، فالحذف كمان بيقف معاها.
-- الحذف لصاحب الملف بس: مش للمحل ولا للمندوب ولا لأي عميل تاني.

begin;

create or replace function public.order_proof_delete_own(p_message_id uuid)
returns text
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_msg   public.order_proof_messages;
    v_order public.orders;
begin
    if auth.uid() is null then raise exception 'NOT_AUTHENTICATED'; end if;

    select * into v_msg from public.order_proof_messages where id = p_message_id;
    if not found then raise exception 'MESSAGE_NOT_FOUND'; end if;

    select * into v_order from public.orders where id = v_msg.order_id;
    if v_order.status in ('cancelled', 'failed', 'delivered') then
        raise exception 'ORDER_CLOSED_%', v_order.status;
    end if;

    if v_msg.author_id <> auth.uid() then raise exception 'NOT_YOUR_MESSAGE'; end if;

    delete from public.order_proof_messages where id = p_message_id;

    -- بيرجع مسار الصورة عشان التطبيق يمسح الملف من الستوريدج بعد كده.
    return v_msg.image_path;
end $$;

revoke all on function public.order_proof_delete_own(uuid) from public;
grant execute on function public.order_proof_delete_own(uuid) to authenticated;

-- الستوريدج: الحذف لمالك الملف بس، وطول ما الأوردر شغال.
drop policy if exists order_proofs_delete on storage.objects;
create policy order_proofs_delete on storage.objects for delete to authenticated
    using (bucket_id = 'order-proofs'
           and owner = auth.uid()
           and public.can_write_proof(name));

notify pgrst, 'reload schema';

commit;
