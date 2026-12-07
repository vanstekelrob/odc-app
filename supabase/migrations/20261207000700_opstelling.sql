-- Opstelling (verzoek Rob 2026-12-07): voorkeursposities in het profiel, de opstelling van de trainer per wedstrijd
-- (concept of definitief) en een eigen opstelling per account om mee te schuiven.
-- Een opstelling heeft 4 periodes: begin, wisselbeurt 1, 2 en 3. Elke periode is { "K": "<member-uuid>", "LA": ..., ... }
-- (11 plekken van de 4-3-3, een lege plek ontbreekt). Periode 2-4 mag null zijn: dan geldt de vorige periode.

-- ───────── Voorkeursposities (8 keuzes; CV vult CVL/CVR, M vult ML/MC/MR) ─────────
alter table members add column if not exists pos1 text check (pos1 in ('K', 'LA', 'CV', 'RA', 'M', 'LB', 'SP', 'RB'));
alter table members add column if not exists pos2 text check (pos2 in ('K', 'LA', 'CV', 'RA', 'M', 'LB', 'SP', 'RB'));
do $$ begin
  alter table members add constraint members_pos_verschillend check (pos1 is distinct from pos2 or pos1 is null);
exception when duplicate_object then null; end $$;

create or replace function set_my_positions(p_pos1 text, p_pos2 text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_pos1 is null or p_pos2 is null then raise exception 'kies een 1e en een 2e positie'; end if;
  if p_pos1 = p_pos2 then raise exception 'kies twee verschillende posities'; end if;
  if p_pos1 not in ('K', 'LA', 'CV', 'RA', 'M', 'LB', 'SP', 'RB') or p_pos2 not in ('K', 'LA', 'CV', 'RA', 'M', 'LB', 'SP', 'RB') then
    raise exception 'onbekende positie';
  end if;
  update members set pos1 = p_pos1, pos2 = p_pos2 where id = me;
end $$;

-- ───────── Opstellingen ─────────
-- shortcut: wedstrijd_id is de id uit de voorbeelddata ('w8') tot de wedstrijden in stap 3 een eigen tabel krijgen.
create table if not exists team_lineups (
  wedstrijd_id  text primary key check (wedstrijd_id ~ '^[a-z0-9-]{1,40}$'),
  periodes      jsonb not null,
  definitief    boolean not null default false,
  updated_by    uuid references members(id) on delete set null,
  updated_at    timestamptz not null default now()
);
create table if not exists my_lineups (
  member_id   uuid primary key references members(id) on delete cascade,
  periodes    jsonb not null,
  updated_at  timestamptz not null default now()
);
alter table team_lineups enable row level security;
alter table my_lineups enable row level security;

-- Spelers zien de opstelling pas als hij definitief is; spelercoach en coach zien ook het concept.
drop policy if exists team_lineups_read on team_lineups;
create policy team_lineups_read on team_lineups for select to authenticated using (is_member() and (definitief or can_edit()));
drop policy if exists my_lineups_read on my_lineups;
create policy my_lineups_read on my_lineups for select to authenticated using (member_id = my_member_id());

revoke all on team_lineups, my_lineups from anon, authenticated;
grant select on team_lineups, my_lineups to authenticated;
grant all on team_lineups, my_lineups to service_role;

-- Controle van de vorm: precies 4 periodes; de eerste is een object, de rest object of null; alleen bekende plekken;
-- alleen actieve spelers, spelercoaches en gastplekken; niemand twee keer in dezelfde periode.
create or replace function check_lineup(p jsonb) returns void
language plpgsql stable set search_path = public, pg_temp as $$
declare per jsonb; i int; ids text[];
begin
  if p is null or jsonb_typeof(p) <> 'array' or jsonb_array_length(p) <> 4 then raise exception 'ongeldige opstelling'; end if;
  for i in 0..3 loop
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

create or replace function save_team_lineup(p_wedstrijd text, p_periodes jsonb, p_definitief boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); was boolean;
begin
  if p_wedstrijd is null or p_wedstrijd !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende wedstrijd'; end if;
  perform check_lineup(p_periodes);
  select definitief into was from team_lineups where wedstrijd_id = p_wedstrijd;
  insert into team_lineups (wedstrijd_id, periodes, definitief, updated_by) values (p_wedstrijd, p_periodes, coalesce(p_definitief, false), me)
  on conflict (wedstrijd_id) do update set periodes = excluded.periodes, definitief = excluded.definitief, updated_by = me, updated_at = now();
  if coalesce(p_definitief, false) is distinct from coalesce(was, false) then
    insert into audit_log (actor_id, action, details)
    values (me, case when p_definitief then 'opstelling_definitief' else 'opstelling_concept' end, jsonb_build_object('wedstrijd', p_wedstrijd));
  end if;
end $$;

create or replace function save_my_lineup(p_periodes jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  perform check_lineup(p_periodes);
  insert into my_lineups (member_id, periodes) values (me, p_periodes)
  on conflict (member_id) do update set periodes = excluded.periodes, updated_at = now();
end $$;

revoke execute on function set_my_positions(text, text), check_lineup(jsonb), save_team_lineup(text, jsonb, boolean), save_my_lineup(jsonb)
  from public, anon, authenticated;
grant execute on function set_my_positions(text, text), save_team_lineup(text, jsonb, boolean), save_my_lineup(jsonb) to authenticated;
