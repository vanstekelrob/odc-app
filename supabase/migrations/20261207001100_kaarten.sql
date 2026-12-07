-- Gele en rode kaarten (verzoek Rob 2026-12-07): ingevuld bij de uitslag, net als de doelpunten. De ranglijst
-- Kaarten bij Statistieken wordt daaruit berekend. Een kaart geeft (nog) niet vanzelf een boete.
create table if not exists match_cards (
  wedstrijd_id  text not null references match_results(wedstrijd_id) on delete cascade,
  nr            int not null check (nr between 1 and 30),
  member_id     uuid not null references members(id) on delete cascade,
  kleur         text not null check (kleur in ('geel', 'rood')),
  primary key (wedstrijd_id, nr)
);
alter table match_cards enable row level security;
drop policy if exists match_cards_read on match_cards;
create policy match_cards_read on match_cards for select to authenticated using (is_member());
revoke all on match_cards from anon, authenticated;
grant select on match_cards to authenticated;
grant all on match_cards to service_role;

-- set_match_result krijgt de kaarten erbij. p_kaarten: [{ "speler": "<uuid>", "kleur": "geel" | "rood" }, ...];
-- null laat de kaarten van de wedstrijd ongemoeid. Per speler per wedstrijd hoogstens 2 gele en 1 rode.
drop function if exists set_match_result(text, int, int, jsonb);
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
  end if;
  insert into audit_log (actor_id, action, details)
  values (me, 'uitslag', jsonb_build_object('wedstrijd', p_wedstrijd, 'voor', p_voor, 'tegen', p_tegen));
end $$;

revoke execute on function set_match_result(text, int, int, jsonb, jsonb) from public, anon, authenticated;
grant execute on function set_match_result(text, int, int, jsonb, jsonb) to authenticated;
