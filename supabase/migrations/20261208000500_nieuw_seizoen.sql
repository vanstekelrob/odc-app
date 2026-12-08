-- Nieuw seizoen (Rob 2026-12-08): alles van het seizoen weer naar 0, zonder Excel-export. Alleen admins, met getypte bevestiging.
-- Weg: uitslagen, doelpunten, assists, kaarten, correcties, boetes, kratjes, wedstrijden (programma), overige resultaten,
--      opstellingen van de wedstrijdkaart, agenda (activiteiten), aanwezigheid, polls en gelezen meldingen.
-- Blijft: accounts, rollen, admins, teamcode, boetelijst, foto's, posities, eigen opstellingen, homepage-indeling en het logboek.
create or replace function season_reset(p_bevestig text) returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); n jsonb;
begin
  if lower(btrim(coalesce(p_bevestig, ''))) <> 'nieuw seizoen' then raise exception 'typ "nieuw seizoen" om te bevestigen'; end if;
  n := jsonb_build_object(
    'uitslagen', (select count(*) from match_results), 'wedstrijden', (select count(*) from matches),
    'overige', (select count(*) from league_matches), 'boetes', (select count(*) from fines), 'kratjes', (select count(*) from crates),
    'activiteiten', (select count(*) from activities), 'polls', (select count(*) from polls));
  -- "where true": een delete zonder where wordt door de API-beveiliging (safeupdate) geweigerd
  delete from match_cards where true; delete from match_goals where true; delete from match_results where true;
  delete from stat_corrections where true; delete from fines where true; delete from crates where true;
  delete from team_lineups where true; delete from lineup_concepts where true; delete from matches where true;
  delete from league_matches where true; delete from attendance where true; delete from activities where true;
  delete from poll_votes where true; delete from polls where true; delete from notification_reads where true;
  insert into audit_log (actor_id, action, details) values (me, 'nieuw_seizoen', n);
  return n;
end $$;
revoke execute on function season_reset(text) from public, anon, authenticated;
grant execute on function season_reset(text) to authenticated;
