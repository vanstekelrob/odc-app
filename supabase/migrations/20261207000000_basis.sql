-- ODC Team App — basis: team, teamleden, rollen, admin, teamcode, logboek.
-- Idempotent: mag vaker draaien. Getest door tests/db.test.mjs (PGlite).
--
-- Principes
-- * Alles achter Row Level Security. Alleen actieve teamleden lezen iets.
-- * Niemand schrijft rechtstreeks in een tabel: wijzigen gaat via functies hieronder,
--   die zelf controleren wie je bent en wat je mag.
-- * Een account (auth.users) alleen is niet genoeg: lid word je pas via register_member,
--   en die draait alleen voor de Edge Function `signup` (service_role) na een geldige teamcode.

-- ───────── Teamcode ─────────
-- 8 tekens zonder verwarrende tekens (0/O, 1/I/L).
create or replace function new_team_code() returns text
language sql volatile set search_path = public, pg_temp as $$
  select string_agg(substr('ABCDEFGHJKMNPQRSTUVWXYZ23456789', 1 + get_byte(b, i) % 31, 1), '')
  from (select uuid_send(gen_random_uuid()) as b) r, generate_series(0, 7) i
$$;

-- ───────── Tabellen ─────────
-- Eén rij: het team.
create table if not exists team (
  id          boolean primary key default true check (id),
  name        text not null default 'ODC O23-3',
  created_at  timestamptz not null default now()
);
insert into team default values on conflict do nothing;

-- Eén rij: de teamcode. Geen policies: alleen leesbaar via admin-functies.
create table if not exists team_secrets (
  id               boolean primary key default true check (id),
  join_code        text not null default new_team_code(),
  code_updated_at  timestamptz not null default now()
);
insert into team_secrets default values on conflict do nothing;

-- Teamleden. Gastplekken zijn leden zonder account (role 'gast', user_id null).
create table if not exists members (
  id                    uuid primary key default gen_random_uuid(),
  user_id               uuid unique references auth.users(id) on delete cascade,
  username              text unique check (username ~ '^[a-z0-9._-]{3,20}$'),
  role                  text not null default 'speler' check (role in ('speler', 'spelercoach', 'coach', 'gast')),
  is_admin              boolean not null default false,
  first_name            text not null check (length(first_name) between 1 and 40 and first_name = btrim(first_name)),
  infix                 text check (length(infix) between 1 and 20 and infix = btrim(infix)),
  last_name             text check (length(last_name) between 1 and 60 and last_name = btrim(last_name)),
  nickname              text check (length(nickname) between 1 and 30 and nickname = btrim(nickname)),
  photo_path            text,
  must_change_password  boolean not null default false,
  archived_at           timestamptz,
  created_at            timestamptz not null default now(),
  -- een gast heeft geen account, geen gebruikersnaam en geen adminrecht; een echt lid heeft alles wat de naam nodig heeft
  constraint members_kind check (
    (role = 'gast' and user_id is null and username is null and not is_admin)
    or (role <> 'gast' and user_id is not null and username is not null and last_name is not null)
  )
);

-- Logboek van beheeracties (rollen, admin, teamcode, archiveren, wachtwoord, aanmelding).
create table if not exists audit_log (
  id          bigint generated always as identity primary key,
  actor_id    uuid references members(id) on delete set null,
  action      text not null,
  target_id   uuid references members(id) on delete set null,
  details     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);
create index if not exists audit_log_created_idx on audit_log (created_at desc);

-- Drie vaste gastplekken.
insert into members (role, first_name)
select 'gast', 'Gast ' || g from generate_series(1, 3) g
where not exists (select 1 from members where role = 'gast');

-- ───────── Wie ben ik? (security definer: geen RLS-lus) ─────────
create or replace function my_member_id() returns uuid
language sql stable security definer set search_path = public, pg_temp as $$
  select id from members where user_id = auth.uid() and archived_at is null
$$;

