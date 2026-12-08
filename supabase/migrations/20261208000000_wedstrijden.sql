-- Wedstrijden (bouwlijst stap 3): echte wedstrijden van ODC en de overige wedstrijden in de competitie.
-- Iedereen in het team leest; alleen de coach (spelercoach of coach) voegt toe, wijzigt, verplaatst en gelast af (via functies, met logboek).
-- De stand berekent de app uit de uitslagen: die van ODC (match_results) en die van de overige wedstrijden (league_matches).
-- Een datum in het verleden mag: zo kan de coach ook de al gespeelde wedstrijden van dit seizoen invoeren.
create table if not exists matches (
  id            text primary key default gen_random_uuid()::text check (id ~ '^[a-z0-9-]{1,40}$'),
  datum         date not null,
  tijd          time,
  tegenstander  text not null check (length(tegenstander) between 1 and 60 and tegenstander = btrim(tegenstander)),
  thuis         boolean not null,
  locatie       text check (length(locatie) between 1 and 80 and locatie = btrim(locatie)),
  afgelast      boolean not null default false,
  created_by    uuid references members(id) on delete set null,
  created_at    timestamptz not null default now()
);
create index if not exists matches_datum_idx on matches (datum);

create table if not exists league_matches (
  id          uuid primary key default gen_random_uuid(),
  datum       date not null,
  tijd        time,
  thuis       text not null check (length(thuis) between 1 and 60 and thuis = btrim(thuis)),
  uit         text not null check (length(uit) between 1 and 60 and uit = btrim(uit)),
  voor        smallint check (voor between 0 and 30),   -- doelpunten thuisploeg
  tegen       smallint check (tegen between 0 and 30),  -- doelpunten uitploeg
  created_by  uuid references members(id) on delete set null,
  updated_at  timestamptz not null default now(),
  check (lower(thuis) <> lower(uit)),
  check ((voor is null) = (tegen is null))
);
create index if not exists league_matches_datum_idx on league_matches (datum);

alter table matches enable row level security;
alter table league_matches enable row level security;
drop policy if exists matches_read on matches;
create policy matches_read on matches for select to authenticated using (is_member());
drop policy if exists league_matches_read on league_matches;
create policy league_matches_read on league_matches for select to authenticated using (is_member());
revoke all on matches, league_matches from anon, authenticated;
grant select on matches, league_matches to authenticated;
grant all on matches, league_matches to service_role;

-- ───────── Wedstrijden van ODC ─────────
create or replace function check_match(p_datum date, p_tegenstander text, p_thuis boolean) returns void
language plpgsql stable set search_path = public, pg_temp as $$
begin
  if p_datum is null then raise exception 'datum ontbreekt'; end if;
  if p_datum not between current_date - 365 and current_date + 365 then raise exception 'kies een datum binnen een jaar van vandaag'; end if;
  if nullif(btrim(p_tegenstander), '') is null then raise exception 'tegenstander ontbreekt'; end if;
  if lower(btrim(p_tegenstander)) = lower((select name from team)) then raise exception 'ODC kan niet tegen zichzelf spelen'; end if;
  if p_thuis is null then raise exception 'kies thuis of uit'; end if;
end $$;

create or replace function match_add(p_datum date, p_tijd time, p_tegenstander text, p_thuis boolean, p_locatie text) returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); r text;
begin
  perform check_match(p_datum, p_tegenstander, p_thuis);
  insert into matches (datum, tijd, tegenstander, thuis, locatie, created_by)
  values (p_datum, p_tijd, btrim(p_tegenstander), p_thuis, nullif(btrim(p_locatie), ''), me)
  returning id into r;
  insert into audit_log (actor_id, action, details)
  values (me, 'wedstrijd_nieuw', jsonb_build_object('tegenstander', btrim(p_tegenstander), 'datum', p_datum));
  return r;
end $$;

-- Wijzigen en verplaatsen (andere datum of tijd) gaan via dezelfde functie.
create or replace function match_update(p_id text, p_datum date, p_tijd time, p_tegenstander text, p_thuis boolean, p_locatie text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); w matches;
begin
  select * into w from matches where id = p_id for update;
  if w.id is null then raise exception 'wedstrijd niet gevonden'; end if;
  perform check_match(p_datum, p_tegenstander, p_thuis);
  update matches set datum = p_datum, tijd = p_tijd, tegenstander = btrim(p_tegenstander), thuis = p_thuis, locatie = nullif(btrim(p_locatie), '')
  where id = p_id;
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
  insert into audit_log (actor_id, action, details)
  values (me, case when p_afgelast then 'wedstrijd_afgelast' else 'wedstrijd_terug' end,
          jsonb_build_object('tegenstander', w.tegenstander, 'datum', w.datum));
