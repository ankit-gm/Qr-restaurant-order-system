-- Phase 4 Migration 4: Prevent deactivating or demoting the last active admin
-- Uses a per-restaurant advisory transaction lock so even concurrent updates
-- cannot leave a restaurant with zero active admins.

create or replace function public.protect_last_active_admin()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_remaining_admins integer;
  v_target_restaurant uuid;
begin
  -- Only applies when removing, deactivating, or demoting an active admin.
  if old.role = 'admin' and old.is_active = true then
    if tg_op = 'DELETE'
       or new.is_active = false
       or new.role <> 'admin'
       or new.restaurant_id <> old.restaurant_id then
      v_target_restaurant := old.restaurant_id;

      -- Serialize concurrent admin changes for this restaurant within the transaction.
      perform pg_advisory_xact_lock(hashtextextended(v_target_restaurant::text, 0));

      select count(*)
      into v_remaining_admins
      from public.staff
      where restaurant_id = v_target_restaurant
        and role = 'admin'
        and is_active = true
        and id <> old.id;

      if v_remaining_admins = 0 then
        raise exception 'LAST_ADMIN_PROTECTED: cannot deactivate, demote, or delete the last active admin';
      end if;
    end if;
  end if;

  if tg_op = 'DELETE' then
    return old;
  end if;
  return new;
end;
$$;

revoke all on function public.protect_last_active_admin() from public, anon, authenticated;

drop trigger if exists trg_protect_last_active_admin on public.staff;
create trigger trg_protect_last_active_admin
  before update or delete on public.staff
  for each row execute function public.protect_last_active_admin();
