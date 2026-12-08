-- Nieuwe rol trainer (Rob 2026-12-08): zelfde rechten als de coach, doet net als de coach niet mee in statistieken en opstelling.
-- Verschil: coaches staan voortaan wel in de boetepot (en bij toepen, in de app); trainers niet.
alter table members drop constraint if exists members_role_check;
alter table members add constraint members_role_check check (role in ('speler', 'spelercoach', 'coach', 'trainer', 'gast'));

create or replace function can_edit() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from members where user_id = auth.uid() and archived_at is null
                 and role in ('spelercoach', 'coach', 'trainer'))
$$;

-- De melding begint met "alleen voor": daarop herkent de Edge Function don-carlo een 403.
create or replace function require_editor() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me uuid;
begin
  select id into me from members where user_id = auth.uid() and archived_at is null and role in ('spelercoach', 'coach', 'trainer');
  if me is null then raise exception 'alleen voor spelercoach, coach en trainer' using errcode = '42501'; end if;
  return me;
end $$;

create or replace function admin_set_role(p_member uuid, p_role text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); old text;
begin
  if p_role not in ('speler', 'spelercoach', 'coach', 'trainer') then raise exception 'onbekende rol'; end if;
  select role into old from members where id = p_member and role <> 'gast' for update;
  if old is null then raise exception 'teamlid niet gevonden'; end if;
  if old = p_role then return; end if;
  update members set role = p_role where id = p_member;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, 'rol', p_member, jsonb_build_object('van', old, 'naar', p_role));
end $$;

-- Boetes: spelers, spelercoaches en coaches (geen trainers, geen gastplekken).
create or replace function fine_add(p_member uuid, p_type text) returns bigint
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_editor(); t fine_types; new_id bigint;
begin
  if not exists (select 1 from members where id = p_member and archived_at is null and role in ('speler', 'spelercoach', 'coach')) then
    raise exception 'alleen voor spelers, spelercoaches en coaches';
  end if;
  select * into t from fine_types where id = p_type;
  if t.id is null then raise exception 'onbekende boete'; end if;
  insert into fines (member_id, type_id, naam, bedrag, door) values (p_member, t.id, t.naam, t.bedrag, me) returning id into new_id;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, 'boete_uitgedeeld', p_member, jsonb_build_object('boete', t.naam, 'bedrag', t.bedrag));
  return new_id;
end $$;

revoke execute on function can_edit(), require_editor(), admin_set_role(uuid, text), fine_add(uuid, text) from public, anon;
grant execute on function can_edit(), admin_set_role(uuid, text), fine_add(uuid, text) to authenticated;