end $$;

-- ───────── Overige wedstrijden in de competitie (zonder ODC) ─────────
create or replace function check_league_match(p_datum date, p_thuis text, p_uit text, p_voor int, p_tegen int) returns void
language plpgsql stable set search_path = public, pg_temp as $$
declare odc text := lower((select name from team));
begin
  if p_datum is null then raise exception 'datum ontbreekt'; end if;
  if p_datum not between current_date - 365 and current_date + 365 then raise exception 'kies een datum binnen een jaar van vandaag'; end if;
  if nullif(btrim(p_thuis), '') is null or nullif(btrim(p_uit), '') is null then raise exception 'vul beide teams in'; end if;
  if lower(btrim(p_thuis)) = lower(btrim(p_uit)) then raise exception 'een team kan niet tegen zichzelf spelen'; end if;
  if odc in (lower(btrim(p_thuis)), lower(btrim(p_uit))) then
    raise exception 'wedstrijden van ODC staan in het programma, niet bij overige resultaten';
  end if;
  if (p_voor is null) <> (p_tegen is null) then raise exception 'vul beide scores in, of geen van beide'; end if;
  if p_voor not between 0 and 30 or p_tegen not between 0 and 30 then raise exception 'vul een geldige uitslag in'; end if;
end $$;

create or replace function league_match_add(p_datum date, p_tijd time, p_thuis text, p_uit text, p_voor int, p_tegen int) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); r uuid;
begin
  perform check_league_match(p_datum, p_thuis, p_uit, p_voor, p_tegen);
  insert into league_matches (datum, tijd, thuis, uit, voor, tegen, created_by)
  values (p_datum, p_tijd, btrim(p_thuis), btrim(p_uit), p_voor, p_tegen, me) returning id into r;
  insert into audit_log (actor_id, action, details)
  values (me, 'competitie_nieuw', jsonb_build_object('thuis', btrim(p_thuis), 'uit', btrim(p_uit), 'datum', p_datum, 'voor', p_voor, 'tegen', p_tegen));
  return r;
end $$;

create or replace function league_match_update(p_id uuid, p_datum date, p_tijd time, p_thuis text, p_uit text, p_voor int, p_tegen int) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  perform check_league_match(p_datum, p_thuis, p_uit, p_voor, p_tegen);
  update league_matches set datum = p_datum, tijd = p_tijd, thuis = btrim(p_thuis), uit = btrim(p_uit), voor = p_voor, tegen = p_tegen, updated_at = now()
  where id = p_id;
  if not found then raise exception 'wedstrijd niet gevonden'; end if;
  insert into audit_log (actor_id, action, details)
  values (me, 'competitie_gewijzigd', jsonb_build_object('thuis', btrim(p_thuis), 'uit', btrim(p_uit), 'datum', p_datum, 'voor', p_voor, 'tegen', p_tegen));
end $$;

create or replace function league_match_delete(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); l league_matches;
begin
  delete from league_matches where id = p_id returning * into l;
  if l.id is null then raise exception 'wedstrijd niet gevonden'; end if;
  insert into audit_log (actor_id, action, details)
  values (me, 'competitie_weg', jsonb_build_object('thuis', l.thuis, 'uit', l.uit, 'datum', l.datum));
end $$;

-- ───────── Aanwezigheid: nu ook bij echte wedstrijden (tot de aftrap, niet als hij is afgelast) ─────────
create or replace function set_my_attendance(p_activiteit text, p_status text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); a activities; w matches;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('ja', 'nee') then raise exception 'kies Aanwezig of Afwezig'; end if;
  if p_activiteit is null or p_activiteit !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende activiteit'; end if;
  if p_activiteit ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
    select * into a from activities where id = p_activiteit::uuid;
  end if;
  if a.id is not null then
    if a.afgelast then raise exception 'deze activiteit is afgelast'; end if;
    if activity_start(a.datum, a.tijd) <= now() then raise exception 'wijzigen kan tot het begin'; end if;
  else
    select * into w from matches where id = p_activiteit;
    if w.id is null then raise exception 'onbekende activiteit'; end if;
    if w.afgelast then raise exception 'deze wedstrijd is afgelast'; end if;
    if activity_start(w.datum, w.tijd) <= now() then raise exception 'wijzigen kan tot de aftrap'; end if;
  end if;
  insert into attendance (member_id, activiteit_id, status) values (me, p_activiteit, p_status)
  on conflict (member_id, activiteit_id) do update set status = excluded.status, updated_at = now();
