-- ============================================================
-- ٠٠١٩ — عناوين العميل المحفوظة
-- العميل بيحفظ عناوينه مرة واحدة ويختار منها وقت الطلب بدل ما يكتب كل مرة.
-- ============================================================
create table if not exists public.customer_addresses (
    id           uuid primary key default gen_random_uuid(),
    profile_id   uuid not null references public.profiles(id) on delete cascade,
    label        text not null check (length(btrim(label)) between 1 and 40),
    address_text text not null check (length(btrim(address_text)) between 5 and 300),
    lat          double precision not null,
    lng          double precision not null,
    is_default   boolean not null default false,
    created_at   timestamptz not null default now(),
    unique (profile_id, label)
);
create index if not exists customer_addresses_owner_idx
    on public.customer_addresses (profile_id, created_at desc);
create unique index if not exists customer_addresses_one_default
    on public.customer_addresses (profile_id) where is_default;

alter table public.customer_addresses enable row level security;

drop policy if exists customer_addresses_read on public.customer_addresses;
create policy customer_addresses_read on public.customer_addresses for select to authenticated
    using (profile_id = auth.uid() or public.is_ops());

drop policy if exists customer_addresses_write on public.customer_addresses;
create policy customer_addresses_write on public.customer_addresses for all to authenticated
    using (profile_id = auth.uid()) with check (profile_id = auth.uid());

grant select, insert, update, delete on public.customer_addresses to authenticated;

-- أول عنوان بيبقى الافتراضي لوحده، والافتراضي الجديد بيشيل القديم في نفس اللحظة.
create or replace function public.save_my_address(
    p_label text,
    p_address_text text,
    p_lat double precision,
    p_lng double precision,
    p_make_default boolean default false)
returns uuid
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_id    uuid;
    v_first boolean;
begin
    if length(btrim(coalesce(p_label, ''))) = 0 then raise exception 'LABEL_REQUIRED'; end if;
    if length(btrim(coalesce(p_address_text, ''))) < 5 then raise exception 'ADDRESS_REQUIRED'; end if;
    if p_lat is null or p_lng is null then raise exception 'LOCATION_REQUIRED'; end if;

    select count(*) = 0 into v_first
      from public.customer_addresses where profile_id = auth.uid();

    insert into public.customer_addresses (profile_id, label, address_text, lat, lng, is_default)
    values (auth.uid(), btrim(p_label), btrim(p_address_text), p_lat, p_lng, false)
    on conflict (profile_id, label) do update
        set address_text = excluded.address_text,
            lat = excluded.lat,
            lng = excluded.lng
    returning id into v_id;

    if v_first or coalesce(p_make_default, false) then
        update public.customer_addresses set is_default = false
         where profile_id = auth.uid() and is_default;
        update public.customer_addresses set is_default = true where id = v_id;
    end if;

    return v_id;
end $$;

create or replace function public.set_default_address(p_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
begin
    if not exists (select 1 from public.customer_addresses where id = p_id and profile_id = auth.uid()) then
        raise exception 'ADDRESS_NOT_FOUND';
    end if;
    update public.customer_addresses set is_default = false
     where profile_id = auth.uid() and is_default;
    update public.customer_addresses set is_default = true where id = p_id;
end $$;

create or replace function public.delete_my_address(p_id uuid)
returns void
language plpgsql security definer set search_path = public, pg_temp
as $$
declare
    v_was_default boolean;
begin
    select is_default into v_was_default
      from public.customer_addresses where id = p_id and profile_id = auth.uid();
    if v_was_default is null then raise exception 'ADDRESS_NOT_FOUND'; end if;

    delete from public.customer_addresses where id = p_id and profile_id = auth.uid();

    if v_was_default then
        update public.customer_addresses set is_default = true
         where id = (select id from public.customer_addresses
                      where profile_id = auth.uid()
                      order by created_at desc limit 1);
    end if;
end $$;

grant execute on function public.save_my_address(text, text, double precision, double precision, boolean) to authenticated;
grant execute on function public.set_default_address(uuid) to authenticated;
grant execute on function public.delete_my_address(uuid) to authenticated;
