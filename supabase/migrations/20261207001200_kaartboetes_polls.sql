-- Verzoek Rob 2026-12-07:
--   1. Een gele of rode kaart bij de uitslag geeft automatisch de boete Geel of Rood.
--   2. De boetelijst aanpassen in de app (spelercoach/coach): bedrag of naam wijzigen, boete toevoegen of weghalen.
--   3. Polls: spelercoach/coach maakt een poll met een deadline; iedereen stemt en mag zijn stem wijzigen tot de deadline.

-- ───────── Kaartboetes ─────────
-- Een boete die uit een kaart komt, onthoudt de wedstrijd; bij een nieuwe uitslag van die wedstrijd worden ze opnieuw gemaakt.
alter table fines add column if not exists wedstrijd_id text;
-- Welke boete bij een kaart hoort; die twee kunnen niet weg uit de lijst.
alter table fine_types add column if not exists kaart text unique check (kaart in ('geel', 'rood'));
update fine_types set kaart = 'geel' where id = 'b3' and kaart is null and not exists (select 1 from fine_types where kaart = 'geel');
update fine_types set kaart = 'rood' where id = 'b4' and kaart is null and not exists (select 1 from fine_types where kaart = 'rood');
create index if not exists fines_wedstrijd_idx on fines (wedstrijd_id) where wedstrijd_id is not null;

-- Zelfde als in 20261207001100, met aan het eind de kaartboetes (de boetes met kaart = geel/rood in de boetelijst).
create or replace function set_match_result(p_wedstrijd text, p_voor int, p_tegen int, p_goals jsonb, p_kaarten jsonb default null) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); g jsonb; i int := 0; d uuid; a uuid; k text;
begin
  if p_wedstrijd is null or p_wedstrijd !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende wedstrijd'; end if;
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

-- ───────── Boetelijst aanpassen ─────────
-- p_id leeg = nieuwe boete (achteraan de lijst). Al uitgedeelde boetes houden hun naam en bedrag.
create or replace function fine_type_save(p_id text, p_naam text, p_bedrag numeric) returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); n text := btrim(coalesce(p_naam, '')); old fine_types; new_id text;
begin
  if n = '' or length(n) > 60 then raise exception 'vul een naam in (hoogstens 60 tekens)'; end if;
  if p_bedrag is null or p_bedrag <= 0 or p_bedrag > 500 then raise exception 'vul een bedrag in tussen € 0,01 en € 500'; end if;
  if p_bedrag <> round(p_bedrag, 2) then raise exception 'een bedrag heeft hoogstens 2 cijfers achter de komma'; end if;
  if exists (select 1 from fine_types where lower(naam) = lower(n) and id is distinct from p_id) then raise exception 'deze boete staat al in de lijst'; end if;
  if nullif(p_id, '') is null then
    select 'b' || (coalesce(max(substr(id, 2)::int), 0) + 1) into new_id from fine_types;
    insert into fine_types (id, naam, bedrag, volgorde) values (new_id, n, p_bedrag, (select coalesce(max(volgorde), 0) + 1 from fine_types));
    insert into audit_log (actor_id, action, details) values (me, 'boetelijst_nieuw', jsonb_build_object('boete', n, 'bedrag', p_bedrag));
    return new_id;
  end if;
  select * into old from fine_types where id = p_id for update;
  if old.id is null then raise exception 'deze boete bestaat niet (meer)'; end if;
  update fine_types set naam = n, bedrag = p_bedrag where id = p_id;
  insert into audit_log (actor_id, action, details)
  values (me, 'boetelijst_gewijzigd', jsonb_build_object('boete', n, 'was', old.naam, 'bedrag', p_bedrag, 'was_bedrag', old.bedrag));
  return p_id;
end $$;

create or replace function fine_type_delete(p_id text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); t fine_types;
begin
  select * into t from fine_types where id = p_id;
  if t.id is null then raise exception 'deze boete bestaat niet (meer)'; end if;
  if t.kaart is not null then raise exception 'de boete voor een gele of rode kaart kan niet weg (wel het bedrag aanpassen)'; end if;
  delete from fine_types where id = p_id;
  insert into audit_log (actor_id, action, details) values (me, 'boetelijst_weg', jsonb_build_object('boete', t.naam, 'bedrag', t.bedrag));
end $$;

revoke execute on function fine_type_save(text, text, numeric), fine_type_delete(text) from public, anon, authenticated;
grant execute on function fine_type_save(text, text, numeric), fine_type_delete(text) to authenticated;

