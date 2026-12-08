-- Opstelling in twee versies (Rob 2026-12-08):
--   1. Eigen opstelling (Wedstrijden › Opstelling): iedereen, alle spelers + 3 gastplekken met een eigen naam; wissels mogen, hoeven niet.
--   2. Opstelling op de wedstrijdkaart: elke coach (spelercoach of coach) bewaart zijn eigen concept en ziet die van de andere coaches;
--      definitief maken kan pas als wisselbeurt 1 en 2 zijn ingevuld. Spelers zien alleen de definitieve.
-- Gastnamen: { "<member-id van de gastplek>": "naam" }.

create or replace function check_gasten(p jsonb) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'ongeldige gastnamen'; end if;
  if exists (select 1 from jsonb_each(p) e
             where jsonb_typeof(e.value) <> 'string' or length(e.value #>> '{}') not between 1 and 30 or e.value #>> '{}' <> btrim(e.value #>> '{}')
                or e.key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                or not exists (select 1 from members m where m.id::text = e.key and m.role = 'gast')) then
    raise exception 'ongeldige gastnamen';
  end if;
end $$;

alter table my_lineups add column if not exists gasten jsonb not null default '{}';
alter table team_lineups add column if not exists gasten jsonb not null default '{}';
-- Op de wedstrijdkaart staat alleen nog de definitieve opstelling in team_lineups; concepten staan per coach apart.
delete from team_lineups where not definitief;

create table if not exists lineup_concepts (
  wedstrijd_id  text not null references matches(id) on delete cascade,
  member_id     uuid not null references members(id) on delete cascade,
  periodes      jsonb not null,
  gasten        jsonb not null default '{}',
  updated_at    timestamptz not null default now(),
  primary key (wedstrijd_id, member_id)
);
alter table lineup_concepts enable row level security;
drop policy if exists lineup_concepts_read on lineup_concepts;
create policy lineup_concepts_read on lineup_concepts for select to authenticated using (can_edit());
revoke all on lineup_concepts from anon, authenticated;
grant select on lineup_concepts to authenticated;
grant all on lineup_concepts to service_role;

-- Eigen opstelling, nu met gastnamen (de oude versie zonder gastnamen vervalt).
drop function if exists save_my_lineup(jsonb);
create or replace function save_my_lineup(p_periodes jsonb, p_gasten jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  perform check_lineup(p_periodes);
  perform check_gasten(coalesce(p_gasten, '{}'));
  insert into my_lineups (member_id, periodes, gasten) values (me, p_periodes, coalesce(p_gasten, '{}'))
  on conflict (member_id) do update set periodes = excluded.periodes, gasten = excluded.gasten, updated_at = now();
end $$;

-- Concept van deze coach voor deze wedstrijd: kan altijd (ook zonder wissels).
create or replace function save_lineup_concept(p_wedstrijd text, p_periodes jsonb, p_gasten jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  if not exists (select 1 from matches where id = p_wedstrijd) then raise exception 'onbekende wedstrijd'; end if;
  perform check_lineup(p_periodes);
  perform check_gasten(coalesce(p_gasten, '{}'));
  insert into lineup_concepts (wedstrijd_id, member_id, periodes, gasten) values (p_wedstrijd, me, p_periodes, coalesce(p_gasten, '{}'))
  on conflict (wedstrijd_id, member_id) do update set periodes = excluded.periodes, gasten = excluded.gasten, updated_at = now();
end $$;

-- Definitief: dan ziet iedereen hem op de wedstrijdkaart. Pas als wisselbeurt 1 en 2 zijn ingevuld. Opnieuw definitief maken vervangt hem.
create or replace function publish_lineup(p_wedstrijd text, p_periodes jsonb, p_gasten jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); w matches;
begin
  select * into w from matches where id = p_wedstrijd;
  if w.id is null then raise exception 'onbekende wedstrijd'; end if;
  if w.afgelast then raise exception 'deze wedstrijd is afgelast'; end if;
  perform check_lineup(p_periodes);
  perform check_gasten(coalesce(p_gasten, '{}'));
  if jsonb_typeof(p_periodes -> 1) <> 'object' or jsonb_typeof(p_periodes -> 2) <> 'object' then
    raise exception 'vul eerst wisselbeurt 1 en 2 in';
  end if;
  insert into team_lineups (wedstrijd_id, periodes, gasten, definitief, updated_by) values (p_wedstrijd, p_periodes, coalesce(p_gasten, '{}'), true, me)
  on conflict (wedstrijd_id) do update set periodes = excluded.periodes, gasten = excluded.gasten, definitief = true, updated_by = me, updated_at = now();
  -- het eigen concept volgt mee, zodat de coach verder werkt vanaf wat hij definitief maakte
  insert into lineup_concepts (wedstrijd_id, member_id, periodes, gasten) values (p_wedstrijd, me, p_periodes, coalesce(p_gasten, '{}'))
  on conflict (wedstrijd_id, member_id) do update set periodes = excluded.periodes, gasten = excluded.gasten, updated_at = now();
  insert into audit_log (actor_id, action, details) values (me, 'opstelling_definitief', jsonb_build_object('wedstrijd', p_wedstrijd));
end $$;

drop function if exists save_team_lineup(text, jsonb, boolean);

revoke execute on function check_gasten(jsonb), save_my_lineup(jsonb, jsonb), save_lineup_concept(text, jsonb, jsonb), publish_lineup(text, jsonb, jsonb)
  from public, anon, authenticated;
grant execute on function save_my_lineup(jsonb, jsonb), save_lineup_concept(text, jsonb, jsonb), publish_lineup(text, jsonb, jsonb) to authenticated;
