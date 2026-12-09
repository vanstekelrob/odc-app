-- Verbeteringen na de seizoenssimulatie (Rob 2026-12-09).
--   Uitslag leegmaken wist de MotM-stemming niet meer: de ronde hangt aan de wedstrijd, niet aan de uitslag.
--     Komt de uitslag terug, dan loopt de stemming door met de stemmen; een ronde zonder stemmen begint opnieuw (48 uur).
--   Verplaatsen naar een andere datum (zonder uitslag) of afgelasten: aanwezigheid (alleen bij een andere datum) en oude stemming weg.
--   Ook een activiteit naar een andere datum: aanwezigheid opnieuw.
--   Een wedstrijd zonder uitslag kan weg (match_delete).
--   "ODC" en schrijfwijzen van de eigen teamnaam ("odc", "O.D.C.", "ODC O23 3") worden geweigerd als tegenstander
--   en bij de overige resultaten (anders een spookwedstrijd of een 9e team in de stand).

-- ───────── Eigen team herkennen ─────────
-- shortcut: alleen de volledige naam of het eerste woord ("ODC"), zonder hoofdletters/leestekens; "ODC 3" of een ander ODC-team mag wel.
create or replace function is_eigen_team(p text) returns boolean
language sql stable set search_path = public, pg_temp as $$
  select regexp_replace(lower(coalesce(p, '')), '[^a-z0-9]', '', 'g') in (
    regexp_replace(lower(t.name), '[^a-z0-9]', '', 'g'),
    regexp_replace(lower(split_part(btrim(t.name), ' ', 1)), '[^a-z0-9]', '', 'g'))
  from team t
$$;

create or replace function check_match(p_datum date, p_tegenstander text, p_thuis boolean) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_datum is null then raise exception 'datum ontbreekt'; end if;
  if p_datum not between current_date - 365 and current_date + 365 then raise exception 'kies een datum binnen een jaar van vandaag'; end if;
  if nullif(btrim(p_tegenstander), '') is null then raise exception 'tegenstander ontbreekt'; end if;
  if is_eigen_team(p_tegenstander) then raise exception 'ODC kan niet tegen zichzelf spelen'; end if;
  if p_thuis is null then raise exception 'kies thuis of uit'; end if;
end $$;

create or replace function check_league_match(p_datum date, p_thuis text, p_uit text, p_voor int, p_tegen int) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_datum is null then raise exception 'datum ontbreekt'; end if;
  if p_datum not between current_date - 365 and current_date + 365 then raise exception 'kies een datum binnen een jaar van vandaag'; end if;
  if nullif(btrim(p_thuis), '') is null or nullif(btrim(p_uit), '') is null then raise exception 'vul beide teams in'; end if;
  if lower(btrim(p_thuis)) = lower(btrim(p_uit)) then raise exception 'een team kan niet tegen zichzelf spelen'; end if;
  if is_eigen_team(p_thuis) or is_eigen_team(p_uit) then
    raise exception 'wedstrijden van ODC staan in het programma, niet bij overige resultaten';
  end if;
  if (p_voor is null) <> (p_tegen is null) then raise exception 'vul beide scores in, of geen van beide'; end if;
  if p_voor not between 0 and 30 or p_tegen not between 0 and 30 then raise exception 'vul een geldige uitslag in'; end if;
end $$;

-- ───────── MotM-ronde hangt aan de wedstrijd ─────────
alter table motm_rounds drop constraint if exists motm_rounds_wedstrijd_id_fkey;
alter table motm_rounds add constraint motm_rounds_wedstrijd_id_fkey foreign key (wedstrijd_id) references matches(id) on delete cascade;

create or replace function motm_open() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  insert into motm_rounds (wedstrijd_id, sluit) values (new.wedstrijd_id, now() + interval '48 hours')
  on conflict (wedstrijd_id) do update set sluit = excluded.sluit, winnaars = null
  where not exists (select 1 from motm_votes v where v.wedstrijd_id = motm_rounds.wedstrijd_id);
  return new;
end $$;

create or replace function motm_vote(p_wedstrijd text, p_keuze uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); r motm_rounds;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  select * into r from motm_rounds where wedstrijd_id = p_wedstrijd;
  if r.wedstrijd_id is null then raise exception 'voor deze wedstrijd is geen stemming'; end if;
  if not exists (select 1 from match_results where wedstrijd_id = p_wedstrijd) then raise exception 'deze wedstrijd heeft geen uitslag'; end if;
  if r.sluit <= now() then raise exception 'het stemmen is gesloten'; end if;
  if not exists (select 1 from members where id = p_keuze and archived_at is null and not is_hidden and role in ('speler', 'spelercoach')) then
    raise exception 'deze persoon is niet kiesbaar';
  end if;
  insert into motm_votes (wedstrijd_id, member_id, keuze) values (p_wedstrijd, me, p_keuze)
  on conflict (wedstrijd_id, member_id) do update set keuze = excluded.keuze, updated_at = now();
