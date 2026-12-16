-- 0072 طابور التحويل: الرد اللي بيقول "حد هيكلمك" لازم يبان لمين هيكلمه.
-- قبل كده كان سطر في wa_debug، يعني وعد من غير حد يشوفه.

create table if not exists public.wa_handoffs (
  id          bigserial primary key,
  wa_phone    text not null,
  case_id     text,
  reason      text,
  status      text not null default 'open' check (status in ('open','taken','done')),
  taken_by    uuid references public.profiles(id),
  taken_at    timestamptz,
  created_at  timestamptz not null default now(),
  closed_at   timestamptz
);

create index if not exists wa_handoffs_open_idx on public.wa_handoffs (status, created_at desc);

alter table public.wa_handoffs enable row level security;
revoke all on public.wa_handoffs from anon, authenticated;

-- البوت بينادي الدالة دي بدل ما يكتب في اللوج. بترجع التحويل اللي اتفتح.
create or replace function public.wa_handoff(
  p_phone text, p_case text default null, p_reason text default null
) returns jsonb language plpgsql security definer set search_path = public, pg_temp as $$
declare
  v_phone text := public.normalize_phone(p_phone);
  v_row   public.wa_handoffs;
begin
  -- لو فيه تحويل مفتوح لنفس الرقم، ما نفتحش واحد تاني
  select * into v_row from public.wa_handoffs
   where wa_phone = v_phone and status = 'open'
   order by id desc limit 1;

  if v_row.id is not null then
    update public.wa_handoffs
       set reason = coalesce(p_reason, reason), case_id = coalesce(p_case, case_id)
     where id = v_row.id
    returning * into v_row;
  else
    insert into public.wa_handoffs (wa_phone, case_id, reason)
    values (v_phone, p_case, p_reason)
    returning * into v_row;
  end if;

  return to_jsonb(v_row);
end $$;

revoke all on function public.wa_handoff(text, text, text) from anon, authenticated;
grant execute on function public.wa_handoff(text, text, text) to service_role;

-- قايمة التحويلات المفتوحة، للأوبس.
create or replace function public.ops_wa_handoffs(p_only_open boolean default true)
returns jsonb language plpgsql stable security definer set search_path = public, pg_temp as $$
declare
  v_out jsonb;
begin
  perform public._ops_guard();
  select coalesce(jsonb_agg(row order by row ->> 'created_at' desc), '[]'::jsonb) into v_out
    from (
      select jsonb_build_object(
               'id', h.id, 'wa_phone', h.wa_phone, 'case_id', h.case_id,
               'reason', h.reason, 'status', h.status, 'created_at', h.created_at,
               'last_customer_message', (
                 select left(m.body, 200) from public.whatsapp_messages m
                  where m.wa_phone = h.wa_phone and m.direction = 'in'
                  order by m.id desc limit 1)
             ) as row
        from public.wa_handoffs h
       where (not p_only_open or h.status = 'open')
       order by h.created_at desc
       limit 100
    ) t;
  return v_out;
end $$;

revoke all on function public.ops_wa_handoffs(boolean) from anon;
grant execute on function public.ops_wa_handoffs(boolean) to authenticated, service_role;

notify pgrst, 'reload schema';
