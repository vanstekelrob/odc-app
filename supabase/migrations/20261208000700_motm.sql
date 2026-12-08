-- Man of the Match (Rob 2026-12-08).
--   Stemmen opent zodra de uitslag is ingevuld en sluit 48 uur later. Iedereen in het team stemt (op 1 persoon, wijzigen mag);
--   kiesbaar zijn alle actieve spelers en spelercoaches, aanwezig of niet.
--   Niemand ziet tussenstanden: je leest alleen je eigen stem, en de winnaar pas na sluiting.
--   Winnaar: de meeste stemmen. Gelijk? Dan tellen alleen de stemmen van coaches en trainer. Nog gelijk? Allemaal MotM.
--   Uitslag gewist (of nieuw seizoen) = stemming weg; bij een nieuwe uitslag begint een nieuwe stemming van 48 uur.

create table if not exists motm_rounds (
  wedstrijd_id  text primary key references match_results(wedstrijd_id) on delete cascade,
  sluit         timestamptz not null,
  winnaars      uuid[]          -- null = nog niet vastgezet; '{}' = er is niet gestemd
);
create table if not exists motm_votes (
  wedstrijd_id  text not null references motm_rounds(wedstrijd_id) on delete cascade,
  member_id     uuid not null references members(id) on delete cascade,
  keuze         uuid not null references members(id) on delete cascade,
  updated_at    timestamptz not null default now(),
  primary key (wedstrijd_id, member_id)
);
alter table motm_rounds enable row level security;
alter table motm_votes enable row level security;
-- winnaars wordt pas na sluiting gevuld, dus de rondes lezen verraadt niets
drop policy if exists motm_rounds_read on motm_rounds;
create policy motm_rounds_read on motm_rounds for select to authenticated using (is_member());
drop policy if exists motm_votes_read on motm_votes;
create policy motm_votes_read on motm_votes for select to authenticated using (member_id = my_member_id());
revoke all on motm_rounds, motm_votes from anon, authenticated;
grant select on motm_rounds, motm_votes to authenticated;
grant all on motm_rounds, motm_votes to service_role;

-- Eerste uitslag van een wedstrijd = start van de stemming (een gewijzigde uitslag verlengt niets).
create or replace function motm_open() returns trigger
language plpgsql set search_path = public, pg_temp as $$
begin
  insert into motm_rounds (wedstrijd_id, sluit) values (new.wedstrijd_id, now() + interval '48 hours') on conflict do nothing;
  return new;
end $$;
drop trigger if exists motm_open on match_results;
create trigger motm_open after insert on match_results for each row execute function motm_open();

create or replace function motm_winners(p_wedstrijd text) returns uuid[]
language sql stable set search_path = public, pg_temp as $$
  with t as (
    select v.keuze, count(*) n, count(*) filter (where m.role in ('coach', 'trainer')) s
    from motm_votes v join members m on m.id = v.member_id where v.wedstrijd_id = p_wedstrijd group by v.keuze),
  top as (select * from t where n = (select max(n) from t)),
  best as (select * from top where s = (select max(s) from top))
  select coalesce(array_agg(keuze order by keuze), '{}') from best
$$;

create or replace function motm_vote(p_wedstrijd text, p_keuze uuid) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id(); r motm_rounds;
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  select * into r from motm_rounds where wedstrijd_id = p_wedstrijd;
  if r.wedstrijd_id is null then raise exception 'voor deze wedstrijd is geen stemming'; end if;
  if r.sluit <= now() then raise exception 'het stemmen is gesloten'; end if;
  if not exists (select 1 from members where id = p_keuze and archived_at is null and not is_hidden and role in ('speler', 'spelercoach')) then
    raise exception 'deze persoon is niet kiesbaar';
  end if;
  insert into motm_votes (wedstrijd_id, member_id, keuze) values (p_wedstrijd, me, p_keuze)
  on conflict (wedstrijd_id, member_id) do update set keuze = excluded.keuze, updated_at = now();
end $$;

-- De app vraagt bij elk laden de rondes op; gesloten rondes zonder winnaar worden dan vastgezet (geen cron nodig).
create or replace function motm_stand() returns table (wedstrijd_id text, sluit timestamptz, winnaars uuid[])
language plpgsql volatile security definer set search_path = public, pg_temp as $$
begin
  if not is_member() then return; end if;
  update motm_rounds r set winnaars = motm_winners(r.wedstrijd_id) where r.winnaars is null and r.sluit <= now();
  return query select r.wedstrijd_id, r.sluit, r.winnaars from motm_rounds r;
end $$;

revoke execute on function motm_open(), motm_winners(text), motm_vote(text, uuid), motm_stand() from public, anon, authenticated;
grant execute on function motm_vote(text, uuid), motm_stand() to authenticated;
