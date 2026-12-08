-- Rijschema (Rob 2026-12-08): spelercoach, coach of trainer kiest per uitwedstrijd wie rijdt (hoogstens 6).
-- Iedereen leest het; de rijders krijgen een melding in de app. Wedstrijd weg (of nieuw seizoen) = rijders weg.

create table if not exists match_drivers (
  wedstrijd_id  text not null references matches(id) on delete cascade,
  member_id     uuid not null references members(id) on delete cascade,
  primary key (wedstrijd_id, member_id)
);
alter table match_drivers enable row level security;
drop policy if exists match_drivers_read on match_drivers;
create policy match_drivers_read on match_drivers for select to authenticated using (is_member());
revoke all on match_drivers from anon, authenticated;
grant select on match_drivers to authenticated;
grant all on match_drivers to service_role;

-- Vervangt de rijders van een wedstrijd door p_members (leeg = niemand).
create or replace function set_match_drivers(p_wedstrijd text, p_members uuid[]) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); w matches; ids uuid[];
begin
  select * into w from matches where id = p_wedstrijd;
  if w.id is null then raise exception 'onbekende wedstrijd'; end if;
  if w.thuis then raise exception 'rijden is alleen voor uitwedstrijden'; end if;
  select coalesce(array_agg(distinct x), '{}') into ids from unnest(coalesce(p_members, '{}')) x where x is not null;
  if cardinality(ids) > 6 then raise exception 'kies hoogstens 6 rijders'; end if;
  if exists (select 1 from unnest(ids) x where not exists (
    select 1 from members m where m.id = x and m.archived_at is null and not m.is_hidden and m.role <> 'gast')) then
    raise exception 'alleen teamleden kunnen rijden';
  end if;
  delete from match_drivers where wedstrijd_id = p_wedstrijd;
  insert into match_drivers (wedstrijd_id, member_id) select p_wedstrijd, x from unnest(ids) x;
  insert into audit_log (actor_id, action, details) values (me, 'rijders', jsonb_build_object('wedstrijd', p_wedstrijd, 'aantal', cardinality(ids)));
end $$;

revoke execute on function set_match_drivers(text, uuid[]) from public, anon, authenticated;
grant execute on function set_match_drivers(text, uuid[]) to authenticated;
