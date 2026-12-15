-- ODCorito (Rob 2026-12-15): voorspelspel op de wedstrijden van ODC O23-3. Iedereen met een account doet mee.
-- Per wedstrijd: einduitslag en ruststand, tot de aftrap (datum + tijd in Europe/Amsterdam); zonder aftraptijd nog niet.
-- Per seizoenshelft: drie topscorers (drie verschillende spelers of spelercoaches). De 2e seizoenshelft begint bij de eerste
-- wedstrijd tegen een tegenstander die ODC dit seizoen al trof (afgelaste wedstrijden tellen niet). Kiezen kan tot de eerste
-- aftrap van de helft; wie dan nog niets koos (bijvoorbeeld een nieuw lid), mag later nog kiezen: dat telt vanaf de
-- eerstvolgende aftrap. Is de helft begonnen, dan ligt een gemaakte keuze vast tot de volgende helft.
-- Zichtbaarheid (RLS): een uitslagvoorspelling is voor de aftrap alleen voor jezelf zichtbaar, daarna voor iedereen;
-- een topscorerkeuze voor de start van de helft alleen voor jezelf, daarna voor iedereen. Heeft een wedstrijd een uitslag, dan zijn
-- de voorspellingen ervan altijd zichtbaar (ook als de aftraptijd daarna is leeggemaakt).
-- Punten en klassement rekent de app (stats.js); hier staan alleen de keuzes.
-- Nieuw seizoen: season_reset verwijdert de wedstrijden (de voorspellingen gaan mee, cascade) en leegt de topscorers.

create table if not exists odc_voorspellingen (
  member_id     uuid not null references members(id) on delete cascade,
  wedstrijd_id  text not null references matches(id) on delete cascade,
  voor          int not null check (voor between 0 and 30),
  tegen         int not null check (tegen between 0 and 30),
  rust_voor     int not null check (rust_voor between 0 and 30),
  rust_tegen    int not null check (rust_tegen between 0 and 30),
  updated_at    timestamptz not null default now(),
  primary key (member_id, wedstrijd_id),
  check (rust_voor <= voor and rust_tegen <= tegen)
);
create index if not exists odc_voorspellingen_wedstrijd_idx on odc_voorspellingen (wedstrijd_id);

create table if not exists odc_topscorers (
  member_id   uuid not null references members(id) on delete cascade,
  helft       smallint not null check (helft in (1, 2)),
  -- een definitief verwijderd lid laat een lege plek achter (geen punten meer), de rest van de keuze blijft staan
  top1        uuid references members(id) on delete set null,
  top2        uuid references members(id) on delete set null,
  top3        uuid references members(id) on delete set null,
  gekozen_op  timestamptz not null default now(),
  primary key (member_id, helft),
  check (top1 <> top2 and top1 <> top3 and top2 <> top3)
);

-- Aftrap van een wedstrijd als tijdstip; leeg als de aftraptijd (nog) niet bekend is of de wedstrijd niet bestaat.
create or replace function odc_aftrap(p_wedstrijd text) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  select (datum + tijd) at time zone 'Europe/Amsterdam' from matches where id = p_wedstrijd and tijd is not null and is_member()
$$;
-- Start van seizoenshelft 1 of 2 (zonder aftraptijd: middernacht van die dag); leeg als die helft nog niet op het programma staat.
-- Helft 1: de eerste niet-afgelaste wedstrijd. Helft 2: de eerste wedstrijd tegen een tegenstander die al eerder op het programma stond.
create or replace function odc_helft_start(p_helft int) returns timestamptz
language sql stable security definer set search_path = public, pg_temp as $$
  with m as (select lower(btrim(tegenstander)) t, (datum + coalesce(tijd, time '00:00')) at time zone 'Europe/Amsterdam' s
             from matches where not afgelast and is_member())
  select case p_helft when 1 then (select min(s) from m)
    when 2 then (select min(s) from m where exists (select 1 from m e where e.t = m.t and e.s < m.s)) end
$$;
-- De leespolicies roepen deze functies aan als de lezer zelf: leden moeten ze dus mogen uitvoeren.
revoke execute on function odc_aftrap(text) from public, anon;
grant execute on function odc_aftrap(text) to authenticated;
revoke execute on function odc_helft_start(int) from public, anon;
grant execute on function odc_helft_start(int) to authenticated;

alter table odc_voorspellingen enable row level security;
drop policy if exists odc_voorspellingen_read on odc_voorspellingen;
create policy odc_voorspellingen_read on odc_voorspellingen for select to authenticated
  using (is_member() and (member_id = my_member_id() or coalesce(now() >= odc_aftrap(wedstrijd_id), false)
    or exists (select 1 from match_results r where r.wedstrijd_id = odc_voorspellingen.wedstrijd_id)));
revoke all on odc_voorspellingen from anon, authenticated;
grant select on odc_voorspellingen to authenticated;
grant all on odc_voorspellingen to service_role;

alter table odc_topscorers enable row level security;
drop policy if exists odc_topscorers_read on odc_topscorers;
create policy odc_topscorers_read on odc_topscorers for select to authenticated
  using (is_member() and (member_id = my_member_id() or coalesce(now() >= odc_helft_start(helft), false)));
