-- Don Carlo (eerste versie): hulp voor spelercoach en coach die een gesproken of getypte zin omzet in een ingevuld formulier.
-- Het taalmodel draait in de Edge Function don-carlo; opslaan gaat daarna via de gewone functies hieronder en eerder.

-- Daglimiet: elke vraag aan Don Carlo telt. Alleen de functies schrijven hierin.
create table if not exists don_carlo_calls (
  id         bigint generated always as identity primary key,
  member_id  uuid not null references members(id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists don_carlo_calls_member_idx on don_carlo_calls (member_id, created_at desc);
alter table don_carlo_calls enable row level security;
revoke all on don_carlo_calls from anon, authenticated;
grant all on don_carlo_calls to service_role;

-- Aangeroepen door de Edge Function met het token van de gebruiker: controleert de rol en telt de vraag.
create or replace function don_carlo_tick() returns int
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); n int;
begin
  perform pg_advisory_xact_lock(hashtext('don_carlo:' || me::text));
  select count(*) into n from don_carlo_calls where member_id = me and created_at > now() - interval '24 hours';
  if n >= 40 then raise exception 'Don Carlo heeft voor jou genoeg gedaan voor vandaag (40 vragen per 24 uur)'; end if;
  insert into don_carlo_calls (member_id) values (me);
  return 40 - n - 1;
end $$;

-- Logboekregel "via Don Carlo" na het opslaan (de wijziging zelf staat er al door de gewone functie).
create or replace function don_carlo_log(p_actie text, p_zin text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  if p_actie is null or p_actie not in ('boete', 'uitslag_overig', 'wedstrijd_verplaatsen', 'wedstrijd_afgelasten', 'uitslag_odc', 'ongedaan') then
    raise exception 'onbekende actie';
  end if;
  insert into audit_log (actor_id, action, details)
  values (me, 'don_carlo', jsonb_build_object('actie', p_actie, 'zin', left(coalesce(p_zin, ''), 300)));
end $$;

-- Uitslag weer leeg maken (ongedaan maken van een eerste uitslag): uitslag, doelpunten, kaarten en kaartboetes.
create or replace function clear_match_result(p_wedstrijd text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor();
begin
  if not exists (select 1 from match_results where wedstrijd_id = p_wedstrijd) then raise exception 'deze wedstrijd heeft geen uitslag'; end if;
  delete from match_goals where wedstrijd_id = p_wedstrijd;
  delete from match_cards where wedstrijd_id = p_wedstrijd;
  delete from fines where wedstrijd_id = p_wedstrijd;
  delete from match_results where wedstrijd_id = p_wedstrijd;
  insert into audit_log (actor_id, action, details) values (me, 'uitslag_gewist', jsonb_build_object('wedstrijd', p_wedstrijd));
end $$;

revoke execute on function don_carlo_tick(), don_carlo_log(text, text), clear_match_result(text) from public, anon, authenticated;
grant execute on function don_carlo_tick(), don_carlo_log(text, text), clear_match_result(text) to authenticated;
