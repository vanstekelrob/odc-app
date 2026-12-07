-- Boetepot (verzoek Rob 2026-12-07): boetes worden het hele seizoen gespaard; er is geen "open" of "betaald".
-- Aan het eind van het seizoen gaat de pot op (stap 6 zet hem weer op 0). Iedereen ziet de stand en per speler
-- welke boetes hij kreeg en van wie. Alleen spelercoach en coach delen uit en verwijderen, met logboek.

create table if not exists fine_types (
  id        text primary key check (id ~ '^b[0-9]{1,3}$'),
  naam      text not null check (length(naam) between 1 and 60),
  bedrag    numeric(6,2) not null check (bedrag > 0 and bedrag <= 500),
  volgorde  int not null
);
-- De boetelijst van het team (concept §9.9).
insert into fine_types (id, naam, bedrag, volgorde) values
  ('b1', 'Te laat (training)', 2, 1), ('b2', 'Te laat (wedstrijd)', 5, 2), ('b3', 'Geel', 10, 3), ('b4', 'Rood', 25, 4),
  ('b5', 'Verkeerde ingooi', 10, 5), ('b6', 'Niet douchen na de wedstrijd (uit)', 15, 6),
  ('b7', 'Niet douchen na de wedstrijd (thuis)', 5, 7), ('b8', 'Eigen goal', 15, 8),
  ('b9', 'Bal over het hek (wedstrijd)', 7.5, 9), ('b10', 'Bal over het hek (training)', 1, 10),
  ('b11', 'Wedstrijdkleding vergeten', 15, 11), ('b12', 'Penalty langsschieten', 15, 12),
  ('b13', 'Penalty veroorzaken', 10, 13), ('b14', 'Penalty missen', 5, 14), ('b15', 'Flesje kapotmaken', 10, 15),
  ('b16', 'Bier knoeien', 5, 16), ('b17', 'Blunder', 10, 17), ('b18', 'Niet afmelden training', 5, 18),
  ('b19', 'Niet afmelden wedstrijd', 10, 19), ('b20', '1v1 missen', 5, 20), ('b21', 'Shampoo lenen', 1, 21),
  ('b22', 'Kotsen voor/tijdens wedstrijd', 7.5, 22), ('b23', 'Kramp', 1, 23), ('b24', 'Niet opdagen wedstrijd', 2, 24),
  ('b25', 'Polo / vest niet aan', 10, 25)
on conflict (id) do nothing;

-- Naam en bedrag worden bij het uitdelen vastgelegd, zodat een latere wijziging van de lijst oude boetes niet verandert.
create table if not exists fines (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references members(id) on delete cascade,
  type_id     text references fine_types(id) on delete set null,
  naam        text not null,
  bedrag      numeric(6,2) not null check (bedrag > 0),
  datum       date not null default (now() at time zone 'Europe/Amsterdam')::date,
  door        uuid references members(id) on delete set null,
  created_at  timestamptz not null default now()
);
create index if not exists fines_member_idx on fines (member_id);

alter table fine_types enable row level security;
alter table fines enable row level security;
drop policy if exists fine_types_read on fine_types;
create policy fine_types_read on fine_types for select to authenticated using (is_member());
drop policy if exists fines_read on fines;
create policy fines_read on fines for select to authenticated using (is_member());
revoke all on fine_types, fines from anon, authenticated;
grant select on fine_types, fines to authenticated;
grant all on fine_types, fines to service_role;

-- Alleen spelers en spelercoaches krijgen boetes (een spelercoach kan zichzelf beboeten; het logboek maakt dat controleerbaar).
create or replace function fine_add(p_member uuid, p_type text) returns bigint
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); t fine_types; new_id bigint;
begin
  perform require_player(p_member);
  select * into t from fine_types where id = p_type;
  if t.id is null then raise exception 'onbekende boete'; end if;
  insert into fines (member_id, type_id, naam, bedrag, door) values (p_member, t.id, t.naam, t.bedrag, me) returning id into new_id;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, 'boete_uitgedeeld', p_member, jsonb_build_object('boete', t.naam, 'bedrag', t.bedrag));
  return new_id;
end $$;

create or replace function fine_delete(p_id bigint) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); f fines;
begin
  delete from fines where id = p_id returning * into f;
  if f.id is null then raise exception 'deze boete bestaat niet (meer)'; end if;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, 'boete_verwijderd', f.member_id, jsonb_build_object('boete', f.naam, 'bedrag', f.bedrag, 'datum', f.datum));
end $$;

revoke execute on function fine_add(uuid, text), fine_delete(bigint) from public, anon, authenticated;
grant execute on function fine_add(uuid, text), fine_delete(bigint) to authenticated;
