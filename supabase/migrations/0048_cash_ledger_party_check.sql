-- 0048: نفس شرط cash_ledger_party_check، بس صف courier_paid_shop مسموح
-- بيه shop_id فاضي بشرط إن note يقول مين اللي اتدفع (محل من غير حساب).
-- مفيش مبلغ ولا قاعدة تانية اتغيرت، ومفيش صف قديم اتلمس.
-- 0048: الشرط اللي كان بيمنع صف cash_ledger للمحل اللي مالوش حساب.
begin;
alter table public.cash_ledger drop constraint if exists cash_ledger_party_check;
alter table public.cash_ledger add constraint cash_ledger_party_check check (
    kind in ('courier_delivery_earning', 'courier_collected_delivery')
    or (
        order_shop_id is not null
        and (
            shop_id is not null
            or (kind = 'courier_paid_shop' and note is not null and length(btrim(note)) >= 3)
        )
    )
);
notify pgrst, 'reload schema';
commit;
