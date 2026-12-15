-- Wissel 3 vervalt (Rob 2026-12-15): een wedstrijd duurt 90 minuten (2 × 45) en een wisselbeurt altijd 30 minuten,
-- dus er zijn drie periodes: Begin (0-30), Wissel 1 (30-60) en Wissel 2 (60-90).
-- De opstelling blijft een lijst van 4 periodes (geen vormverandering); de laatste plek is altijd leeg.
-- Terugdraaien: check_lineup herstellen uit 20261207000700. De gewiste Wissel 3-gegevens zijn dan weg:
-- bewaar op live eerst een export van team_lineups, my_lineups en lineup_concepts.

create or replace function check_lineup(p jsonb) returns void
language plpgsql stable set search_path = public, pg_temp as $$
declare per jsonb; i int; ids text[];
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 4 then raise exception 'ongeldige opstelling'; end if;
  if jsonb_typeof(p -> 3) <> 'null' then raise exception 'wissel 3 bestaat niet meer'; end if;
  for i in 0..2 loop
    per := p -> i;
    if jsonb_typeof(per) = 'null' and i > 0 then continue; end if;
    if jsonb_typeof(per) <> 'object' then raise exception 'ongeldige opstelling'; end if;
    if exists (select 1 from jsonb_each(per) e
               where e.key not in ('K', 'LA', 'CVL', 'CVR', 'RA', 'ML', 'MC', 'MR', 'LB', 'SP', 'RB')
                  or jsonb_typeof(e.value) <> 'string'
                  or e.value #>> '{}' !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$') then
      raise exception 'ongeldige opstelling';
    end if;
    select array_agg(value #>> '{}') into ids from jsonb_each(per);
    if ids is null then continue; end if;
    if cardinality(ids) <> (select count(distinct x) from unnest(ids) x) then raise exception 'iemand staat twee keer in de opstelling'; end if;
    if (select count(*) from members where id::text = any (ids) and archived_at is null
        and role in ('speler', 'spelercoach', 'gast')) <> cardinality(ids) then
      raise exception 'alleen spelers en gastplekken kunnen in de opstelling';
    end if;
  end loop;
end $$;
revoke execute on function check_lineup(jsonb) from public, anon, authenticated;

-- Bestaande opstellingen: Wissel 3 leegmaken (de rest blijft staan).
update team_lineups set periodes = jsonb_set(periodes, '{3}', 'null') where jsonb_typeof(periodes -> 3) <> 'null';
update my_lineups set periodes = jsonb_set(periodes, '{3}', 'null') where jsonb_typeof(periodes -> 3) <> 'null';
update lineup_concepts set periodes = jsonb_set(periodes, '{3}', 'null') where jsonb_typeof(periodes -> 3) <> 'null';