end $$;

-- ───────── Verplaatsen, afgelasten, weghalen ─────────
create or replace function match_update(p_id text, p_datum date, p_tijd time, p_tegenstander text, p_thuis boolean, p_locatie text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); w matches;
begin
  select * into w from matches where id = p_id for update;
  if w.id is null then raise exception 'wedstrijd niet gevonden'; end if;
  perform check_match(p_datum, p_tegenstander, p_thuis);
  update matches set datum = p_datum, tijd = p_tijd, tegenstander = btrim(p_tegenstander), thuis = p_thuis, locatie = nullif(btrim(p_locatie), '')
  where id = p_id;
  -- andere dag = opnieuw aanmelden; met een uitslag is het een correctie van de datum en blijft alles staan
  if w.datum <> p_datum and not exists (select 1 from match_results where wedstrijd_id = p_id) then
    delete from attendance where activiteit_id = p_id;
    delete from motm_rounds where wedstrijd_id = p_id;
  end if;
  insert into audit_log (actor_id, action, details)
  values (me, case when w.datum <> p_datum or w.tijd is distinct from p_tijd then 'wedstrijd_verplaatst' else 'wedstrijd_gewijzigd' end,
          jsonb_build_object('tegenstander', btrim(p_tegenstander), 'datum', p_datum, 'was', w.datum));
end $$;

-- Afgelasten of toch laten doorgaan; een wedstrijd met een uitslag kan niet afgelast worden. De aanwezigheid blijft bewaard.
create or replace function match_cancel(p_id text, p_afgelast boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); w matches;
begin
  select * into w from matches where id = p_id for update;
  if w.id is null then raise exception 'wedstrijd niet gevonden'; end if;
  if p_afgelast is null then raise exception 'kies afgelast of niet'; end if;
  if p_afgelast and exists (select 1 from match_results where wedstrijd_id = p_id) then
    raise exception 'deze wedstrijd heeft al een uitslag';
  end if;
  if w.afgelast = p_afgelast then return; end if;
  update matches set afgelast = p_afgelast where id = p_id;
  if p_afgelast then delete from motm_rounds where wedstrijd_id = p_id; end if; -- stemming van een gewiste uitslag
  insert into audit_log (actor_id, action, details)
  values (me, case when p_afgelast then 'wedstrijd_afgelast' else 'wedstrijd_terug' end,
          jsonb_build_object('tegenstander', w.tegenstander, 'datum', w.datum));
end $$;

-- Weghalen kan alleen zonder uitslag. Concepten, rijders en stemming gaan mee (cascade); aanwezigheid en opstelling hier.
create or replace function match_delete(p_id text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); w matches;
begin
  select * into w from matches where id = p_id for update;
  if w.id is null then raise exception 'wedstrijd niet gevonden'; end if;
  if exists (select 1 from match_results where wedstrijd_id = p_id) then raise exception 'deze wedstrijd heeft al een uitslag'; end if;
  delete from attendance where activiteit_id = p_id;
  delete from team_lineups where wedstrijd_id = p_id;
  delete from matches where id = p_id;
  insert into audit_log (actor_id, action, details)
  values (me, 'wedstrijd_weg', jsonb_build_object('tegenstander', w.tegenstander, 'datum', w.datum));
end $$;

create or replace function activity_update(p_id uuid, p_soort text, p_titel text, p_datum date, p_tijd time, p_locatie text)
returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); a activities;
begin
  select * into a from activities where id = p_id for update;
  if a.id is null then raise exception 'activiteit niet gevonden'; end if;
  if activity_start(a.datum, a.tijd) <= now() then raise exception 'deze activiteit is al begonnen'; end if;
  perform check_activity(p_soort, p_titel, p_datum, p_tijd, p_locatie);
  update activities set soort = p_soort, titel = btrim(p_titel), datum = p_datum, tijd = p_tijd, locatie = nullif(btrim(p_locatie), '')
  where id = p_id;
  if a.datum <> p_datum then delete from attendance where activiteit_id = p_id::text; end if; -- andere dag = opnieuw aanmelden
  insert into audit_log (actor_id, action, details)
  values (me, 'activiteit_gewijzigd', jsonb_build_object('titel', btrim(p_titel), 'datum', p_datum));
end $$;

revoke execute on function is_eigen_team(text), match_delete(text) from public, anon, authenticated;
grant execute on function match_delete(text) to authenticated;
