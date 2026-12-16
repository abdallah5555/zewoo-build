-- 0068 — the same throwaway table also holds delivery status webhooks.
-- kind says what the row is: 'send' for an attempt we made, 'status' for what
-- Meta later reported about a message (sent, delivered, read, failed).

alter table public.wa_debug add column if not exists kind text not null default 'send';