create or replace function is_member() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from members where user_id = auth.uid() and archived_at is null)
$$;

create or replace function is_admin() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from members where user_id = auth.uid() and archived_at is null and is_admin)
$$;

-- Spelercoach en coach mogen teamgegevens wijzigen (gebruikt door latere onderdelen).
create or replace function can_edit() returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from members where user_id = auth.uid() and archived_at is null
                 and role in ('spelercoach', 'coach'))
$$;

create or replace function require_admin() returns uuid
language plpgsql stable security definer set search_path = public, pg_temp as $$
declare me uuid;
begin
  select id into me from members where user_id = auth.uid() and archived_at is null and is_admin;
  if me is null then raise exception 'alleen voor admins' using errcode = '42501'; end if;
  return me;
end $$;

-- ───────── Row Level Security ─────────
alter table team enable row level security;
alter table team_secrets enable row level security;
alter table members enable row level security;
alter table audit_log enable row level security;

drop policy if exists team_read on team;
create policy team_read on team for select to authenticated using (is_member());

drop policy if exists members_read on members;
create policy members_read on members for select to authenticated using (is_member());

drop policy if exists audit_read on audit_log;
create policy audit_read on audit_log for select to authenticated using (is_admin());

-- Expliciete rechten (niet leunen op standaardrechten van het project): alleen lezen, schrijven via functies.
revoke all on team, team_secrets, members, audit_log from anon, authenticated;
grant select on team, members, audit_log to authenticated;
grant all on team, team_secrets, members, audit_log to service_role;

-- ───────── Aanmelden (alleen voor de Edge Function `signup`) ─────────
create or replace function team_code_ok(p_code text) returns boolean
language sql stable security definer set search_path = public, pg_temp as $$
  select exists (select 1 from team_secrets where join_code = upper(btrim(coalesce(p_code, ''))))
$$;

create or replace function register_member(
  p_user_id uuid, p_username text, p_code text,
  p_first_name text, p_infix text, p_last_name text, p_nickname text
) returns uuid
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare new_id uuid;
begin
  if not team_code_ok(p_code) then raise exception 'onbekende teamcode'; end if;
  if nullif(btrim(p_first_name), '') is null then raise exception 'voornaam ontbreekt'; end if;
  if nullif(btrim(p_last_name), '') is null then raise exception 'achternaam ontbreekt'; end if;
  insert into members (user_id, username, first_name, infix, last_name, nickname)
  values (p_user_id, lower(btrim(p_username)), btrim(p_first_name), nullif(btrim(p_infix), ''),
          btrim(p_last_name), nullif(btrim(p_nickname), ''))
  returning id into new_id;
  insert into audit_log (actor_id, action, target_id) values (new_id, 'aanmelding', new_id);
  return new_id;
end $$;

-- ───────── Eigen profiel ─────────
create or replace function update_my_profile(p_first_name text, p_infix text, p_last_name text, p_nickname text)
returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if nullif(btrim(p_first_name), '') is null then raise exception 'voornaam ontbreekt'; end if;
  if nullif(btrim(p_last_name), '') is null then raise exception 'achternaam ontbreekt'; end if;
  update members set first_name = btrim(p_first_name), infix = nullif(btrim(p_infix), ''),
    last_name = btrim(p_last_name), nickname = nullif(btrim(p_nickname), '')
  where id = me;
end $$;

-- Foto staat in Storage onder <auth.uid()>/...; hier alleen het pad (of null = verwijderen).
create or replace function set_my_photo(p_path text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_path is not null and p_path !~ ('^' || auth.uid()::text || '/[A-Za-z0-9._-]{1,80}$') then
    raise exception 'ongeldig fotopad';
  end if;
  update members set photo_path = p_path where id = me;
end $$;

-- Na het kiezen van een nieuw wachtwoord (na een tijdelijk wachtwoord van de admin).
create or replace function password_changed() returns void
language sql volatile security definer set search_path = public, pg_temp as $$
  update members set must_change_password = false where user_id = auth.uid()
$$;

-- ───────── Beheer (alleen admin) ─────────
create or replace function admin_set_role(p_member uuid, p_role text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); old text;
begin
  if p_role not in ('speler', 'spelercoach', 'coach') then raise exception 'onbekende rol'; end if;
  select role into old from members where id = p_member and role <> 'gast' for update;
  if old is null then raise exception 'teamlid niet gevonden'; end if;
  if old = p_role then return; end if;
  update members set role = p_role where id = p_member;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, 'rol', p_member, jsonb_build_object('van', old, 'naar', p_role));
