-- Krat-spin (idee Rob 2026-12-09): elke spin vult een vers krat van 24 flesjes (23 willekeurig uit tien
-- Heineken-bijnamen + 1 gegarandeerd Gerstenatje), schudt het en trekt er één flesje uit.
-- Gerstenatje = bak trekken (besluit Rob 2026-12-09). De database trekt, niet de browser: niemand kan de uitslag kiezen.
-- Meedoen: spelers, spelercoaches en coaches; trainers niet, net als de rest van de kantine. Lezen: alle teamleden.
create table if not exists krat_spins (
  id          bigint generated always as identity primary key,
  member_id   uuid not null references members(id) on delete cascade,
  bijnaam     text not null,
  aantal      int not null check (aantal between 1 and 24), -- Gerstenatjes in dit krat van 24
  created_at  timestamptz not null default now()
);
create index if not exists krat_spins_member_idx on krat_spins (member_id, created_at desc);

alter table krat_spins enable row level security;
drop policy if exists krat_spins_read on krat_spins;
create policy krat_spins_read on krat_spins for select to authenticated using (is_member());
revoke all on krat_spins from anon, authenticated;
grant select on krat_spins to authenticated;
grant all on krat_spins to service_role;

-- Geeft het geschudde krat, welk flesje (0..23) getrokken is, de bijnaam en het aantal Gerstenatjes.
create or replace function krat_spin() returns jsonb
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare
  me uuid := my_member_id();
  namen text[] := array['Biertje?', 'Goudgele Rakker', 'Pilske?', 'Koude Kletser', 'Pintje',
                        'Pilsie', 'Bierie', 'Heinie', 'Bierke', 'Gerstenatje'];
  krat text[];
  pak int := floor(random() * 24)::int;
  n int;
begin
  if me is null or not exists (select 1 from members where id = me and archived_at is null and role in ('speler', 'spelercoach', 'coach')) then
    raise exception 'alleen voor spelers, spelercoaches en coaches' using errcode = '42501';
  end if;
  -- de rol duurt ruim 3 seconden; sneller achter elkaar trekken kan alleen buiten de app om
  if exists (select 1 from krat_spins where member_id = me and created_at > now() - interval '3 seconds') then
    raise exception 'even wachten, het krat draait nog';
  end if;
  select array_agg(f order by random()) into krat from (
    select namen[1 + floor(random() * 10)::int] as f from generate_series(1, 23)
    union all select 'Gerstenatje') k;
  n := array_length(array_positions(krat, 'Gerstenatje'), 1);
  insert into krat_spins (member_id, bijnaam, aantal) values (me, krat[pak + 1], n);
  return jsonb_build_object('krat', to_jsonb(krat), 'pak', pak, 'bijnaam', krat[pak + 1], 'aantal', n);
end $$;

revoke execute on function krat_spin() from public, anon;
grant execute on function krat_spin() to authenticated;
