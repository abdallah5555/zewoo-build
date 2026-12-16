-- «مش عارف» ما يفضلش ساكت: لو حالة «مفتوح دلوقتي» بقت غير معروفة لخمسة محلات
-- مختلفة في ساعة، دي مش غلطة عابرة — دي الدالة واقعة. بنرفعها لصف `problem`
-- (واللي بيولّع تنبيه الأوبس في تليجرام من `_app_error_route`).
--
-- ليه في السيرفر مش في الكلاينت: الكلاينت مش شايف غير محله. العد لازم يكون
-- على كل المحلات، والمكان الطبيعي له هو الجدول نفسه.

create or replace function public._app_error_escalate_open_state()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_shops integer;
  v_recent integer;
begin
  -- الحارس بيمنع العود: الصف اللي بنكتبه هنا هو نفسه من نفس النوع.
  if pg_trigger_depth() > 1 then
    return new;
  end if;
  if new.type <> 'suggestion' or new.message is distinct from 'shop open state unknown' then
    return new;
  end if;

  select count(distinct note)
    into v_shops
    from public.app_errors
   where message = 'shop open state unknown'
     and created_at > now() - interval '1 hour';

  if v_shops < 5 then
    return new;
  end if;

  -- تنبيه واحد في الساعة بالكتير، مهما كترت المحلات.
  select count(*)
    into v_recent
    from public.app_errors
   where type = 'problem'
     and message like 'shop open state unknown for%'
     and created_at > now() - interval '1 hour';
  if v_recent > 0 then
    return new;
  end if;

  insert into public.app_errors (profile_id, role, app_version, message, screen, source, type, note, os, online)
  values (
    new.profile_id,
    new.role,
    new.app_version,
    format('shop open state unknown for %s shops in the last hour', v_shops),
    'shop',
    'auto',
    'problem',
    'حالة «مفتوح دلوقتي» مش معروفة لخمسة محلات أو أكتر في ساعة — الدالة غالبًا واقعة. المحلات بتتعامل كمفتوحة (مفيش قفل)، بس الفحص نفسه محتاج يتشاف.',
    'server',
    null
  );

  return new;
end;
$$;

comment on function public._app_error_escalate_open_state() is
  'لو «حالة المحل مش معروفة» اتكررت لخمسة محلات في ساعة، بيكتب صف problem (وبيولّع تنبيه الأوبس). مرة في الساعة بالكتير.';

revoke all on function public._app_error_escalate_open_state() from public, anon, authenticated;

drop trigger if exists app_errors_escalate_open_state on public.app_errors;
create trigger app_errors_escalate_open_state
after insert on public.app_errors
for each row execute function public._app_error_escalate_open_state();
