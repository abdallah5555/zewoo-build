-- The order chat was the one panel that did not update by itself: the table was
-- never added to the realtime publication, so a message the other side sent only
-- appeared after a reload. Read access is already scoped by the
-- order_proof_messages_read policy (customer, courier, ops, shop member), so
-- realtime delivers a row only to the people the policy allows.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'order_proof_messages'
  ) then
    alter publication supabase_realtime add table public.order_proof_messages;
  end if;
end $$;
