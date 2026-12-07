-- Verborgen account (concept §5.3): het back-upadminaccount van Rob.
-- Alleen admins (en het account zelf) kunnen het lezen; voor de rest van het team bestaat het niet.
-- Aanzetten gaat bewust alleen met SQL door de beheerder; er is geen knop of functie voor.
alter table members add column if not exists is_hidden boolean not null default false;

drop policy if exists members_read on members;
create policy members_read on members for select to authenticated
  using (is_member() and (not is_hidden or is_admin() or user_id = auth.uid()));