revoke all on odc_topscorers from anon, authenticated;
grant select on odc_topscorers to authenticated;
grant all on odc_topscorers to service_role;

-- Uitslagvoorspelling opslaan of wijzigen (alleen je eigen, tot de aftrap).
create or replace function set_odc_voorspelling(p_wedstrijd text, p_voor int, p_tegen int, p_rust_voor int, p_rust_tegen int) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); w matches; a timestamptz;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  select * into w from matches where id = p_wedstrijd;
  if w.id is null then raise exception 'onbekende wedstrijd'; end if;
  if w.afgelast then raise exception 'deze wedstrijd is afgelast'; end if;
  if exists (select 1 from match_results where wedstrijd_id = p_wedstrijd) then raise exception 'deze wedstrijd heeft al een uitslag'; end if;
  a := odc_aftrap(p_wedstrijd);
  if a is null then raise exception 'de aftraptijd is nog niet bekend; voorspellen kan zodra die er is'; end if;
  if now() >= a then raise exception 'voorspellen kan tot de aftrap'; end if;
  if p_voor is null or p_tegen is null or p_voor not between 0 and 30 or p_tegen not between 0 and 30 then raise exception 'vul een geldige einduitslag in'; end if;
  if p_rust_voor is null or p_rust_tegen is null or p_rust_voor not between 0 and 30 or p_rust_tegen not between 0 and 30 then raise exception 'vul een geldige ruststand in'; end if;
  if p_rust_voor > p_voor or p_rust_tegen > p_tegen then raise exception 'de ruststand kan niet hoger zijn dan de einduitslag'; end if;
  insert into odc_voorspellingen (member_id, wedstrijd_id, voor, tegen, rust_voor, rust_tegen)
  values (me, p_wedstrijd, p_voor, p_tegen, p_rust_voor, p_rust_tegen)
  on conflict (member_id, wedstrijd_id) do update set voor = excluded.voor, tegen = excluded.tegen, rust_voor = excluded.rust_voor,
    rust_tegen = excluded.rust_tegen, updated_at = now();
end $$;

-- Eigen uitslagvoorspelling verwijderen (tot de aftrap).
create or replace function clear_odc_voorspelling(p_wedstrijd text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); a timestamptz := odc_aftrap(p_wedstrijd);
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if a is not null and now() >= a then raise exception 'voorspellen kan tot de aftrap'; end if;
  delete from odc_voorspellingen where member_id = me and wedstrijd_id = p_wedstrijd;
  if not found then raise exception 'je hebt voor deze wedstrijd niets voorspeld'; end if;
end $$;

-- Drie topscorers kiezen voor de seizoenshelft van de eerstvolgende wedstrijd. Geeft die helft terug.
create or replace function set_odc_topscorers(p_top uuid[]) returns int
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); h2 timestamptz := odc_helft_start(2); volgende timestamptz; h int;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  select min((datum + coalesce(tijd, time '00:00')) at time zone 'Europe/Amsterdam') into volgende
    from matches where not afgelast and (datum + coalesce(tijd, time '00:00')) at time zone 'Europe/Amsterdam' > now();
  if volgende is null then raise exception 'er staat dit seizoen geen wedstrijd meer op het programma'; end if;
  h := case when h2 is not null and volgende >= h2 then 2 else 1 end;
  if exists (select 1 from odc_topscorers where member_id = me and helft = h) and now() >= odc_helft_start(h) then
    raise exception 'je topscorers liggen vast tot %', case h when 1 then 'de 2e seizoenshelft' else 'het einde van het seizoen' end;
  end if;
  if p_top is null or cardinality(p_top) <> 3 or array_position(p_top, null) is not null
     or (select count(distinct x) from unnest(p_top) x) <> 3 then
    raise exception 'kies drie verschillende topscorers';
  end if;
  if (select count(*) from members where id = any (p_top) and archived_at is null and role in ('speler', 'spelercoach')) <> 3 then
    raise exception 'alleen spelers en spelercoaches kunnen topscorer zijn';
  end if;
  insert into odc_topscorers (member_id, helft, top1, top2, top3) values (me, h, p_top[1], p_top[2], p_top[3])
  on conflict (member_id, helft) do update set top1 = excluded.top1, top2 = excluded.top2, top3 = excluded.top3, gekozen_op = now();
  return h;
end $$;

revoke execute on function set_odc_voorspelling(text, int, int, int, int) from public, anon, authenticated;
grant execute on function set_odc_voorspelling(text, int, int, int, int) to authenticated;
revoke execute on function clear_odc_voorspelling(text) from public, anon, authenticated;
grant execute on function clear_odc_voorspelling(text) to authenticated;
revoke execute on function set_odc_topscorers(uuid[]) from public, anon, authenticated;
grant execute on function set_odc_topscorers(uuid[]) to authenticated;

-- Nieuw seizoen: zoals in 20261208000500_nieuw_seizoen.sql, plus de ODCorito-topscorers (die hangen niet aan een wedstrijd).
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
  delete from odc_topscorers where true;
  insert into audit_log (actor_id, action, details) values (me, 'nieuw_seizoen', n);
  return n;
end $$;
revoke execute on function season_reset(text) from public, anon, authenticated;
grant execute on function season_reset(text) to authenticated;
