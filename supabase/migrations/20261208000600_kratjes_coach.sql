-- Kratjes: ook coaches halen kratjes, net als boetes en toepen; trainers niet (Rob 2026-12-08).
-- require_player blijft voor de statistieken (kaartcorrecties): daar doen coaches niet mee.
create or replace function crate_add(p_member uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  if not exists (select 1 from members where id = p_member and archived_at is null and role in ('speler', 'spelercoach', 'coach')) then
    raise exception 'alleen voor spelers, spelercoaches en coaches';
  end if;
  insert into crates (member_id, door) values (p_member, me);
  insert into audit_log (actor_id, action, target_id) values (me, 'kratje_plus', p_member);
end $$;

revoke execute on function crate_add(uuid) from public, anon;
grant execute on function crate_add(uuid) to authenticated;
