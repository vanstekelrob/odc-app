-- Kaarten handmatig corrigeren met + en − (spelercoach en coach), net als goals en assists.
-- Een correctie is voor kaarten van vóór de app of een vergissing: er komt geen boete bij.
alter table stat_corrections add column if not exists geel int not null default 0;
alter table stat_corrections add column if not exists rood int not null default 0;

create or replace function adjust_stat(p_member uuid, p_kind text, p_delta int) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  if p_kind is null or p_kind not in ('goals', 'assists', 'geel', 'rood') then raise exception 'kies goals, assists, geel of rood'; end if;
  if p_delta is null or p_delta not in (-1, 1) then raise exception 'alleen +1 of −1'; end if;
  perform require_player(p_member);
  insert into stat_corrections (member_id, goals, assists, geel, rood)
  values (p_member, (p_kind = 'goals')::int * p_delta, (p_kind = 'assists')::int * p_delta, (p_kind = 'geel')::int * p_delta, (p_kind = 'rood')::int * p_delta)
  on conflict (member_id) do update set
    goals = stat_corrections.goals + excluded.goals, assists = stat_corrections.assists + excluded.assists,
    geel = stat_corrections.geel + excluded.geel, rood = stat_corrections.rood + excluded.rood;
  insert into audit_log (actor_id, action, target_id, details) values (me, 'correctie', p_member, jsonb_build_object('soort', p_kind, 'delta', p_delta));
end $$;

revoke execute on function adjust_stat(uuid, text, int) from public, anon, authenticated;
grant execute on function adjust_stat(uuid, text, int) to authenticated;