-- ───────── Polls ─────────
create table if not exists polls (
  id          uuid primary key default gen_random_uuid(),
  vraag       text not null check (length(vraag) between 1 and 120),
  opties      text[] not null check (cardinality(opties) between 2 and 8),
  sluit_datum date not null,
  sluit_tijd  time,                        -- leeg = tot het eind van die dag
  anoniem     boolean not null default false,
  door        uuid references members(id) on delete set null,
  created_at  timestamptz not null default now()
);
create table if not exists poll_votes (
  poll_id    uuid not null references polls(id) on delete cascade,
  member_id  uuid not null references members(id) on delete cascade,
  optie      int not null check (optie between 0 and 7),
  updated_at timestamptz not null default now(),
  primary key (poll_id, member_id)
);
alter table polls enable row level security;
alter table poll_votes enable row level security;
drop policy if exists polls_read on polls;
create policy polls_read on polls for select to authenticated using (is_member());
-- Bij een anonieme poll zie je alleen je eigen stem; de aantallen komen uit poll_counts().
drop policy if exists poll_votes_read on poll_votes;
create policy poll_votes_read on poll_votes for select to authenticated
  using (is_member() and (member_id = my_member_id() or exists (select 1 from polls p where p.id = poll_id and not p.anoniem)));
revoke all on polls, poll_votes from anon, authenticated;
grant select on polls, poll_votes to authenticated;
grant all on polls, poll_votes to service_role;

create or replace function poll_counts() returns table (poll_id uuid, optie int, n int)
language sql stable security definer set search_path = public, pg_temp as $$
  select v.poll_id, v.optie, count(*)::int from poll_votes v where is_member() group by v.poll_id, v.optie
$$;

create or replace function poll_add(p_vraag text, p_opties text[], p_sluit_datum date, p_sluit_tijd time, p_anoniem boolean) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); v text := btrim(coalesce(p_vraag, '')); o text[]; new_id uuid;
begin
  select array_agg(btrim(x) order by n) into o from unnest(p_opties) with ordinality u(x, n) where btrim(coalesce(x, '')) <> '';
  if v = '' or length(v) > 120 then raise exception 'vul een vraag in (hoogstens 120 tekens)'; end if;
  if o is null or cardinality(o) < 2 or cardinality(o) > 8 then raise exception 'geef 2 tot 8 antwoorden'; end if;
  if exists (select 1 from unnest(o) x where length(x) > 80) then raise exception 'een antwoord is te lang (hoogstens 80 tekens)'; end if;
  if cardinality(o) <> (select count(distinct lower(x)) from unnest(o) x) then raise exception 'twee antwoorden zijn hetzelfde'; end if;
  if p_sluit_datum is null then raise exception 'kies tot wanneer je kunt stemmen'; end if;
  if activity_start(p_sluit_datum, p_sluit_tijd) <= now() then raise exception 'de deadline is al voorbij'; end if;
  if p_sluit_datum > (now() at time zone 'Europe/Amsterdam')::date + 365 then raise exception 'de deadline ligt te ver weg'; end if;
  insert into polls (vraag, opties, sluit_datum, sluit_tijd, anoniem, door) values (v, o, p_sluit_datum, p_sluit_tijd, coalesce(p_anoniem, false), me)
  returning id into new_id;
  insert into audit_log (actor_id, action, details) values (me, 'poll_nieuw', jsonb_build_object('vraag', v));
  return new_id;
end $$;

create or replace function poll_delete(p_id uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); v text;
begin
  delete from polls where id = p_id returning vraag into v;
  if v is null then raise exception 'deze poll bestaat niet (meer)'; end if;
  insert into audit_log (actor_id, action, details) values (me, 'poll_verwijderd', jsonb_build_object('vraag', v));
end $$;

-- Stemmen en wijzigen kan tot de deadline (zoals aanwezigheid tot het begin).
create or replace function poll_vote(p_poll uuid, p_optie int) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); p polls;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  select * into p from polls where id = p_poll;
  if p.id is null then raise exception 'deze poll bestaat niet (meer)'; end if;
  if activity_start(p.sluit_datum, p.sluit_tijd) <= now() then raise exception 'deze poll is gesloten'; end if;
  if p_optie is null or p_optie < 0 or p_optie >= cardinality(p.opties) then raise exception 'onbekend antwoord'; end if;
  insert into poll_votes (poll_id, member_id, optie) values (p_poll, me, p_optie)
  on conflict (poll_id, member_id) do update set optie = excluded.optie, updated_at = now();
end $$;

revoke execute on function poll_counts(), poll_add(text, text[], date, time, boolean), poll_delete(uuid), poll_vote(uuid, int)
  from public, anon, authenticated;
grant execute on function poll_counts(), poll_add(text, text[], date, time, boolean), poll_delete(uuid), poll_vote(uuid, int) to authenticated;