end $$;

revoke execute on function check_match(date, text, boolean), match_add(date, time, text, boolean, text),
  match_update(text, date, time, text, boolean, text), match_cancel(text, boolean),
  check_league_match(date, text, text, int, int), league_match_add(date, time, text, text, int, int),
  league_match_update(uuid, date, time, text, text, int, int), league_match_delete(uuid),
  set_my_attendance(text, text) from public, anon, authenticated;
grant execute on function match_add(date, time, text, boolean, text), match_update(text, date, time, text, boolean, text),
  match_cancel(text, boolean), league_match_add(date, time, text, text, int, int),
  league_match_update(uuid, date, time, text, text, int, int), league_match_delete(uuid),
  set_my_attendance(text, text) to authenticated;

-- ───────── Uitslag: zelfde als in 20261207001200, maar alleen voor een echte wedstrijd die niet is afgelast en niet in de toekomst ligt ─────────
create or replace function set_match_result(p_wedstrijd text, p_voor int, p_tegen int, p_goals jsonb, p_kaarten jsonb default null) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); g jsonb; i int := 0; d uuid; a uuid; k text; w matches;
begin
  if p_wedstrijd is null or p_wedstrijd !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende wedstrijd'; end if;
  select * into w from matches where id = p_wedstrijd;
  if w.id is null then raise exception 'onbekende wedstrijd'; end if;
  if w.afgelast then raise exception 'deze wedstrijd is afgelast'; end if;
  if w.datum > current_date then raise exception 'de uitslag kan pas vanaf de wedstrijddag'; end if;
  if p_voor is null or p_tegen is null or p_voor not between 0 and 30 or p_tegen not between 0 and 30 then
    raise exception 'vul een geldige eindstand in';
  end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) <> p_voor then
    raise exception 'vul bij elk doelpunt in wie scoorde';
  end if;
  if p_kaarten is not null and (jsonb_typeof(p_kaarten) <> 'array' or jsonb_array_length(p_kaarten) > 30) then
    raise exception 'ongeldige kaarten';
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
  if p_kaarten is not null then
    delete from match_cards where wedstrijd_id = p_wedstrijd;
    i := 0;
    for g in select value from jsonb_array_elements(p_kaarten) loop
      i := i + 1;
      if jsonb_typeof(g) <> 'object' then raise exception 'ongeldige kaart'; end if;
      begin d := (g ->> 'speler')::uuid;
      exception when invalid_text_representation then raise exception 'ongeldige kaart';
      end;
      k := g ->> 'kleur';
      if d is null or k is null or k not in ('geel', 'rood') then raise exception 'kies bij elke kaart een speler en geel of rood'; end if;
      if not exists (select 1 from members where id = d and archived_at is null and role in ('speler', 'spelercoach', 'gast')) then
        raise exception 'alleen spelers en gastplekken kunnen een kaart krijgen';
      end if;
      insert into match_cards (wedstrijd_id, nr, member_id, kleur) values (p_wedstrijd, i, d, k);
    end loop;
    if exists (select 1 from match_cards where wedstrijd_id = p_wedstrijd group by member_id
               having count(*) filter (where kleur = 'geel') > 2 or count(*) filter (where kleur = 'rood') > 1) then
      raise exception 'een speler kan per wedstrijd hoogstens 2 gele en 1 rode kaart krijgen';
    end if;
    -- Kaartboetes van deze wedstrijd opnieuw maken (gastplekken krijgen geen boetes).
    delete from fines where wedstrijd_id = p_wedstrijd;
    insert into fines (member_id, type_id, naam, bedrag, door, wedstrijd_id)
    select c.member_id, t.id, t.naam, t.bedrag, me, p_wedstrijd
    from match_cards c
    join members m on m.id = c.member_id and m.role in ('speler', 'spelercoach')
    join fine_types t on t.kaart = c.kleur
    where c.wedstrijd_id = p_wedstrijd
    order by c.nr;
  end if;
  insert into audit_log (actor_id, action, details)
  values (me, 'uitslag', jsonb_build_object('wedstrijd', p_wedstrijd, 'voor', p_voor, 'tegen', p_tegen));
end $$;

revoke execute on function set_match_result(text, int, int, jsonb, jsonb) from public, anon, authenticated;
grant execute on function set_match_result(text, int, int, jsonb, jsonb) to authenticated;
