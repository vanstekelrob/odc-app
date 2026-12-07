-- Fix: Supabase (pg_safeupdate) weigert een UPDATE zonder WHERE bij aanroepen via de API,
-- waardoor "Nieuwe code maken" faalde met "UPDATE requires a WHERE clause". team_secrets heeft één rij (id = true).
create or replace function admin_new_team_code() returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); code text := new_team_code();
begin
  update team_secrets set join_code = code, code_updated_at = now() where id;
  insert into audit_log (actor_id, action) values (me, 'teamcode_vernieuwd');
  return code;
end $$;

revoke execute on function admin_new_team_code() from public, anon;
grant execute on function admin_new_team_code() to authenticated;
