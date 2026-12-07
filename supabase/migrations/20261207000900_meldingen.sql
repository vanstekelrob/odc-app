-- Gelezen meldingen per account (bouwlijst stap 2): voorheen alleen op het apparaat (localStorage).
-- De meldingen zelf worden in de app berekend; hier staat alleen welke id's je hebt gelezen. Alleen jij ziet de jouwe.
create table if not exists notification_reads (
  member_id  uuid not null references members(id) on delete cascade,
  note_id    text not null check (note_id ~ '^[A-Za-z0-9:_-]{1,80}$'),
  read_at    timestamptz not null default now(),
  primary key (member_id, note_id)
);
alter table notification_reads enable row level security;
drop policy if exists notification_reads_read on notification_reads;
create policy notification_reads_read on notification_reads for select to authenticated using (member_id = my_member_id());
revoke all on notification_reads from anon, authenticated;
grant select on notification_reads to authenticated;
grant all on notification_reads to service_role;

create or replace function mark_notes_read(p_ids text[]) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_ids is null or cardinality(p_ids) = 0 then return; end if;
  if cardinality(p_ids) > 200 then raise exception 'te veel meldingen tegelijk'; end if;
  if exists (select 1 from unnest(p_ids) x where x is null or x !~ '^[A-Za-z0-9:_-]{1,80}$') then raise exception 'ongeldige melding'; end if;
  insert into notification_reads (member_id, note_id) select me, x from unnest(p_ids) x on conflict do nothing;
end $$;

revoke execute on function mark_notes_read(text[]) from public, anon, authenticated;
grant execute on function mark_notes_read(text[]) to authenticated;
