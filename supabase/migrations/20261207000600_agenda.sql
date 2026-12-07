-- Agenda (bouwlijst stap 2): echte activiteiten (training en overig). Wedstrijden komen in stap 3.
-- Iedereen in het team leest; alleen spelercoach en coach maken, wijzigen en afgelasten (via functies, met logboek).
-- Aanwezigheid bij een echte activiteit kan alleen tot het begin en niet als hij is afgelast; dat bewaakt nu de database.
create table if not exists activities (
  id          uuid primary key default gen_random_uuid(),
  soort       text not null check (soort in ('training', 'overig')),
  titel       text not null check (length(titel) between 1 and 60 and titel = btrim(titel)),
  datum       date not null,
  tijd        time,
  locatie     text check (length(locatie) between 1 and 80 and locatie = btrim(locatie)),
  afgelast    boolean not null default false,
  reeks       uuid,  -- gemaakt met "elke week herhalen": zelfde reeks
  created_by  uuid references members(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists activities_datum_idx on activities (datum);
alter table activities enable row level security;

drop policy if exists activities_read on activities;
create policy activities_read on activities for select to authenticated using (is_member());

revoke all on activities from anon, authenticated;
grant select on activities to authenticated;
grant all on activities to service_role;

-- Begin van een activiteit in Nederlandse tijd; zonder tijd: einde van de dag.
create or replace function activity_start(p_datum date, p_tijd time) returns timestamptz
language sql stable set search_path = public, pg_temp as $$
  select (p_datum + coalesce(p_tijd, time '23:59')) at time zone 'Europe/Amsterdam'
$$;

create or replace function require_editor() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me uuid;
begin
  select id into me from members where user_id = auth.uid() and archived_at is null and role in ('spelercoach', 'coach');
  if me is null then raise exception 'alleen voor spelercoach en coach' using errcode = '42501'; end if;
  return me;
end $$;

create or replace function check_activity(p_soort text, p_titel text, p_datum date, p_tijd time, p_locatie text) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_soort is null or p_soort not in ('training', 'overig') then raise exception 'kies Training of Overig'; end if;
  if nullif(btrim(p_titel), '') is null then raise exception 'titel ontbreekt'; end if;
  if p_datum is null then raise exception 'datum ontbreekt'; end if;
  if activity_start(p_datum, p_tijd) <= now() then raise exception 'die datum en tijd zijn al voorbij'; end if;
end $$;

-- Nieuw; met p_tot elke week op dezelfde dag en tijd tot en met p_tot (maximaal een jaar). Geeft het aantal terug.
create or replace function activity_add(p_soort text, p_titel text, p_datum date, p_tijd time, p_locatie text, p_tot date)
returns int
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); r uuid; n int;
begin
  perform check_activity(p_soort, p_titel, p_datum, p_tijd, p_locatie);
  if p_tot is not null and (p_tot < p_datum or p_tot > p_datum + 365) then
    raise exception 'herhalen kan tot maximaal een jaar na de eerste datum';
  end if;
  if p_tot is not null then r := gen_random_uuid(); end if;
  insert into activities (soort, titel, datum, tijd, locatie, reeks, created_by)
  select p_soort, btrim(p_titel), d::date, p_tijd, nullif(btrim(p_locatie), ''), r, me
  from generate_series(p_datum, coalesce(p_tot, p_datum), interval '7 days') d;
  get diagnostics n = row_count;
  insert into audit_log (actor_id, action, details)
  values (me, 'activiteit_nieuw', jsonb_build_object('titel', btrim(p_titel), 'datum', p_datum, 'aantal', n));
  return n;
end $$;

-- Wijzigt alleen deze ene activiteit (niet de hele reeks).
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
  insert into audit_log (actor_id, action, details)
  values (me, 'activiteit_gewijzigd', jsonb_build_object('titel', btrim(p_titel), 'datum', p_datum));
end $$;

-- Afgelasten of toch laten doorgaan. De aanwezigheid blijft bewaard.
create or replace function activity_cancel(p_id uuid, p_afgelast boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); a activities;
begin
  select * into a from activities where id = p_id for update;
  if a.id is null then raise exception 'activiteit niet gevonden'; end if;
  if activity_start(a.datum, a.tijd) <= now() then raise exception 'deze activiteit is al begonnen'; end if;
  if a.afgelast = p_afgelast then return; end if;
  update activities set afgelast = p_afgelast where id = p_id;
  insert into audit_log (actor_id, action, details)
  values (me, case when p_afgelast then 'activiteit_afgelast' else 'activiteit_terug' end,
          jsonb_build_object('titel', a.titel, 'datum', a.datum));
end $$;

-- Aanwezigheid: bij een echte activiteit (uuid) controleert de database afgelast en het begin.
-- shortcut: wedstrijden zijn nog voorbeelddata ('w8'); daar bewaakt de app het begin tot stap 3.
create or replace function set_my_attendance(p_activiteit text, p_status text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); a activities;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('ja', 'nee') then raise exception 'kies Aanwezig of Afwezig'; end if;
  if p_activiteit is null or p_activiteit !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende activiteit'; end if;
  if p_activiteit ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into a from activities where id = p_activiteit::uuid;
    if a.id is null then raise exception 'onbekende activiteit'; end if;
    if a.afgelast then raise exception 'deze activiteit is afgelast'; end if;
    if activity_start(a.datum, a.tijd) <= now() then raise exception 'wijzigen kan tot het begin'; end if;
  end if;
  insert into attendance (member_id, activiteit_id, status) values (me, p_activiteit, p_status)
  on conflict (member_id, activiteit_id) do update set status = excluded.status, updated_at = now();
end $$;

revoke execute on function activity_start(date, time), require_editor(), check_activity(text, text, date, time, text),
  activity_add(text, text, date, time, text, date), activity_update(uuid, text, text, date, time, text),
  activity_cancel(uuid, boolean), set_my_attendance(text, text) from public, anon, authenticated;
grant execute on function activity_add(text, text, date, time, text, date), activity_update(uuid, text, text, date, time, text),
  activity_cancel(uuid, boolean), set_my_attendance(text, text) to authenticated;
