-- Kratjes en uitslagen (verzoek Rob 2026-12-07). Alles leesbaar voor het team; schrijven alleen door spelercoach en coach
-- via functies, met logboek.
--   Kratjes: + registreert een kratje, − haalt het laatste kratje van die speler weg.
--   Uitslag: eindstand en per doelpunt van ODC wie scoorde (of eigen doelpunt tegenstander) en wie de assist gaf.
--   Correcties: los + en − per speler voor goals en assists, voor als er bij de uitslag iets misging.

create table if not exists crates (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references members(id) on delete cascade,
  datum       date not null default (now() at time zone 'Europe/Amsterdam')::date,
  door        uuid references members(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists crates_member_idx on crates (member_id, id desc);

-- shortcut: wedstrijd_id is de id uit de voorbeelddata ('w8') tot de wedstrijden in stap 3 een eigen tabel krijgen;
-- daarom controleert de database nog niet of de wedstrijd al gespeeld is (dat doet de app).
create table if not exists match_results (
  wedstrijd_id  text primary key check (wedstrijd_id ~ '^[a-z0-9-]{1,40}$'),
  voor          int not null check (voor between 0 and 30),
  tegen         int not null check (tegen between 0 and 30),
  updated_by    uuid references members(id) on delete set null,
  updated_at    timestamptz not null default now()
);
create table if not exists match_goals (
  wedstrijd_id  text not null references match_results(wedstrijd_id) on delete cascade,
  nr            int not null check (nr between 1 and 30),
  door          uuid references members(id) on delete set null,   -- null = eigen doelpunt van de tegenstander
  assist        uuid references members(id) on delete set null,   -- null = geen of onbekend
  primary key (wedstrijd_id, nr)
);
create table if not exists stat_corrections (
  member_id  uuid primary key references members(id) on delete cascade,
  goals      int not null default 0,
  assists    int not null default 0
);

alter table crates enable row level security;
alter table match_results enable row level security;
alter table match_goals enable row level security;
alter table stat_corrections enable row level security;
drop policy if exists crates_read on crates;
create policy crates_read on crates for select to authenticated using (is_member());
drop policy if exists match_results_read on match_results;
create policy match_results_read on match_results for select to authenticated using (is_member());
drop policy if exists match_goals_read on match_goals;
create policy match_goals_read on match_goals for select to authenticated using (is_member());
drop policy if exists stat_corrections_read on stat_corrections;
create policy stat_corrections_read on stat_corrections for select to authenticated using (is_member());

revoke all on crates, match_results, match_goals, stat_corrections from anon, authenticated;
grant select on crates, match_results, match_goals, stat_corrections to authenticated;
grant all on crates, match_results, match_goals, stat_corrections to service_role;

-- Alleen spelers en spelercoaches halen kratjes en staan in de ranglijsten (coaches en gastplekken niet).
create or replace function require_player(p_member uuid) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if not exists (select 1 from members where id = p_member and archived_at is null and role in ('speler', 'spelercoach')) then
    raise exception 'alleen voor spelers en spelercoaches';
  end if;
end $$;

create or replace function crate_add(p_member uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  perform require_player(p_member);
  insert into crates (member_id, door) values (p_member, me);
  insert into audit_log (actor_id, action, target_id) values (me, 'kratje_plus', p_member);
end $$;

create or replace function crate_remove(p_member uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); last_id bigint;
begin
  select id into last_id from crates where member_id = p_member order by id desc limit 1 for update;
  if last_id is null then raise exception 'deze speler heeft geen kratjes'; end if;
  delete from crates where id = last_id;
  insert into audit_log (actor_id, action, target_id) values (me, 'kratje_min', p_member);
end $$;

-- p_goals: [{ "door": "<uuid>" | null, "assist": "<uuid>" | null }, ...], precies zoveel als de eigen score.
create or replace function set_match_result(p_wedstrijd text, p_voor int, p_tegen int, p_goals jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); g jsonb; i int := 0; d uuid; a uuid;
begin
  if p_wedstrijd is null or p_wedstrijd !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende wedstrijd'; end if;
  if p_voor is null or p_tegen is null or p_voor not between 0 and 30 or p_tegen not between 0 and 30 then
    raise exception 'vul een geldige eindstand in';
  end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) <> p_voor then
    raise exception 'vul bij elk doelpunt in wie scoorde';
  end if;
  insert into match_results (wedstrijd_id, voor, tegen, updated_by) values (p_wedstrijd, p_voor, p_tegen, me)
  on conflict (wedstrijd_id) do update set voor = excluded.voor, tegen = excluded.tegen, updated_by = me, updated_at = now();
  delete from match_goals where wedstrijd_id = p_wedstrijd;
  for g in select value from jsonb_array_elements(p_goals) loop
    i := i + 1;
    if jsonb_typeof(g) <> 'object' then raise exception 'ongeldig doelpunt'; end if;
    begin
      d := nullif(g ->> 'door', '')::uuid; a := nullif(g ->> 'assist', '')::uuid;
    exception when invalid_text_representation then raise exception 'ongeldig doelpunt';
    end;
    if d is null and a is not null then raise exception 'een eigen doelpunt van de tegenstander heeft geen assist'; end if;
    if a = d then raise exception 'scorer en assist kunnen niet dezelfde zijn'; end if;
    if (d is not null and not exists (select 1 from members where id = d and archived_at is null and role in ('speler', 'spelercoach', 'gast')))
       or (a is not null and not exists (select 1 from members where id = a and archived_at is null and role in ('speler', 'spelercoach', 'gast'))) then
      raise exception 'alleen spelers en gastplekken kunnen scoren of een assist geven';
    end if;
    insert into match_goals (wedstrijd_id, nr, door, assist) values (p_wedstrijd, i, d, a);
  end loop;
  insert into audit_log (actor_id, action, details)
  values (me, 'uitslag', jsonb_build_object('wedstrijd', p_wedstrijd, 'voor', p_voor, 'tegen', p_tegen));
end $$;

create or replace function adjust_stat(p_member uuid, p_kind text, p_delta int) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  if p_kind is null or p_kind not in ('goals', 'assists') then raise exception 'kies goals of assists'; end if;
  if p_delta is null or p_delta not in (-1, 1) then raise exception 'alleen +1 of −1'; end if;
  perform require_player(p_member);
  insert into stat_corrections (member_id, goals, assists)
  values (p_member, case when p_kind = 'goals' then p_delta else 0 end, case when p_kind = 'assists' then p_delta else 0 end)
  on conflict (member_id) do update set
    goals = stat_corrections.goals + case when p_kind = 'goals' then p_delta else 0 end,
    assists = stat_corrections.assists + case when p_kind = 'assists' then p_delta else 0 end;
  insert into audit_log (actor_id, action, target_id, details) values (me, 'correctie', p_member, jsonb_build_object('soort', p_kind, 'delta', p_delta));
end $$;

revoke execute on function require_player(uuid), crate_add(uuid), crate_remove(uuid), set_match_result(text, int, int, jsonb),
  adjust_stat(uuid, text, int) from public, anon, authenticated;
grant execute on function crate_add(uuid), crate_remove(uuid), set_match_result(text, int, int, jsonb), adjust_stat(uuid, text, int) to authenticated;
