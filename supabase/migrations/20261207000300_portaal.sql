-- Homepage (portaal): per account welk onderwerp in welk vak staat (concept §8.2).
-- Volgorde van de 7 vakken: groot, hoog links, hoog rechts, klein 1-4. Geen rij = standaardindeling.
-- Welke onderwerpen bestaan en in welk vak ze passen, controleert de app; de database bewaakt de vorm.
create table if not exists member_prefs (
  member_id   uuid primary key references members(id) on delete cascade,
  home        text[] not null,
  updated_at  timestamptz not null default now()
);
alter table member_prefs enable row level security;

drop policy if exists prefs_read on member_prefs;
create policy prefs_read on member_prefs for select to authenticated using (member_id = my_member_id());

revoke all on member_prefs from anon, authenticated;
grant select on member_prefs to authenticated;
grant all on member_prefs to service_role;

-- null = terug naar de standaardindeling.
create or replace function set_my_home(p_home text[]) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_home is null then delete from member_prefs where member_id = me; return; end if;
  if cardinality(p_home) <> 7 or array_position(p_home, null) is not null
     or exists (select 1 from unnest(p_home) x where x !~ '^[a-z_]{1,30}$')
     or (select count(distinct x) from unnest(p_home) x) <> 7 then
    raise exception 'ongeldige indeling van de homepage';
  end if;
  insert into member_prefs (member_id, home) values (me, p_home)
  on conflict (member_id) do update set home = excluded.home, updated_at = now();
end $$;

revoke execute on function set_my_home(text[]) from public, anon;
grant execute on function set_my_home(text[]) to authenticated;
