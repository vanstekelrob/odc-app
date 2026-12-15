-- Uitslag in twee helften (Rob 2026-12-15).
--   Per doelpunt de helft en, alleen als het voor de linie nodig is, de wisselbeurt van de scorer (periode) en van de aangever
--   (assist_periode): 0 = Begin, 1 = Wissel 1, 2 = Wissel 2. In de 1e helft kan alleen Begin of Wissel 1 gelden, in de 2e
--   alleen Wissel 1 of Wissel 2 (Wissel 1 loopt over de rust heen).
--   Per kaart de helft. Per uitslag de tegendoelpunten in de 1e helft (tegen_h1); die in de 2e helft zijn tegen - tegen_h1.
--   Alles mag leeg zijn: oude uitslagen worden niet omgezet, en ongedaan maken van een oude uitslag moet blijven werken.
--   De ruststand wordt afgeleid, niet opgeslagen: ODC = doelpunten met helft 1, tegenstander = tegen_h1; alleen als alle
--   doelpunten een helft hebben en tegen_h1 bekend is. Er komt geen minuut per doelpunt.

alter table match_goals add column if not exists helft smallint check (helft in (1, 2));
alter table match_goals add column if not exists periode smallint check (periode in (0, 1, 2));
alter table match_goals add column if not exists assist_periode smallint check (assist_periode in (0, 1, 2));
alter table match_cards add column if not exists helft smallint check (helft in (1, 2));
alter table match_results add column if not exists tegen_h1 int check (tegen_h1 between 0 and 30);

-- Nieuwe signatuur met p_tegen_h1: de oude eerst weg, anders bestaan er twee en is een aanroep dubbelzinnig.
drop function if exists set_match_result(text, int, int, jsonb, jsonb);
create or replace function set_match_result(p_wedstrijd text, p_voor int, p_tegen int, p_goals jsonb, p_kaarten jsonb default null, p_tegen_h1 int default null) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); g jsonb; i int := 0; d uuid; a uuid; k text; w matches; h smallint; per smallint; aper smallint;
begin
  if p_wedstrijd is null or p_wedstrijd !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende wedstrijd'; end if;
  select * into w from matches where id = p_wedstrijd;
  if w.id is null then raise exception 'onbekende wedstrijd'; end if;
  if w.afgelast then raise exception 'deze wedstrijd is afgelast'; end if;
  if w.datum > current_date then raise exception 'de uitslag kan pas vanaf de wedstrijddag'; end if;
  if p_voor is null or p_tegen is null or p_voor not between 0 and 30 or p_tegen not between 0 and 30 then
    raise exception 'vul een geldige eindstand in';
  end if;
  if p_tegen_h1 is not null and (p_tegen_h1 < 0 or p_tegen_h1 > p_tegen) then
    raise exception 'de tegenstander kan in de 1e helft niet meer doelpunten hebben dan in de hele wedstrijd';
  end if;
  if p_goals is null or jsonb_typeof(p_goals) <> 'array' or jsonb_array_length(p_goals) <> p_voor then
    raise exception 'vul bij elk doelpunt in wie scoorde';
  end if;
  if p_kaarten is not null and (jsonb_typeof(p_kaarten) <> 'array' or jsonb_array_length(p_kaarten) > 30) then
    raise exception 'ongeldige kaarten';
  end if;
  insert into match_results (wedstrijd_id, voor, tegen, tegen_h1, updated_by) values (p_wedstrijd, p_voor, p_tegen, p_tegen_h1, me)
  on conflict (wedstrijd_id) do update set voor = excluded.voor, tegen = excluded.tegen, tegen_h1 = excluded.tegen_h1, updated_by = me, updated_at = now();
  delete from match_goals where wedstrijd_id = p_wedstrijd;
  for g in select value from jsonb_array_elements(p_goals) loop
    i := i + 1;
    if jsonb_typeof(g) <> 'object' then raise exception 'ongeldig doelpunt'; end if;
    begin
      d := nullif(g ->> 'door', '')::uuid; a := nullif(g ->> 'assist', '')::uuid;
      h := (g ->> 'helft')::smallint; per := (g ->> 'periode')::smallint; aper := (g ->> 'assist_periode')::smallint;
    exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'ongeldig doelpunt';
    end;
    if d is null and a is not null then raise exception 'een eigen doelpunt van de tegenstander heeft geen assist'; end if;
    if a = d then raise exception 'scorer en assist kunnen niet dezelfde zijn'; end if;
    if (d is not null and not exists (select 1 from members where id = d and archived_at is null and role in ('speler', 'spelercoach', 'gast')))
       or (a is not null and not exists (select 1 from members where id = a and archived_at is null and role in ('speler', 'spelercoach', 'gast'))) then
      raise exception 'alleen spelers en gastplekken kunnen scoren of een assist geven';
    end if;
    if h is not null and h not in (1, 2) then raise exception 'een doelpunt valt in de 1e of de 2e helft'; end if;
    if (per is not null or aper is not null) and h is null then raise exception 'een wisselbeurt kan alleen bij een doelpunt met een helft'; end if;
    if per is not null and d is null then raise exception 'een eigen doelpunt van de tegenstander heeft geen wisselbeurt'; end if;
    if aper is not null and a is null then raise exception 'een wisselbeurt voor de assist kan alleen bij een assist'; end if;
    -- helft 1: Begin (0) of Wissel 1 (1); helft 2: Wissel 1 (1) of Wissel 2 (2)
    if (per is not null and per not between h - 1 and h) or (aper is not null and aper not between h - 1 and h) then
      raise exception 'deze wisselbeurt valt niet in die helft';
    end if;
    insert into match_goals (wedstrijd_id, nr, door, assist, helft, periode, assist_periode) values (p_wedstrijd, i, d, a, h, per, aper);
  end loop;
  if p_kaarten is not null then
    delete from match_cards where wedstrijd_id = p_wedstrijd;
    i := 0;
    for g in select value from jsonb_array_elements(p_kaarten) loop
      i := i + 1;
      if jsonb_typeof(g) <> 'object' then raise exception 'ongeldige kaart'; end if;
      begin d := (g ->> 'speler')::uuid; h := (g ->> 'helft')::smallint;
      exception when invalid_text_representation or numeric_value_out_of_range then raise exception 'ongeldige kaart';
      end;
      k := g ->> 'kleur';
      if d is null or k is null or k not in ('geel', 'rood') then raise exception 'kies bij elke kaart een speler en geel of rood'; end if;
      if h is not null and h not in (1, 2) then raise exception 'een kaart valt in de 1e of de 2e helft'; end if;
      if not exists (select 1 from members where id = d and archived_at is null and role in ('speler', 'spelercoach', 'gast')) then
        raise exception 'alleen spelers en gastplekken kunnen een kaart krijgen';
      end if;
      insert into match_cards (wedstrijd_id, nr, member_id, kleur, helft) values (p_wedstrijd, i, d, k, h);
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

revoke execute on function set_match_result(text, int, int, jsonb, jsonb, int) from public, anon, authenticated;
grant execute on function set_match_result(text, int, int, jsonb, jsonb, int) to authenticated;
