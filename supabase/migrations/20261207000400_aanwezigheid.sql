-- Aanwezigheid (concept §9.7, besluit §16 punt 9): per lid per activiteit Aanwezig ('ja') of Afwezig ('nee').
-- Iedereen in het team ziet wie komt; je wijzigt alleen je eigen keuze. Een keuze blijft staan tot je een andere kiest.
-- shortcut: activiteit_id is voorlopig de id uit de voorbeelddata ('w8', 't2026-12-10'); er is nog geen tabel met
-- activiteiten, dus "wijzigen kan tot het begin" bewaakt nu alleen de app. Bij de echte agenda: foreign key + datumcontrole hier.
create table if not exists attendance (
  member_id     uuid not null references members(id) on delete cascade,
  activiteit_id text not null check (activiteit_id ~ '^[a-z0-9-]{1,40}$'),
  status        text not null check (status in ('ja', 'nee')),
  updated_at    timestamptz not null default now(),
  primary key (member_id, activiteit_id)
);
alter table attendance enable row level security;

drop policy if exists attendance_read on attendance;
create policy attendance_read on attendance for select to authenticated using (is_member());

revoke all on attendance from anon, authenticated;
grant select on attendance to authenticated;
grant all on attendance to service_role;

create or replace function set_my_attendance(p_activiteit text, p_status text) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_status is null or p_status not in ('ja', 'nee') then raise exception 'kies Aanwezig of Afwezig'; end if;
  if p_activiteit is null or p_activiteit !~ '^[a-z0-9-]{1,40}$' then raise exception 'onbekende activiteit'; end if;
  insert into attendance (member_id, activiteit_id, status) values (me, p_activiteit, p_status)
  on conflict (member_id, activiteit_id) do update set status = excluded.status, updated_at = now();
end $$;

revoke execute on function set_my_attendance(text, text) from public, anon;
grant execute on function set_my_attendance(text, text) to authenticated;