end $$;

create or replace function admin_set_admin(p_member uuid, p_value boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); old boolean;
begin
  perform 1 from members where is_admin for update;  -- tegelijk twee admins afnemen kan niet
  select is_admin into old from members where id = p_member and role <> 'gast' and archived_at is null;
  if old is null then raise exception 'teamlid niet gevonden'; end if;
  if old = p_value then return; end if;
  if not p_value and (select count(*) from members where is_admin and archived_at is null) <= 1 then
    raise exception 'de laatste admin kan het adminrecht niet kwijt';
  end if;
  update members set is_admin = p_value where id = p_member;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, case when p_value then 'admin_aan' else 'admin_uit' end, p_member, '{}');
end $$;

create or replace function admin_archive_member(p_member uuid, p_archived boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); m members;
begin
  perform 1 from members where is_admin for update;
  select * into m from members where id = p_member and role <> 'gast';
  if m.id is null then raise exception 'teamlid niet gevonden'; end if;
  if (m.archived_at is not null) = p_archived then return; end if;
  if p_archived and m.is_admin
     and (select count(*) from members where is_admin and archived_at is null) <= 1 then
    raise exception 'de laatste admin kan niet worden gearchiveerd';
  end if;
  update members set archived_at = case when p_archived then now() end where id = p_member;
  insert into audit_log (actor_id, action, target_id)
  values (me, case when p_archived then 'gearchiveerd' else 'teruggezet' end, p_member);
end $$;

-- Ongepaste bijnaam of foto weghalen. (Het fotobestand zelf verwijdert de app via Storage.)
create or replace function admin_clear_profile(p_member uuid, p_nickname boolean, p_photo boolean) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin();
begin
  update members set
    nickname = case when p_nickname then null else nickname end,
    photo_path = case when p_photo then null else photo_path end
  where id = p_member and role <> 'gast';
  if not found then raise exception 'teamlid niet gevonden'; end if;
  insert into audit_log (actor_id, action, target_id, details)
  values (me, 'profiel_opgeschoond', p_member, jsonb_build_object('bijnaam', p_nickname, 'foto', p_photo));
end $$;

create or replace function admin_get_team_code() returns text
language plpgsql stable security definer set search_path = public, pg_temp as $$
begin
  perform require_admin();
  return (select join_code from team_secrets);
end $$;

create or replace function admin_new_team_code() returns text
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := require_admin(); code text := new_team_code();
begin
  update team_secrets set join_code = code, code_updated_at = now();
  insert into audit_log (actor_id, action) values (me, 'teamcode_vernieuwd');
  return code;
end $$;

-- ───────── Wie mag welke functie aanroepen ─────────
-- Standaard mag iedereen (public) functies uitvoeren; dat zetten we uit en geven het gericht terug.
revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on function my_member_id(), is_member(), is_admin(), can_edit(),
  update_my_profile(text, text, text, text), set_my_photo(text), password_changed(),
  admin_set_role(uuid, text), admin_set_admin(uuid, boolean), admin_archive_member(uuid, boolean),
  admin_clear_profile(uuid, boolean, boolean), admin_get_team_code(), admin_new_team_code()
  to authenticated;
-- Alleen de Edge Functions (service_role) mogen aanmelden en de code controleren.
grant execute on function team_code_ok(text), register_member(uuid, text, text, text, text, text, text)
  to service_role;
