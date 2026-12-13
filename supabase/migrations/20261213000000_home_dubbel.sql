-- Homepage: hetzelfde onderwerp mag in meer vakken (Rob 2026-12-13). Verder dezelfde controles als in 20261207000300_portaal.sql.
-- De live app filtert dubbele onderwerpen zelf weg (resolveHome), dus die blijft gewoon werken.
create or replace function set_my_home(p_home text[]) returns void
language plpgsql volatile security definer set search_path = public, pg_temp as $$
declare me uuid := my_member_id();
begin
  if me is null then raise exception 'geen teamlid' using errcode = '42501'; end if;
  if p_home is null then delete from member_prefs where member_id = me; return; end if;
  if cardinality(p_home) <> 7 or array_position(p_home, null) is not null
     or exists (select 1 from unnest(p_home) x where x !~ '^[a-z_]{1,30}$') then
    raise exception 'ongeldige indeling van de homepage';
  end if;
  insert into member_prefs (member_id, home) values (me, p_home)
  on conflict (member_id) do update set home = excluded.home, updated_at = now();
end $$;

revoke execute on function set_my_home(text[]) from public, anon;
grant execute on function set_my_home(text[]) to authenticated;
