-- Fantasy en ODCorito: aangepaste lijst per wedstrijd (Rob 2026-12-15).
-- Standaard staat er niets opgeslagen en leidt de app de lijst af uit de gewone registratie plus de opstelling.
-- Slaat de staf een lijst op, dan geldt die (voor beide spellen) in plaats van de afgeleide lijst. De gewone registratie
-- (uitslag, doelpunten, kaarten, boetes, statistieken) blijft altijd ongemoeid. Een volledige vervanglijst, geen losse delta's.
-- Weg met de uitslag: clear_match_result en season_reset wissen de lijst mee (cascade op match_results).

create table if not exists spel_correcties (
  wedstrijd_id  text primary key references match_results(wedstrijd_id) on delete cascade,
  updated_by    uuid references members(id) on delete set null,
  updated_at    timestamptz not null default now()
);
-- doel_nr: bij een assist het nr van het doelpunt in dezelfde lijst; leeg = een doelpunt van een gastplek (die doet niet mee).
create table if not exists spel_acties (
  wedstrijd_id  text not null references spel_correcties(wedstrijd_id) on delete cascade,
  nr            int not null check (nr between 1 and 60),
  soort         text not null check (soort in ('doelpunt', 'assist', 'kaart')),
  member_id     uuid not null references members(id) on delete cascade,
  linie         text check (linie in ('K', 'V', 'M', 'A')),
  helft         smallint check (helft in (1, 2)),
  doel_nr       int,
  kleur         text check (kleur in ('geel', 'rood')),
  primary key (wedstrijd_id, nr)
);
alter table spel_correcties enable row level security;
alter table spel_acties enable row level security;
drop policy if exists spel_correcties_read on spel_correcties;
create policy spel_correcties_read on spel_correcties for select to authenticated using (is_member());
drop policy if exists spel_acties_read on spel_acties;
create policy spel_acties_read on spel_acties for select to authenticated using (is_member());
revoke all on spel_correcties, spel_acties from anon, authenticated;
grant select on spel_correcties, spel_acties to authenticated;
grant all on spel_correcties, spel_acties to service_role;

-- p_acties: [{ "soort": "doelpunt" | "assist" | "kaart", "speler": "<uuid>", "linie": "K" | "V" | "M" | "A" | null,
--              "helft": 1 | 2 | null, "doel_nr": <nr van het doelpunt> | null, "kleur": "geel" | "rood" | null }, ...]
-- nr = plek in de lijst (1, 2, ...). Vervangt de hele lijst.
create or replace function set_spel_correctie(p_wedstrijd text, p_acties jsonb) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); x jsonb; i int := 0; s text; m uuid; l text; h smallint; dn int; k text;
begin
  if not exists (select 1 from match_results where wedstrijd_id = p_wedstrijd) then raise exception 'deze wedstrijd heeft nog geen uitslag'; end if;
  if p_acties is null or jsonb_typeof(p_acties) <> 'array' or jsonb_array_length(p_acties) > 60 then raise exception 'ongeldige lijst'; end if;
  insert into spel_correcties (wedstrijd_id, updated_by) values (p_wedstrijd, me)
  on conflict (wedstrijd_id) do update set updated_by = me, updated_at = now();
  delete from spel_acties where wedstrijd_id = p_wedstrijd;
  for x in select value from jsonb_array_elements(p_acties) loop
    i := i + 1;
    if jsonb_typeof(x) <> 'object' then raise exception 'ongeldige regel'; end if;
    begin
      s := x ->> 'soort'; m := (x ->> 'speler')::uuid; l := x ->> 'linie'; h := (x ->> 'helft')::smallint; dn := (x ->> 'doel_nr')::int; k := x ->> 'kleur';
    exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'ongeldige regel';
    end;
    if s is null or s not in ('doelpunt', 'assist', 'kaart') then raise exception 'kies bij elke regel doelpunt, assist of kaart'; end if;
    -- actieve spelers en spelercoaches; en wie in deze wedstrijd scoorde, assisteerde of een kaart kreeg, ook als die
    -- later gearchiveerd is of een andere rol kreeg (anders kan de staf een oude wedstrijd niet meer corrigeren)
    if m is null or not exists (select 1 from members mm where mm.id = m and mm.role <> 'gast' and (
         (mm.archived_at is null and mm.role in ('speler', 'spelercoach'))
         or exists (select 1 from match_goals g where g.wedstrijd_id = p_wedstrijd and m in (g.door, g.assist))
         or exists (select 1 from match_cards c where c.wedstrijd_id = p_wedstrijd and c.member_id = m))) then
      raise exception 'alleen spelers en spelercoaches doen mee aan Fantasy en ODCorito';
    end if;
    if l is not null and l not in ('K', 'V', 'M', 'A') then raise exception 'ongeldige linie'; end if;
    if h is not null and h not in (1, 2) then raise exception 'een regel valt in de 1e of de 2e helft'; end if;
    if s = 'kaart' then
      if k is null or k not in ('geel', 'rood') then raise exception 'kies bij elke kaart geel of rood'; end if;
      if l is not null or dn is not null then raise exception 'een kaart heeft geen linie en hoort niet bij een doelpunt'; end if;
    else
      if l is null then raise exception 'vul bij elk doelpunt en elke assist de linie in'; end if;
      if k is not null then raise exception 'alleen een kaart heeft een kleur'; end if;
      if s = 'doelpunt' and dn is not null then raise exception 'een doelpunt hoort niet bij een ander doelpunt'; end if;
      if s = 'assist' and dn is not null and not exists (
           select 1 from jsonb_array_elements(p_acties) with ordinality d(v, n) where d.n = dn and d.v ->> 'soort' = 'doelpunt') then
        raise exception 'een assist hoort bij een doelpunt in dezelfde lijst';
      end if;
      if s = 'assist' and dn is not null and (p_acties -> (dn - 1) ->> 'speler') = m::text then
        raise exception 'scorer en assist kunnen niet dezelfde zijn';
      end if;
      if s = 'assist' and dn is not null and exists (select 1 from spel_acties where wedstrijd_id = p_wedstrijd and soort = 'assist' and doel_nr = dn) then
        raise exception 'een doelpunt heeft hoogstens één assist';
      end if;
      if s = 'assist' and dn is not null and h is not null and (p_acties -> (dn - 1) ->> 'helft') is not null
         and (p_acties -> (dn - 1) ->> 'helft') <> h::text then
        raise exception 'een assist valt in dezelfde helft als het doelpunt';
      end if;
    end if;
    insert into spel_acties (wedstrijd_id, nr, soort, member_id, linie, helft, doel_nr, kleur) values (p_wedstrijd, i, s, m, l, h, dn, k);
  end loop;
  insert into audit_log (actor_id, action, details)
  values (me, 'spel_correctie', jsonb_build_object('wedstrijd', p_wedstrijd, 'regels', i));
end $$;

create or replace function clear_spel_correctie(p_wedstrijd text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  delete from spel_correcties where wedstrijd_id = p_wedstrijd;
  if not found then raise exception 'voor deze wedstrijd is niets aangepast'; end if;
  insert into audit_log (actor_id, action, details) values (me, 'spel_correctie_weg', jsonb_build_object('wedstrijd', p_wedstrijd));
end $$;

revoke execute on function set_spel_correctie(text, jsonb) from public, anon, authenticated;
grant execute on function set_spel_correctie(text, jsonb) to authenticated;
revoke execute on function clear_spel_correctie(text) from public, anon, authenticated;
grant execute on function clear_spel_correctie(text) to authenticated;
