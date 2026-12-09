-- Krat-spin, vernieuwd script (Rob 2026-12-09): bij Gerstenatje heb je 5 minuten met twee knoppen.
-- "Bak getrokken": ronde klaar. "Adtje geweigerd": automatisch de boete 'Adtje geweigerd' (€ 10, keuze Rob) in de boetepot.
-- Timer op nul: er gebeurt niets (afloop blijft leeg). De database bewaakt: eigen Gerstenatje-spin, binnen de tijd, één keer.
alter table krat_spins add column if not exists afloop text check (afloop in ('getrokken', 'geweigerd'));

-- De boete staat op de boetelijst, zodat een coach het bedrag kan aanpassen. krat_afloop zoekt hem op naam.
insert into fine_types (id, naam, bedrag, volgorde)
select 'b' || (coalesce(max(substr(id, 2)::int), 0) + 1), 'Adtje geweigerd', 10, coalesce(max(volgorde), 0) + 1 from fine_types
having not exists (select 1 from fine_types where lower(naam) = 'adtje geweigerd');

-- krat_spin geeft nu ook het id van de spin terug (voor de knoppen).
create or replace function krat_spin() returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := my_member_id();
  namen text[] := array['Biertje?', 'Goudgele Rakker', 'Pilske?', 'Koude Kletser', 'Pintje',
                        'Pilsie', 'Bierie', 'Heinie', 'Bierke', 'Gerstenatje'];
  krat text[];
  pak int := floor(random() * 24)::int;
  n int;
  sid bigint;
begin
  if me is null or not exists (select 1 from members where id = me and archived_at is null and role in ('speler', 'spelercoach', 'coach')) then
    raise exception 'alleen voor spelers, spelercoaches en coaches' using errcode = '42501';
  end if;
  -- de rol duurt een paar seconden; sneller achter elkaar trekken kan alleen buiten de app om
  if exists (select 1 from krat_spins where member_id = me and created_at > now() - interval '3 seconds') then
    raise exception 'even wachten, het krat draait nog';
  end if;
  select array_agg(f order by random()) into krat from (
    select namen[1 + floor(random() * 10)::int] as f from generate_series(1, 23)
    union all select 'Gerstenatje') k;
  n := array_length(array_positions(krat, 'Gerstenatje'), 1);
  insert into krat_spins (member_id, bijnaam, aantal) values (me, krat[pak + 1], n) returning id into sid;
  return jsonb_build_object('id', sid, 'krat', to_jsonb(krat), 'pak', pak, 'bijnaam', krat[pak + 1], 'aantal', n);
end $$;

create or replace function krat_afloop(p_spin bigint, p_afloop text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); s krat_spins; t fine_types;
begin
  if p_afloop is null or p_afloop not in ('getrokken', 'geweigerd') then raise exception 'kies Bak getrokken of Adtje geweigerd'; end if;
  select * into s from krat_spins where id = p_spin and member_id = me for update;
  if s.id is null or s.bijnaam <> 'Gerstenatje' then raise exception 'dit is niet jouw Gerstenatje'; end if;
  if s.afloop is not null then raise exception 'deze ronde is al afgerond'; end if;
  -- 5 minuten na de rol (een paar seconden), met wat speling voor een trage verbinding
  if s.created_at < now() - interval '5 minutes 30 seconds' then raise exception 'tijd is om'; end if;
  if p_afloop = 'geweigerd' then
    select * into t from fine_types where lower(naam) = 'adtje geweigerd';
    if t.id is null then raise exception 'de boete Adtje geweigerd staat niet meer op de boetelijst'; end if;
    insert into fines (member_id, type_id, naam, bedrag, door) values (me, t.id, t.naam, t.bedrag, me);
    insert into audit_log (actor_id, action, target_id, details)
    values (me, 'boete_uitgedeeld', me, jsonb_build_object('boete', t.naam, 'bedrag', t.bedrag, 'via', 'krat-spin'));
  end if;
  update krat_spins set afloop = p_afloop where id = s.id;
end $$;

revoke execute on function krat_spin(), krat_afloop(bigint, text) from public, anon;
grant execute on function krat_spin(), krat_afloop(bigint, text) to authenticated;
