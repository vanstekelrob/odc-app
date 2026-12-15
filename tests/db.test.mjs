// Database-test op een echte Postgres (PGlite, WASM) met een nagebootste Supabase-omgeving.
// Controleert: alleen teamleden lezen, niemand schrijft direct, rollen/admin/teamcode alleen voor admins,
// de laatste admin blijft, aanmelden alleen met geldige code en alleen via service_role.
import { PGlite } from '@electric-sql/pglite';
import { readFileSync, readdirSync } from 'node:fs';
import assert from 'node:assert/strict';

const db = new PGlite();
await db.exec(`
  create role anon nologin; create role authenticated nologin; create role service_role nologin bypassrls;
  create schema auth;
  create table auth.users (id uuid primary key);
  create function auth.uid() returns uuid language sql stable as
    $$ select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid $$;
  grant usage on schema auth, public to anon, authenticated, service_role;
  grant execute on function auth.uid() to anon, authenticated, service_role;
  -- zoals Supabase: standaard alle rechten; de migratie moet die zelf intrekken
  alter default privileges in schema public grant all on tables to anon, authenticated, service_role;
  alter default privileges in schema public grant execute on functions to anon, authenticated, service_role;
`);

const dir = new URL('../supabase/migrations/', import.meta.url);
const migrations = readdirSync(dir).filter((f) => f.endsWith('.sql') && !f.includes('fotos') && !f.includes('uitleg_videos')).sort();
for (let i = 0; i < 2; i++) for (const f of migrations) await db.exec(readFileSync(new URL(f, dir), 'utf8')); // 2x: idempotent

const uid = (n) => `00000000-0000-0000-0000-${String(n).padStart(12, '0')}`;
const [A, B, C, X] = [1, 2, 3, 9].map(uid);
await db.exec(`insert into auth.users select ('00000000-0000-0000-0000-' || lpad(g::text, 12, '0'))::uuid from generate_series(1, 9) g`);

// Voer SQL uit als een rol + gebruiker (zoals PostgREST dat doet).
async function as(role, user, sql, params = []) {
  return db.transaction(async (tx) => {
    await tx.exec(`set local role ${role}`);
    await tx.query(`select set_config('request.jwt.claim.sub', $1, true)`, [user ?? '']);
    return (await tx.query(sql, params)).rows;
  });
}
const user = (u, sql, p) => as('authenticated', u, sql, p);
const service = (sql, p) => as('service_role', null, sql, p);
const fails = async (p, re) => assert.match((await p.then(() => ({ message: 'GEEN FOUT' }), (e) => e)).message, re);

// ── Basis na migratie ──
assert.equal((await db.query(`select count(*)::int n from members where role = 'gast'`)).rows[0].n, 3, 'drie gastplekken');
const [{ join_code: code }] = (await db.query(`select join_code from team_secrets`)).rows;
assert.match(code, /^[A-HJ-NP-Z2-9]{8}$/, 'teamcode: 8 tekens zonder verwarrende tekens');

// ── Aanmelden: alleen service_role, alleen met geldige code ──
const reg = (u, name, c = code, nick = null) =>
  service(`select register_member($1, $2, $3, $4, $5, $6, $7) id`, [u, name, c, name, null, 'Test', nick]);
await fails(user(X, `select register_member($1, 'x', $2, 'X', null, 'Y', null)`, [X, code]), /permission denied/);
await fails(as('anon', null, `select register_member($1, 'x', $2, 'X', null, 'Y', null)`, [X, code]), /permission denied/);
await fails(user(X, `select team_code_ok($1)`, [code]), /permission denied/);
await fails(reg(X, 'xavier', 'FOUTCODE'), /onbekende teamcode/);
await fails(service(`select register_member($1, 'leeg', $2, '  ', null, 'Y', null)`, [X, code]), /voornaam ontbreekt/);
await fails(service(`select register_member($1, 'x y', $2, 'X', null, 'Y', null)`, [X, code]), /members_username_check/);
assert.equal((await service(`select team_code_ok($1) ok`, [` ${code.toLowerCase()} `]))[0].ok, true, 'code: hoofdletters/spaties maken niet uit');
const [{ id: mA }] = await reg(A, 'anna', code, 'Annie');
const [{ id: mB }] = await reg(B, 'bob');
const [{ id: mC }] = await reg(C, 'cas');
await fails(reg(X, 'anna'), /members_username_key/);
await fails(reg(A, 'anna2'), /members_user_id_key/);
assert.equal((await db.query(`select role, is_admin from members where id = $1`, [mA])).rows[0].role, 'speler', 'nieuw = speler');
await db.query(`update members set is_admin = true where id = $1`, [mA]); // eerste admin: handmatig

// ── Lezen: alleen actieve teamleden ──
assert.equal((await user(B, `select * from members`)).length, 6, 'lid ziet iedereen (3 leden + 3 gasten)');
assert.equal((await user(X, `select * from members`)).length, 0, 'account zonder lidmaatschap ziet niets');
assert.equal((await user(X, `select * from team`)).length, 0);
await fails(as('anon', null, `select * from members`), /permission denied/);
await fails(user(B, `select * from team_secrets`), /permission denied/);
assert.equal((await user(B, `select * from audit_log`)).length, 0, 'speler ziet logboek niet');
assert.ok((await user(A, `select * from audit_log`)).length >= 3, 'admin ziet logboek');

// ── Niemand schrijft direct ──
await fails(user(A, `update members set role = 'coach' where id = $1`, [mB]), /permission denied/);
await fails(user(B, `update members set is_admin = true where id = $1`, [mB]), /permission denied/);
await fails(user(B, `insert into members (role, first_name) values ('gast', 'x')`), /permission denied/);
await fails(user(A, `delete from members where id = $1`, [mB]), /permission denied/);
await fails(user(A, `insert into audit_log (action) values ('nep')`), /permission denied/);

// ── Eigen profiel ──
await user(B, `select update_my_profile(' Bob ', 'van', 'Stekel', '  ')`);
const b = (await db.query(`select first_name, infix, last_name, nickname from members where id = $1`, [mB])).rows[0];
assert.deepEqual(b, { first_name: 'Bob', infix: 'van', last_name: 'Stekel', nickname: null }, 'trimmen, lege bijnaam = null');
await fails(user(B, `select update_my_profile('', null, 'x', null)`), /voornaam ontbreekt/);
await fails(user(X, `select update_my_profile('X', null, 'Y', null)`), /geen teamlid/);
await user(B, `select set_my_photo($1)`, [`${B}/foto-1.jpg`]);
await fails(user(B, `select set_my_photo($1)`, [`${A}/foto.jpg`]), /ongeldig fotopad/);
await fails(user(B, `select set_my_photo($1)`, [`${B}/../x.jpg`]), /ongeldig fotopad/);
await user(B, `select set_my_photo(null)`);

// ── Rollen: alleen admin ──
await fails(user(B, `select admin_set_role($1, 'coach')`, [mB]), /alleen voor admins/);
await user(A, `select admin_set_role($1, 'spelercoach')`, [mB]);
assert.equal((await db.query(`select role from members where id = $1`, [mB])).rows[0].role, 'spelercoach');
await fails(user(A, `select admin_set_role($1, 'gast')`, [mB]), /onbekende rol/);
const [{ id: gast }] = (await db.query(`select id from members where role = 'gast' limit 1`)).rows;
await fails(user(A, `select admin_set_role($1, 'speler')`, [gast]), /teamlid niet gevonden/);
assert.equal((await user(B, `select can_edit() ok`))[0].ok, true, 'spelercoach mag wijzigen');
assert.equal((await user(C, `select can_edit() ok`))[0].ok, false, 'speler niet');

// ── Admin: laatste admin blijft ──
await fails(user(A, `select admin_set_admin($1, false)`, [mA]), /laatste admin/);
await fails(user(A, `select admin_archive_member($1, true)`, [mA]), /laatste admin/);
await fails(user(A, `select admin_set_admin($1, true)`, [gast]), /teamlid niet gevonden/);
await user(A, `select admin_set_admin($1, true)`, [mB]);
await user(B, `select admin_set_admin($1, false)`, [mA]);  // tweede admin mag de eerste het recht afnemen
assert.equal((await user(A, `select is_admin() ok`))[0].ok, false);
await fails(user(B, `select admin_set_admin($1, false)`, [mB]), /laatste admin/);
await user(B, `select admin_set_admin($1, true)`, [mA]);

// ── Teamcode ──
await fails(user(C, `select admin_get_team_code()`), /alleen voor admins/);
assert.equal((await user(A, `select admin_get_team_code() c`))[0].c, code);
const [{ c: code2 }] = await user(A, `select admin_new_team_code() c`);
assert.notEqual(code2, code);
await fails(reg(X, 'xavier', code), /onbekende teamcode/, 'oude code werkt niet meer');
assert.equal((await user(C, `select count(*)::int n from members`))[0].n, 6, 'bestaande leden blijven werken');

// ── Verborgen account: alleen admins en het account zelf zien het ──
await db.query(`update members set is_hidden = true where id = $1`, [mA]);
assert.equal((await user(C, `select * from members`)).length, 5, 'gewoon lid ziet verborgen account niet');
assert.equal((await user(B, `select * from members`)).length, 6, 'admin ziet verborgen account wel');
await db.query(`update members set is_admin = false where id = $1`, [mA]);
assert.equal((await user(A, `select * from members where id = $1`, [mA])).length, 1, 'verborgen account ziet zichzelf');
await db.query(`update members set is_hidden = false, is_admin = true where id = $1`, [mA]);

// ── Archiveren ──
await fails(user(C, `select admin_archive_member($1, true)`, [mB]), /alleen voor admins/);
await user(A, `select admin_archive_member($1, true)`, [mC]);
assert.equal((await user(C, `select * from members`)).length, 0, 'gearchiveerd lid ziet niets meer');
await fails(user(C, `select update_my_profile('C', null, 'D', null)`), /geen teamlid/);
assert.equal((await user(A, `select count(*)::int n from members where archived_at is not null`))[0].n, 1, 'blijft in de historie');
await user(A, `select admin_archive_member($1, false)`, [mC]);
assert.equal((await user(C, `select * from members`)).length, 6);

// ── Profiel opschonen en logboek ──
await user(A, `select admin_clear_profile($1, true, true)`, [mA]);
assert.equal((await db.query(`select nickname from members where id = $1`, [mA])).rows[0].nickname, null);
const actions = (await user(A, `select action from audit_log order by id`)).map((r) => r.action);
for (const a of ['aanmelding', 'rol', 'admin_aan', 'admin_uit', 'teamcode_vernieuwd', 'gearchiveerd', 'teruggezet', 'profiel_opgeschoond'])
  assert.ok(actions.includes(a), `logboek bevat ${a}`);

// ── Homepage-indeling: alleen je eigen, alleen geldige vorm ──
const home = ['wedstrijd_volgende', 'competitie', 'topscorers', 'training', 'boetepot', 'kratjes', 'motm'];
await user(B, `select set_my_home($1)`, [home]);
assert.deepEqual((await user(B, `select home from member_prefs`))[0].home, home, 'eigen indeling bewaard');
assert.equal((await user(A, `select * from member_prefs`)).length, 0, 'indeling van een ander niet zichtbaar');
await fails(user(B, `select set_my_home($1)`, [home.slice(0, 6)]), /ongeldige indeling/);
await user(B, `select set_my_home($1)`, [[...home.slice(0, 6), 'competitie']]); // dubbel onderwerp mag (2026-12-13)
assert.equal((await user(B, `select home from member_prefs`))[0].home[6], 'competitie', 'dubbel onderwerp bewaard');
await fails(user(B, `select set_my_home($1)`, [[...home.slice(0, 6), 'X; drop']]), /ongeldige indeling/);
await fails(user(B, `insert into member_prefs (member_id, home) values ($1, $2)`, [mA, home]), /permission denied/);
await fails(as('anon', null, `select set_my_home($1)`, [home]), /permission denied/);
await fails(user(X, `select set_my_home($1)`, [home]), /geen teamlid/);
await user(B, `select set_my_home(null)`);
assert.equal((await user(B, `select * from member_prefs`)).length, 0, 'standaard herstellen');

// Vaste wedstrijden voor de tests hieronder: w1 en w2 gespeeld, w8 en w9 nog te spelen.
await db.query(`insert into matches (id, datum, tijd, tegenstander, thuis) values ('w1', current_date - 14, '14:30', 'Team A', true),
  ('w2', current_date - 7, null, 'Team B', false), ('w3', current_date - 3, null, 'Team C', true), ('w8', current_date + 5, '14:45', 'Team C', false), ('w9', current_date + 12, null, 'Team A', true)`);

// ── Aanwezigheid: iedereen ziet het, alleen je eigen keuze wijzigen, laatste keuze telt ──
await user(B, `select set_my_attendance('w9', 'ja')`);
await user(B, `select set_my_attendance('w9', 'nee')`);
await user(A, `select set_my_attendance('w8', 'ja')`);
const att = await user(A, `select member_id, activiteit_id, status from attendance order by activiteit_id`);
assert.deepEqual(att.map((r) => [r.member_id, r.activiteit_id, r.status]), [[mA, 'w8', 'ja'], [mB, 'w9', 'nee']], 'laatste keuze, voor iedereen zichtbaar');
await fails(user(B, `select set_my_attendance('w8', 'misschien')`), /Aanwezig of Afwezig/);
await fails(user(B, `select set_my_attendance('W8; drop', 'ja')`), /onbekende activiteit/);
await fails(user(B, `select set_my_attendance('w7', 'ja')`), /onbekende activiteit/);
await fails(user(B, `select set_my_attendance('w2', 'ja')`), /tot de aftrap/);
await fails(user(B, `insert into attendance (member_id, activiteit_id, status) values ($1, 'w8', 'nee')`, [mA]), /permission denied/);
await fails(user(B, `update attendance set status = 'nee'`), /permission denied/);
await fails(as('anon', null, `select * from attendance`), /permission denied/);
await fails(user(X, `select set_my_attendance('w8', 'ja')`), /geen teamlid/);
assert.equal((await user(X, `select * from attendance`)).length, 0, 'geen teamlid ziet niets');

// ── Agenda: iedereen leest, alleen spelercoach/coach schrijft; aanwezigheid tot het begin ──
const morgen = (await db.query(`select (current_date + 1)::text d`)).rows[0].d;
const later = (await db.query(`select (current_date + 15)::text d`)).rows[0].d;
await fails(user(C, `select activity_add('training', 'Training', $1, '20:00', 'Sportpark', null)`, [morgen]), /alleen voor spelercoach, coach en trainer/);
await fails(user(X, `select activity_add('training', 'Training', $1, '20:00', 'Sportpark', null)`, [morgen]), /alleen voor spelercoach, coach en trainer/);
await fails(as('anon', null, `select activity_add('training', 'Training', $1, '20:00', null, null)`, [morgen]), /permission denied/);
await fails(user(B, `select activity_add('wedstrijd', 'X', $1, null, null, null)`, [morgen]), /Training of Overig/);
await fails(user(B, `select activity_add('overig', '  ', $1, null, null, null)`, [morgen]), /titel ontbreekt/);
await fails(user(B, `select activity_add('overig', 'Feest', current_date - 1, null, null, null)`), /al voorbij/);
await fails(user(B, `select activity_add('training', 'Training', $1, '20:00', null, $1::date + 400)`, [morgen]), /maximaal een jaar/);
assert.equal((await user(B, `select activity_add('training', ' Training ', $1, '20:00', 'Sportpark', $2) n`, [morgen, later]))[0].n, 3, 'elke week: 3 keer in 15 dagen');
const acts = await user(C, `select id, titel, datum::text, reeks from activities order by datum`);
assert.equal(acts.length, 3, 'iedereen in het team leest de agenda');
assert.equal(acts[0].titel, 'Training');
assert.ok(acts[0].reeks && acts.every((r) => r.reeks === acts[0].reeks), 'zelfde reeks');
assert.equal((await user(X, `select * from activities`)).length, 0, 'geen teamlid ziet niets');
await fails(user(B, `insert into activities (soort, titel, datum) values ('overig', 'x', current_date + 1)`), /permission denied/);
await fails(user(B, `update activities set titel = 'x' where true`), /permission denied/);
const act = acts[0].id;
await fails(user(C, `select activity_update($1, 'overig', 'Teamavond', $2, '19:00', 'Kantine')`, [act, morgen]), /alleen voor spelercoach/);
await user(B, `select activity_update($1, 'overig', 'Teamavond', $2, '19:00', 'Kantine')`, [act, morgen]);
assert.deepEqual((await user(C, `select soort, titel, tijd::text, locatie from activities where id = $1`, [act]))[0], { soort: 'overig', titel: 'Teamavond', tijd: '19:00:00', locatie: 'Kantine' });
await user(C, `select set_my_attendance($1, 'ja')`, [act]);
await user(B, `select activity_cancel($1, true)`, [act]);
await fails(user(C, `select set_my_attendance($1, 'nee')`, [act]), /afgelast/);
await user(B, `select activity_cancel($1, false)`, [act]);
await user(C, `select set_my_attendance($1, 'nee')`, [act]);
const aanw = async (id) => (await db.query(`select count(*)::int n from attendance where activiteit_id = $1`, [id])).rows[0].n;
await user(B, `select activity_update($1, 'overig', 'Teamavond', $2, '20:00', 'Kantine')`, [act, morgen]);
assert.equal(await aanw(act), 1, 'activiteit: andere tijd, aanmeldingen blijven');
await user(B, `select activity_update($1, 'overig', 'Teamavond', current_date + 2, '20:00', 'Kantine')`, [act]);
assert.equal(await aanw(act), 0, 'activiteit: andere dag, opnieuw aanmelden');
await fails(user(C, `select set_my_attendance('00000000-0000-0000-0000-000000000000', 'ja')`), /onbekende activiteit/);
// begonnen: aanwezigheid, wijzigen en afgelasten kunnen niet meer
await db.query(`update activities set datum = current_date - 1 where id = $1`, [act]);
await fails(user(C, `select set_my_attendance($1, 'ja')`, [act]), /tot het begin/);
await fails(user(B, `select activity_update($1, 'overig', 'X', $2, null, null)`, [act, morgen]), /al begonnen/);
await fails(user(B, `select activity_cancel($1, true)`, [act]), /al begonnen/);
assert.deepEqual((await db.query(`select action from audit_log where action like 'activiteit%' order by id`)).rows.map((r) => r.action),
  ['activiteit_nieuw', 'activiteit_gewijzigd', 'activiteit_afgelast', 'activiteit_terug', 'activiteit_gewijzigd', 'activiteit_gewijzigd'], 'logboek');
await fails(user(B, `select require_editor()`), /permission denied/);
await fails(user(B, `select check_activity('overig', 'x', current_date + 1, null, null)`), /permission denied/);

// ── Posities: alleen je eigen, twee verschillende ──
await user(C, `select set_my_positions('SP', 'M')`);
assert.deepEqual((await user(A, `select pos1, pos2 from members where id = $1`, [mC]))[0], { pos1: 'SP', pos2: 'M' }, 'iedereen ziet posities');
await fails(user(C, `select set_my_positions('SP', 'SP')`), /twee verschillende/);
await fails(user(C, `select set_my_positions('SP', null)`), /1e en een 2e/);
await fails(user(C, `select set_my_positions('CVL', 'K')`), /onbekende positie/);
await fails(user(C, `update members set pos1 = 'K' where id = $1`, [mC]), /permission denied/);

// ── Opstellingen: concept per coach, definitief (met wisselbeurt 1 en 2) voor iedereen; eigen opstelling alleen voor jezelf ──
const per0 = JSON.stringify([{ K: mA, SP: mC, LB: gast }, null, { K: mA, SP: gast }, null]);
const vol = JSON.stringify([{ K: mA, SP: mC, LB: gast }, { K: mA, SP: gast }, { K: mC }, null]);
const gn = JSON.stringify({ [gast]: 'Piet' });
await fails(user(C, `select save_lineup_concept('w8', $1, '{}')`, [per0]), /alleen voor spelercoach/);
await fails(user(C, `select publish_lineup('w8', $1, '{}')`, [vol]), /alleen voor spelercoach/);
await user(B, `select save_lineup_concept('w8', $1, $2)`, [per0, gn]);
await user(B, `select save_lineup_concept('w8', $1, $2)`, [per0, gn]); // nog een keer: vervangt, geen tweede
assert.equal((await user(C, `select * from lineup_concepts`)).length, 0, 'concept: speler ziet niets');
await db.query(`update members set role = 'coach' where id = $1`, [mA]);
await user(A, `select save_lineup_concept('w8', $1, '{}')`, [JSON.stringify([{ K: mC }, null, null, null])]); // een coach zelf staat niet in het veld
assert.deepEqual((await user(B, `select member_id from lineup_concepts where wedstrijd_id = 'w8' order by member_id`)).map((r) => r.member_id).sort(), [mA, mB].sort(), 'coaches zien elkaars concept');
await db.query(`update members set role = 'speler' where id = $1`, [mA]);
assert.equal((await user(A, `select * from lineup_concepts`)).length, 0, 'weer speler: ziet geen concepten');
await fails(user(B, `select publish_lineup('w8', $1, '{}')`, [per0]), /wisselbeurt 1 en 2/);
await fails(user(B, `select publish_lineup('w8', $1, '{}')`, [JSON.stringify([{ K: mA }, { K: mC }, null, null])]), /wisselbeurt 1 en 2/);
await fails(user(B, `select publish_lineup('w77', $1, '{}')`, [vol]), /onbekende wedstrijd/);
await fails(user(B, `select save_lineup_concept('w77', $1, '{}')`, [per0]), /onbekende wedstrijd/);
assert.equal((await user(C, `select * from team_lineups`)).length, 0, 'nog niets definitief: speler ziet niets');
await user(B, `select publish_lineup('w8', $1, $2)`, [vol, gn]);
assert.deepEqual((await user(C, `select periodes, gasten from team_lineups where wedstrijd_id = 'w8'`))[0], { periodes: JSON.parse(vol), gasten: { [gast]: 'Piet' } }, 'definitief: iedereen, met gastnaam');
assert.deepEqual((await user(B, `select periodes from lineup_concepts where wedstrijd_id = 'w8' and member_id = $1`, [mB]))[0].periodes, JSON.parse(vol), 'definitief: eigen concept volgt mee');
for (const [bad, re] of [
  [[{ K: mA }], /ongeldige opstelling/],
  [[null, null, null, null], /ongeldige opstelling/],
  [[{ X: mA }, null, null, null], /ongeldige opstelling/],
  [[{ K: 'robert' }, null, null, null], /ongeldige opstelling/],
  [[{ K: mA, SP: mA }, null, null, null], /twee keer/],
  [[{ K: X }, null, null, null], /alleen spelers/],        // geen lid
]) await fails(user(B, `select save_lineup_concept('w9', $1, '{}')`, [JSON.stringify(bad)]), re);
await user(B, `select save_lineup_concept('w9', $1, '{}')`, [JSON.stringify([{ K: mB }, null, null, null])]); // spelercoach mag in de opstelling
for (const bad of [{ [mA]: 'Piet' }, { [gast]: '' }, { [gast]: ' Piet' }, { [gast]: 'x'.repeat(31) }, { [gast]: 3 }, ['Piet']])
  await fails(user(B, `select save_lineup_concept('w9', $1, $2)`, [per0, JSON.stringify(bad)]), /ongeldige gastnamen/);
await fails(user(B, `insert into team_lineups (wedstrijd_id, periodes) values ('w1', '[]')`), /permission denied/);
await fails(user(B, `insert into lineup_concepts (wedstrijd_id, member_id, periodes) values ('w1', $1, '[]')`, [mB]), /permission denied/);
assert.deepEqual((await db.query(`select action from audit_log where action like 'opstelling%' order by id`)).rows.map((r) => r.action), ['opstelling_definitief']);
await user(C, `select save_my_lineup($1, $2)`, [per0, gn]);
await user(C, `select save_my_lineup($1, '{}')`, [JSON.stringify([{ SP: mC }, null, null, null])]);
assert.deepEqual((await user(C, `select periodes, gasten from my_lineups`))[0], { periodes: [{ SP: mC }, null, null, null], gasten: {} }, 'eigen opstelling: laatste telt, wissels niet nodig');
await fails(user(C, `select save_my_lineup($1, $2)`, [per0, JSON.stringify({ [gast]: '' })]), /ongeldige gastnamen/);
assert.equal((await user(A, `select * from my_lineups`)).length, 0, 'eigen opstelling van een ander zie je niet');
await fails(user(C, `select check_lineup('[]')`), /permission denied/);
await fails(user(C, `select check_gasten('{}')`), /permission denied/);
await db.query(`update members set role = 'coach' where id = $1`, [mA]);
await fails(user(B, `select save_lineup_concept('w9', $1, '{}')`, [per0]), /alleen spelers/);
await db.query(`update members set role = 'speler' where id = $1`, [mA]);
// Wissel 3 vervalt (Rob 2026-12-15): de 4e plek moet leeg zijn; de migratie maakt bestaande opstellingen daar leeg
await fails(user(B, `select save_lineup_concept('w9', $1, '{}')`, [JSON.stringify([{ K: mB }, null, null, { K: mC }])]), /wissel 3 bestaat niet meer/);
await fails(user(B, `select publish_lineup('w9', $1, '{}')`, [JSON.stringify([{ K: mB }, { K: mB }, { K: mC }, { K: mC }])]), /wissel 3 bestaat niet meer/);
await fails(user(C, `select save_my_lineup($1, '{}')`, [JSON.stringify([{ SP: mC }, null, null, { SP: mC }])]), /wissel 3 bestaat niet meer/);
await db.query(`update my_lineups set periodes = $1 where member_id = $2`, [JSON.stringify([{ SP: mC }, null, { K: mC }, { SP: mC }]), mC]);
await db.exec(readFileSync(new URL('20261215000000_wissel3_weg.sql', dir), 'utf8'));
assert.deepEqual((await user(C, `select periodes from my_lineups`))[0].periodes, [{ SP: mC }, null, { K: mC }, null], 'migratie: wissel 3 leeg, de rest blijft');
assert.equal((await db.query(`select count(*)::int n from team_lineups where jsonb_typeof(periodes -> 3) <> 'null'`)).rows[0].n, 0, 'definitieve opstellingen zonder wissel 3');

// ── Kratjes: + en − door spelercoach/coach, alleen voor spelers ──
await fails(user(C, `select crate_add($1)`, [mA]), /alleen voor spelercoach/);
await user(B, `select crate_add($1)`, [mA]);
await user(B, `select crate_add($1)`, [mA]);
await user(B, `select crate_add($1)`, [mC]);
assert.equal((await user(C, `select count(*)::int n from crates where member_id = $1`, [mA]))[0].n, 2, 'iedereen ziet de kratjes');
await user(B, `select crate_remove($1)`, [mA]);
assert.equal((await user(C, `select count(*)::int n from crates where member_id = $1`, [mA]))[0].n, 1, '− haalt er één weg');
await user(B, `select crate_remove($1)`, [mA]);
await fails(user(B, `select crate_remove($1)`, [mA]), /geen kratjes/);
await fails(user(B, `select crate_add($1)`, [gast]), /alleen voor spelers/);
await fails(user(B, `insert into crates (member_id) values ($1)`, [mA]), /permission denied/);
assert.equal((await user(X, `select * from crates`)).length, 0, 'geen teamlid ziet niets');

// ── Uitslag met doelpunten en correcties ──
const goals = (arr) => JSON.stringify(arr);
await fails(user(C, `select set_match_result('w1', 1, 0, $1)`, [goals([{ door: mA, assist: null }])]), /alleen voor spelercoach/);
await fails(user(B, `select set_match_result('w1', 2, 0, $1)`, [goals([{ door: mA, assist: null }])]), /bij elk doelpunt/);
await fails(user(B, `select set_match_result('w1', -1, 0, '[]')`), /geldige eindstand/);
await fails(user(B, `select set_match_result('w1', 1, 0, $1)`, [goals([{ door: null, assist: mA }])]), /geen assist/);
await fails(user(B, `select set_match_result('w1', 1, 0, $1)`, [goals([{ door: mA, assist: mA }])]), /niet dezelfde/);
await fails(user(B, `select set_match_result('w1', 1, 0, $1)`, [goals([{ door: 'kapot', assist: null }])]), /ongeldig doelpunt/);
await fails(user(B, `select set_match_result('w1', 1, 0, $1)`, [goals([{ door: X, assist: null }])]), /alleen spelers en gastplekken/);
await user(B, `select set_match_result('w1', 3, 1, $1)`, [goals([{ door: mA, assist: mC }, { door: null, assist: null }, { door: gast, assist: mA }])]);
assert.deepEqual((await user(C, `select voor, tegen from match_results where wedstrijd_id = 'w1'`))[0], { voor: 3, tegen: 1 });
assert.deepEqual((await user(C, `select nr, door, assist from match_goals where wedstrijd_id = 'w1' order by nr`)).map((r) => [r.nr, r.door, r.assist]),
  [[1, mA, mC], [2, null, null], [3, gast, mA]], 'doelpunten in volgorde');
await user(B, `select set_match_result('w1', 1, 1, $1)`, [goals([{ door: mC, assist: null }])]);
assert.equal((await user(C, `select count(*)::int n from match_goals where wedstrijd_id = 'w1'`))[0].n, 1, 'wijzigen vervangt de doelpunten');
// Uitslag in twee helften (Rob 2026-12-15): helft per doelpunt en kaart, wisselbeurt alleen als die nodig is, tegendoelpunten in de 1e helft
const H = (sql, p) => user(B, sql, p);
await H(`select set_match_result(p_wedstrijd => 'w1', p_voor => 3, p_tegen => 2, p_goals => $1, p_kaarten => $2, p_tegen_h1 => 1)`, [goals([
  { door: mA, assist: mC, helft: 1, periode: 0, assist_periode: 1 }, { door: null, assist: null, helft: 2 }, { door: gast, assist: mA, helft: 2, periode: 2 }]),
  JSON.stringify([{ speler: mA, kleur: 'geel', helft: 2 }])]);
assert.equal((await user(C, `select tegen_h1 from match_results where wedstrijd_id = 'w1'`))[0].tegen_h1, 1, 'tegendoelpunten 1e helft');
assert.deepEqual((await user(C, `select helft, periode, assist_periode from match_goals where wedstrijd_id = 'w1' order by nr`)).map((r) => [r.helft, r.periode, r.assist_periode]),
  [[1, 0, 1], [2, null, null], [2, 2, null]], 'helft en wisselbeurt per doelpunt');
assert.equal((await user(C, `select helft from match_cards where wedstrijd_id = 'w1'`))[0].helft, 2, 'helft per kaart');
const g1 = (x) => goals([{ door: mA, assist: mC, ...x }]);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [g1({ helft: 3 })]), /1e of de 2e helft/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [g1({ helft: 'x' })]), /ongeldig doelpunt/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [g1({ periode: 0 })]), /alleen bij een doelpunt met een helft/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [g1({ helft: 1, periode: 2 })]), /valt niet in die helft/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [g1({ helft: 2, periode: 0 })]), /valt niet in die helft/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [g1({ helft: 1, assist_periode: 2 })]), /valt niet in die helft/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [goals([{ door: null, assist: null, helft: 1, periode: 1 }])]), /geen wisselbeurt/);
await fails(H(`select set_match_result('w1', 1, 0, $1)`, [goals([{ door: mA, assist: null, helft: 2, assist_periode: 1 }])]), /alleen bij een assist/);
await fails(H(`select set_match_result('w1', 0, 2, '[]', null, 3)`), /niet meer doelpunten/);
await fails(H(`select set_match_result('w1', 0, 2, '[]', null, -1)`), /niet meer doelpunten/);
await fails(H(`select set_match_result('w1', 0, 0, '[]', $1)`, [JSON.stringify([{ speler: mA, kleur: 'geel', helft: 0 }])]), /kaart valt in de 1e of de 2e helft/);
await fails(user(C, `select set_match_result('w1', 1, 0, $1, null, 0)`, [g1({ helft: 1 })]), /alleen voor spelercoach/);
await fails(user(B, `update match_goals set helft = 2 where wedstrijd_id = 'w1'`), /permission denied/);
// een uitslag zonder helften blijft kunnen (oude uitslagen, ongedaan maken van Don Carlo); kaarten weg = boetes weg
await H(`select set_match_result(p_wedstrijd => 'w1', p_voor => 1, p_tegen => 1, p_goals => $1, p_kaarten => '[]')`, [goals([{ door: mC, assist: null }])]);
assert.deepEqual((await user(C, `select r.tegen_h1, g.helft, g.periode from match_results r join match_goals g using (wedstrijd_id) where wedstrijd_id = 'w1'`))[0],
  { tegen_h1: null, helft: null, periode: null }, 'zonder helften: alles leeg');
assert.equal((await db.query(`select count(*)::int n from fines where wedstrijd_id = 'w1'`)).rows[0].n, 0, 'kaartboete van w1 weer weg');
await user(B, `select set_match_result('w1', 0, 2, '[]')`);
await fails(user(B, `select adjust_stat($1, 'goals', 2)`, [mA]), /\+1 of/);
await fails(user(B, `select adjust_stat($1, 'kaarten', 1)`, [mA]), /goals, assists, geel of rood/);
await fails(user(C, `select adjust_stat($1, 'goals', 1)`, [mA]), /alleen voor spelercoach/);
await user(B, `select adjust_stat($1, 'goals', 1)`, [mA]);
await user(B, `select adjust_stat($1, 'goals', 1)`, [mA]);
await user(B, `select adjust_stat($1, 'assists', -1)`, [mA]);
assert.deepEqual((await user(C, `select goals, assists from stat_corrections where member_id = $1`, [mA]))[0], { goals: 2, assists: -1 });
await fails(user(B, `select adjust_stat($1, 'goals', 1)`, [gast]), /alleen voor spelers/);
await fails(user(B, `update stat_corrections set goals = 9 where true`), /permission denied/);
await fails(user(B, `select require_player($1)`, [mA]), /permission denied/);
assert.deepEqual((await db.query(`select action from audit_log where action in ('kratje_plus','kratje_min','uitslag','correctie') order by id`)).rows.map((r) => r.action),
  ['kratje_plus', 'kratje_plus', 'kratje_plus', 'kratje_min', 'kratje_min', 'uitslag', 'uitslag', 'uitslag', 'uitslag', 'uitslag', 'correctie', 'correctie', 'correctie'], 'logboek');
// kaarten corrigeren: geen boete erbij
const boetesVoor = (await db.query(`select count(*)::int n from fines`)).rows[0].n;
await user(B, `select adjust_stat($1, 'geel', 1)`, [mA]);
await user(B, `select adjust_stat($1, 'geel', 1)`, [mA]);
await user(B, `select adjust_stat($1, 'rood', -1)`, [mA]);
assert.deepEqual((await user(C, `select goals, assists, geel, rood from stat_corrections where member_id = $1`, [mA]))[0], { goals: 2, assists: -1, geel: 2, rood: -1 });
await user(B, `select adjust_stat($1, 'rood', 1)`, [mC]);
assert.deepEqual((await user(C, `select goals, assists, geel, rood from stat_corrections where member_id = $1`, [mC]))[0], { goals: 0, assists: 0, geel: 0, rood: 1 }, 'nieuwe rij');
assert.equal((await db.query(`select count(*)::int n from fines`)).rows[0].n, boetesVoor, 'correctie geeft geen boete');

// ── Gelezen meldingen: per account, alleen je eigen ──
await user(C, `select mark_notes_read($1)`, [['aanw-t2026-12-10', 'ops-w8']]);
await user(C, `select mark_notes_read($1)`, [['ops-w8', 'posities']]);
assert.deepEqual((await user(C, `select note_id from notification_reads order by note_id`)).map((r) => r.note_id), ['aanw-t2026-12-10', 'ops-w8', 'posities'], 'dubbel = één keer');
assert.equal((await user(A, `select * from notification_reads`)).length, 0, 'van een ander zie je niets');
await fails(user(C, `select mark_notes_read($1)`, [['x y']]), /ongeldige melding/);
await fails(user(C, `select mark_notes_read($1)`, [Array.from({ length: 201 }, (_, i) => `n${i}`)]), /te veel/);
await fails(user(X, `select mark_notes_read($1)`, [['a']]), /geen teamlid/);
await fails(user(C, `insert into notification_reads (member_id, note_id) values ($1, 'x')`, [mA]), /permission denied/);
await user(C, `select mark_notes_read('{}')`);

// ── Kaarten bij de uitslag ──
const cards = (arr) => JSON.stringify(arr);
await user(B, `select set_match_result('w2', 0, 0, '[]', $1)`, [cards([{ speler: mA, kleur: 'geel' }, { speler: mA, kleur: 'geel' }, { speler: mC, kleur: 'rood' }])]);
assert.deepEqual((await user(C, `select member_id, kleur from match_cards where wedstrijd_id = 'w2' order by nr`)).map((r) => [r.member_id, r.kleur]),
  [[mA, 'geel'], [mA, 'geel'], [mC, 'rood']], 'kaarten opgeslagen');
await user(B, `select set_match_result('w2', 1, 0, $1)`, [goals([{ door: mA, assist: null }])]);
assert.equal((await user(C, `select count(*)::int n from match_cards where wedstrijd_id = 'w2'`))[0].n, 3, 'zonder kaarten blijven ze staan');
await fails(user(B, `select set_match_result('w2', 0, 0, '[]', $1)`, [cards([{ speler: mA, kleur: 'geel' }, { speler: mA, kleur: 'geel' }, { speler: mA, kleur: 'geel' }])]), /hoogstens 2 gele/);
await fails(user(B, `select set_match_result('w2', 0, 0, '[]', $1)`, [cards([{ speler: mA, kleur: 'rood' }, { speler: mA, kleur: 'rood' }])]), /hoogstens 2 gele en 1 rode/);
await fails(user(B, `select set_match_result('w2', 0, 0, '[]', $1)`, [cards([{ speler: mA, kleur: 'paars' }])]), /geel of rood/);
await fails(user(B, `select set_match_result('w2', 0, 0, '[]', $1)`, [cards([{ speler: X, kleur: 'geel' }])]), /alleen spelers en gastplekken/);
await fails(user(B, `select set_match_result('w2', 0, 0, '[]', $1)`, [cards([{ speler: 'kapot', kleur: 'geel' }])]), /ongeldige kaart/);
assert.equal((await user(C, `select count(*)::int n from match_cards where wedstrijd_id = 'w2'`))[0].n, 3, 'mislukte poging verandert niets');
await user(B, `select set_match_result('w2', 0, 0, '[]', '[]')`);
assert.equal((await user(C, `select count(*)::int n from match_cards where wedstrijd_id = 'w2'`))[0].n, 0, 'lege lijst haalt alles weg');
await fails(user(B, `insert into match_cards values ('w2', 1, $1, 'geel')`, [mA]), /permission denied/);

// ── Kaart = automatisch boete (Geel/Rood), opnieuw gemaakt bij een nieuwe uitslag; gastplekken krijgen geen boete ──
const kb = () => user(C, `select member_id, naam, bedrag::float b from fines where wedstrijd_id = 'w3' order by id`);
await user(B, `select set_match_result('w3', 0, 0, '[]', $1)`, [cards([{ speler: mA, kleur: 'geel' }, { speler: mC, kleur: 'rood' }, { speler: gast, kleur: 'geel' }])]);
assert.deepEqual((await kb()).map((r) => [r.member_id, r.naam, r.b]), [[mA, 'Geel', 10], [mC, 'Rood', 25]], 'kaartboetes');
await user(B, `select set_match_result('w3', 0, 0, '[]', $1)`, [cards([{ speler: mA, kleur: 'geel' }])]);
assert.deepEqual((await kb()).map((r) => [r.member_id, r.naam]), [[mA, 'Geel']], 'nieuwe uitslag: boetes opnieuw');
await user(B, `select set_match_result('w3', 0, 0, '[]')`);
assert.equal((await kb()).length, 1, 'zonder kaarten-lijst blijven de boetes staan');
await user(B, `select set_match_result('w3', 0, 0, '[]', '[]')`);
assert.equal((await kb()).length, 0, 'kaarten weg = kaartboetes weg');

// ── Polls: maken (spelercoach/coach), stemmen en wijzigen tot de deadline, anoniem ──
const pollTot = (await db.query(`select (current_date + 3)::text d`)).rows[0].d;
await fails(user(C, `select poll_add('Vraag?', array['a','b'], $1, null, false)`, [pollTot]), /alleen voor spelercoach/);
await fails(user(B, `select poll_add('Vraag?', array['a'], $1, null, false)`, [pollTot]), /2 tot 8/);
await fails(user(B, `select poll_add('Vraag?', array['a','A'], $1, null, false)`, [pollTot]), /hetzelfde/);
await fails(user(B, `select poll_add(' ', array['a','b'], $1, null, false)`, [pollTot]), /vraag/);
await fails(user(B, `select poll_add('Vraag?', array['a','b'], current_date - 1, null, false)`), /voorbij/);
const p1 = (await user(B, `select poll_add(' Teamavond? ', array['Ja',' ','Nee'], $1, null, false) id`, [pollTot]))[0].id;
assert.deepEqual((await user(C, `select vraag, opties from polls where id = $1`, [p1]))[0], { vraag: 'Teamavond?', opties: ['Ja', 'Nee'] }, 'lege antwoorden weg');
await user(C, `select poll_vote($1, 0)`, [p1]);
await user(C, `select poll_vote($1, 1)`, [p1]);
await user(A, `select poll_vote($1, 1)`, [p1]);
await fails(user(C, `select poll_vote($1, 2)`, [p1]), /onbekend antwoord/);
await fails(user(X, `select poll_vote($1, 0)`, [p1]), /geen teamlid/);
assert.deepEqual((await user(A, `select member_id, optie from poll_votes where poll_id = $1 order by member_id`, [p1])).length, 2, 'open poll: stemmen zichtbaar');
assert.deepEqual((await user(C, `select optie, n from poll_counts() where poll_id = $1`, [p1])), [{ optie: 1, n: 2 }], 'wijzigen telt één keer');
const p2 = (await user(B, `select poll_add('Geheim?', array['x','y'], $1, '20:00', true) id`, [pollTot]))[0].id;
await user(C, `select poll_vote($1, 0)`, [p2]);
await user(A, `select poll_vote($1, 1)`, [p2]);
assert.equal((await user(C, `select * from poll_votes where poll_id = $1`, [p2])).length, 1, 'anoniem: alleen je eigen stem');
assert.equal((await user(C, `select sum(n)::int s from poll_counts() where poll_id = $1`, [p2]))[0].s, 2, 'anoniem: aantallen wel');
await db.query(`update polls set sluit_datum = current_date - 1 where id = $1`, [p2]);
await fails(user(C, `select poll_vote($1, 1)`, [p2]), /gesloten/);
await fails(user(C, `insert into poll_votes values ($1, $2, 0)`, [p1, mC]), /permission denied/);
await fails(user(C, `select poll_delete($1)`, [p1]), /alleen voor spelercoach/);
await user(B, `select poll_delete($1)`, [p1]);
assert.equal((await user(C, `select * from poll_votes where poll_id = $1`, [p1])).length, 0, 'poll weg = stemmen weg');
assert.equal((await user(X, `select * from polls`)).length, 0, 'geen teamlid ziet niets');

// ── Boetepot: uitdelen en verwijderen door spelercoach/coach, geen open of betaald ──
assert.equal((await user(C, `select count(*)::int n from fine_types`))[0].n, 26, 'boetelijst staat erin (25 + Adtje geweigerd)');
await fails(user(C, `select fine_add($1, 'b3')`, [mA]), /alleen voor spelercoach/);
await fails(user(B, `select fine_add($1, 'b99')`, [mA]), /onbekende boete/);
await fails(user(B, `select fine_add($1, 'b3')`, [gast]), /alleen voor spelers/);
const f1 = (await user(B, `select fine_add($1, 'b3') id`, [mA]))[0].id;
await user(B, `select fine_add($1, 'b9')`, [mA]);
await user(B, `select fine_add($1, 'b1')`, [mC]);
// Trainer (Rob 2026-12-08): zelfde rechten als de coach, maar geen boetes; coaches wel.
const auditVoor = (await db.query(`select max(id) m from audit_log`)).rows[0].m;
await user(A, `select admin_set_role($1, 'trainer')`, [mC]);
const ft = (await user(C, `select fine_add($1, 'b1') id`, [mA]))[0].id; // trainer deelt uit
await fails(user(B, `select fine_add($1, 'b1')`, [mC]), /alleen voor spelers, spelercoaches en coaches/);
assert.equal((await user(C, `select can_edit() ok`))[0].ok, true, 'trainer mag bewerken');
await fails(user(B, `select crate_add($1)`, [mC]), /alleen voor spelers, spelercoaches en coaches/); // trainer: geen kratjes
await user(A, `select admin_set_role($1, 'coach')`, [mC]);
const fc = (await user(B, `select fine_add($1, 'b1') id`, [mC]))[0].id; // coach krijgt een boete
await user(B, `select crate_add($1)`, [mC]); // en haalt kratjes
await db.query(`delete from crates where id = (select max(id) from crates where member_id = $1)`, [mC]);
await db.query(`delete from fines where id in ($1, $2)`, [ft, fc]);
await db.query(`delete from audit_log where id > $1`, [auditVoor]); // het logboek verderop telt zonder deze proef
await user(A, `select admin_set_role($1, 'speler')`, [mC]);
assert.deepEqual((await user(C, `select naam, bedrag::float b from fines where member_id = $1 order by id`, [mA])).map((r) => [r.naam, r.b]),
  [['Geel', 10], ['Bal over het hek (wedstrijd)', 7.5]], 'naam en bedrag vastgelegd');
await db.query(`update fine_types set bedrag = 12 where id = 'b3'`);
assert.equal((await user(C, `select bedrag::float b from fines where id = $1`, [f1]))[0].b, 10, 'later bedrag wijzigen verandert oude boete niet');
await db.query(`update fine_types set bedrag = 10 where id = 'b3'`);
await fails(user(C, `select fine_delete($1)`, [f1]), /alleen voor spelercoach/);
await user(B, `select fine_delete($1)`, [f1]);
await fails(user(B, `select fine_delete($1)`, [f1]), /bestaat niet/);
await fails(user(B, `insert into fines (member_id, naam, bedrag) values ($1, 'x', 1)`, [mA]), /permission denied/);
await fails(user(B, `delete from fines where true`), /permission denied/);
assert.equal((await user(X, `select * from fines`)).length, 0, 'geen teamlid ziet niets');
assert.deepEqual((await db.query(`select action, details->>'boete' b from audit_log where action like 'boete%' order by id`)).rows.map((r) => [r.action, r.b]),
  [['boete_uitgedeeld', 'Geel'], ['boete_uitgedeeld', 'Bal over het hek (wedstrijd)'], ['boete_uitgedeeld', 'Te laat (training)'], ['boete_verwijderd', 'Geel']], 'logboek');

// ── Boetelijst aanpassen (spelercoach/coach) ──
await fails(user(C, `select fine_type_save('b1', 'Te laat (training)', 3)`), /alleen voor spelercoach/);
await fails(user(B, `select fine_type_save('b1', ' ', 3)`), /naam/);
await fails(user(B, `select fine_type_save('b1', 'Te laat (training)', 0)`), /bedrag/);
await fails(user(B, `select fine_type_save('b1', 'Te laat (training)', 2.555)`), /2 cijfers/);
await fails(user(B, `select fine_type_save(null, 'geel', 5)`), /staat al/);
await user(B, `select fine_type_save('b1', 'Te laat (training)', 3)`);
assert.equal((await user(C, `select bedrag::float b from fine_types where id = 'b1'`))[0].b, 3, 'bedrag gewijzigd');
const nieuw = (await user(B, `select fine_type_save('', 'Telefoon in de kleedkamer', 2.5) id`))[0].id;
assert.equal(nieuw, 'b27', 'nieuwe boete krijgt het volgende nummer (b26 = Adtje geweigerd)');
await user(B, `select fine_add($1, $2)`, [mA, nieuw]);
await user(B, `select fine_type_delete($1)`, [nieuw]);
assert.equal((await user(C, `select naam from fines where member_id = $1 and naam = 'Telefoon in de kleedkamer'`, [mA])).length, 1, 'uitgedeelde boete blijft na weghalen uit de lijst');
await fails(user(B, `select fine_type_delete('b3')`), /kan niet weg/);
await fails(user(B, `update fine_types set bedrag = 1 where true`), /permission denied/);
await user(B, `select fine_type_save('b1', 'Te laat (training)', 2)`);

// ── Wedstrijden: iedereen leest, alleen de coach voegt toe, wijzigt, verplaatst en gelast af ──
await fails(user(C, `select match_add(current_date + 3, '14:30', 'Team D', true, 'Sportpark')`), /alleen voor spelercoach/);
await fails(as('anon', null, `select match_add(current_date + 3, null, 'Team D', true, null)`), /permission denied/);
await fails(user(B, `select match_add(null, null, 'Team D', true, null)`), /datum ontbreekt/);
await fails(user(B, `select match_add(current_date + 3, null, '  ', true, null)`), /tegenstander ontbreekt/);
await fails(user(B, `select match_add(current_date + 3, null, 'odc o23-3', true, null)`), /tegen zichzelf/);
await fails(user(B, `select match_add(current_date + 3, null, 'Team D', null, null)`), /thuis of uit/);
await fails(user(B, `select match_add(current_date + 400, null, 'Team D', true, null)`), /binnen een jaar/);
const [{ id: wD }] = await user(B, `select match_add(current_date + 3, '14:30', ' Team D ', true, ' Sportpark ') id`);
const [{ id: wOud }] = await user(B, `select match_add(current_date - 30, null, 'Team E', false, null) id`); // al gespeeld: mag, voor het hele seizoen
assert.deepEqual((await user(C, `select tegenstander, thuis, locatie, tijd::text from matches where id = $1`, [wD]))[0], { tegenstander: 'Team D', thuis: true, locatie: 'Sportpark', tijd: '14:30:00' }, 'iedereen leest');
assert.equal((await user(X, `select * from matches`)).length, 0, 'geen teamlid ziet niets');
await fails(user(B, `insert into matches (datum, tegenstander, thuis) values (current_date, 'x', true)`), /permission denied/);
await fails(user(B, `update matches set tegenstander = 'x' where true`), /permission denied/);
await fails(user(C, `select match_update($1, current_date + 4, '15:00', 'Team D', true, null)`, [wD]), /alleen voor spelercoach/);
await user(B, `select match_update($1, current_date + 4, '15:00', 'Team D', true, null)`, [wD]);
await user(B, `select match_update($1, current_date + 4, '15:00', 'Team D2', false, 'Elders')`, [wD]);
assert.deepEqual((await user(C, `select tegenstander, thuis, locatie from matches where id = $1`, [wD]))[0], { tegenstander: 'Team D2', thuis: false, locatie: 'Elders' });
await fails(user(B, `select match_update('bestaat-niet', current_date, null, 'x', true, null)`), /niet gevonden/);
await user(C, `select set_my_attendance($1, 'ja')`, [wD]);
await user(B, `select match_cancel($1, true)`, [wD]);
await fails(user(C, `select set_my_attendance($1, 'nee')`, [wD]), /afgelast/);
await fails(user(B, `select set_match_result($1, 0, 0, '[]')`, [wD]), /afgelast/);
await user(B, `select match_cancel($1, false)`, [wD]);
await fails(user(B, `select set_match_result($1, 0, 0, '[]')`, [wD]), /vanaf de wedstrijddag/);
await fails(user(B, `select set_match_result('w77', 0, 0, '[]')`), /onbekende wedstrijd/);
await fails(user(B, `select set_match_result($1, 2, 2, '[]')`, [wOud]), /bij elk doelpunt/);
await user(B, `select set_match_result($1, 0, 1, '[]')`, [wOud]);
await fails(user(B, `select match_cancel($1, true)`, [wOud]), /al een uitslag/);
assert.deepEqual((await db.query(`select action from audit_log where action like 'wedstrijd%' order by id`)).rows.map((r) => r.action),
  ['wedstrijd_nieuw', 'wedstrijd_nieuw', 'wedstrijd_verplaatst', 'wedstrijd_gewijzigd', 'wedstrijd_afgelast', 'wedstrijd_terug'], 'logboek wedstrijden');
await fails(user(B, `select check_match(current_date, 'x', true)`), /permission denied/);
// Simulatie 2026-12-09: ook "ODC" en andere schrijfwijzen; andere dag = opnieuw aanmelden; weghalen zonder uitslag
await fails(user(B, `select match_add(current_date + 3, null, 'ODC', true, null)`), /tegen zichzelf/);
await fails(user(B, `select match_add(current_date + 3, null, ' o.d.c. o23 3', true, null)`), /tegen zichzelf/);
assert.equal((await db.query(`select is_eigen_team('ODC O23-2') a`)).rows[0].a, false, 'een ander ODC-team mag');
await fails(user(B, `select is_eigen_team('ODC')`), /permission denied/);
assert.equal(await aanw(wD), 1);
await user(B, `select match_update($1, current_date + 4, '16:00', 'Team D2', false, 'Elders')`, [wD]);
assert.equal(await aanw(wD), 1, 'wedstrijd: andere tijd, aanmeldingen blijven');
await user(B, `select match_update($1, current_date + 5, '16:00', 'Team D2', false, 'Elders')`, [wD]);
assert.equal(await aanw(wD), 0, 'wedstrijd: andere dag, opnieuw aanmelden');
await db.query(`insert into attendance (member_id, activiteit_id, status) values ($1, $2, 'ja')`, [mC, wOud]);
await user(B, `select match_update($1, current_date - 31, null, 'Team E', false, null)`, [wOud]);
assert.equal(await aanw(wOud), 1, 'met uitslag: datum corrigeren laat de aanmeldingen staan');
await fails(user(C, `select match_delete($1)`, [wD]), /alleen voor spelercoach/);
await fails(user(B, `select match_delete($1)`, [wOud]), /al een uitslag/);
await user(C, `select set_my_attendance($1, 'ja')`, [wD]);
await user(B, `select match_delete($1)`, [wD]);
assert.equal(await aanw(wD), 0, 'weghalen: aanmeldingen gaan mee');
assert.equal((await db.query(`select count(*)::int n from matches where id = $1`, [wD])).rows[0].n, 0, 'weggehaald');
await fails(user(B, `select match_delete($1)`, [wD]), /niet gevonden/);
assert.equal((await db.query(`select details->>'tegenstander' t from audit_log where action = 'wedstrijd_weg'`)).rows[0].t, 'Team D2', 'logboek: weggehaald');

// ── Overige resultaten: iedereen leest, de coach vult in; ODC hoort er niet in ──
await fails(user(C, `select league_match_add(current_date - 2, null, 'Team A', 'Team B', 1, 0)`), /alleen voor spelercoach/);
await fails(user(B, `select league_match_add(current_date - 2, null, 'Team A', 'team a', null, null)`), /tegen zichzelf/);
await fails(user(B, `select league_match_add(current_date - 2, null, 'ODC O23-3', 'Team B', null, null)`), /in het programma/);
await fails(user(B, `select league_match_add(current_date - 2, null, 'Team A', ' odc', null, null)`), /in het programma/);
await fails(user(B, `select league_match_add(current_date - 2, null, 'Team A', '', null, null)`), /beide teams/);
await fails(user(B, `select league_match_add(current_date - 2, null, 'Team A', 'Team B', 1, null)`), /beide scores/);
await fails(user(B, `select league_match_add(current_date - 2, null, 'Team A', 'Team B', -1, 0)`), /geldige uitslag/);
const [{ id: lA }] = await user(B, `select league_match_add(current_date + 2, '14:30', 'Team A', 'Team B', null, null) id`);
await user(B, `select league_match_update($1, current_date - 1, '14:30', 'Team A', 'Team B', 3, 1)`, [lA]);
assert.deepEqual((await user(C, `select thuis, uit, voor, tegen from league_matches`))[0], { thuis: 'Team A', uit: 'Team B', voor: 3, tegen: 1 }, 'speler ziet de uitslag');
assert.equal((await user(X, `select * from league_matches`)).length, 0, 'geen teamlid ziet niets');
await fails(user(C, `select league_match_update($1, current_date, null, 'Team A', 'Team B', 0, 0)`, [lA]), /alleen voor spelercoach/);
await fails(user(B, `update league_matches set voor = 9 where true`), /permission denied/);
await fails(user(C, `select league_match_delete($1)`, [lA]), /alleen voor spelercoach/);
await user(B, `select league_match_delete($1)`, [lA]);
await fails(user(B, `select league_match_delete($1)`, [lA]), /niet gevonden/);
assert.deepEqual((await db.query(`select action from audit_log where action like 'competitie%' order by id`)).rows.map((r) => r.action),
  ['competitie_nieuw', 'competitie_gewijzigd', 'competitie_weg'], 'logboek overige resultaten');

// ── Don Carlo: daglimiet, logboek, uitslag wissen ──
await fails(user(C, `select don_carlo_tick()`), /alleen voor spelercoach/);
await fails(user(C, `select don_carlo_log('boete', 'x')`), /alleen voor spelercoach/);
assert.equal((await user(B, `select don_carlo_tick() n`))[0].n, 39, 'eerste vraag: nog 39');
await db.query(`insert into don_carlo_calls (member_id) select $1 from generate_series(1, 39)`, [mB]);
await fails(user(B, `select don_carlo_tick()`), /40 vragen per 24 uur/);
await db.query(`update don_carlo_calls set created_at = now() - interval '25 hours' where member_id = $1`, [mB]);
assert.equal((await user(B, `select don_carlo_tick() n`))[0].n, 39, 'na 24 uur weer ruimte');
await fails(user(B, `select * from don_carlo_calls`), /permission denied/);
await fails(user(B, `select don_carlo_log('drop table', 'x')`), /onbekende actie/);
await user(B, `select don_carlo_log('boete', $1)`, ['Jorn bal over het hek ' + 'x'.repeat(400)]);
const dc = (await db.query(`select details from audit_log where action = 'don_carlo' order by id desc limit 1`)).rows[0].details;
assert.equal(dc.actie, 'boete'); assert.equal(dc.zin.length, 300, 'zin ingekort');
await user(B, `select set_match_result('w3', 1, 0, $1, $2)`, [goals([{ door: mC, assist: null }]), JSON.stringify([{ speler: mC, kleur: 'geel' }])]);
assert.equal((await db.query(`select count(*)::int n from fines where wedstrijd_id = 'w3'`)).rows[0].n, 1, 'kaartboete');
await fails(user(C, `select clear_match_result('w3')`), /alleen voor spelercoach/);
await user(B, `select clear_match_result('w3')`);
for (const t of ['match_results', 'match_goals', 'match_cards', 'fines'])
  assert.equal((await db.query(`select count(*)::int n from ${t} where wedstrijd_id = 'w3'`)).rows[0].n, 0, `gewist: ${t}`);
await fails(user(B, `select clear_match_result('w3')`), /geen uitslag/);

// ── Man of the Match: 48 uur na de eerste uitslag, alleen je eigen stem leesbaar, winnaar pas na sluiting ──
const [D, E] = [4, 5].map(uid);
const [{ id: mD }] = await reg(D, 'dirk', code2);
const [{ id: mE }] = await reg(E, 'eva', code2);
await user(A, `select admin_set_role($1, 'coach')`, [mD]);
await user(A, `select admin_set_role($1, 'trainer')`, [mE]);
const [{ h }] = (await db.query(`select extract(epoch from sluit - now()) / 3600 h from motm_rounds where wedstrijd_id = 'w1'`)).rows;
assert.ok(h > 47.9 && h <= 48, 'stemming sluit 48 uur na de uitslag');
assert.equal((await db.query(`select count(*)::int n from motm_rounds where wedstrijd_id = 'w3'`)).rows[0].n, 1, 'uitslag gewist: stemming blijft bewaard');
await fails(user(A, `select motm_vote('w3', $1)`, [mA]), /geen uitslag/);
await fails(user(A, `select motm_vote('w1', $1)`, [mD]), /niet kiesbaar/); // coach
await fails(user(A, `select motm_vote('w1', $1)`, [mE]), /niet kiesbaar/); // trainer
await fails(user(A, `select motm_vote('w1', $1)`, [gast]), /niet kiesbaar/);
await fails(user(X, `select motm_vote('w1', $1)`, [mA]), /geen teamlid/);
await fails(user(A, `select motm_vote('w77', $1)`, [mA]), /geen stemming/);
await fails(user(A, `insert into motm_votes (wedstrijd_id, member_id, keuze) values ('w1', $1, $1)`, [mA]), /permission denied/);
await fails(user(A, `select motm_winners('w1')`), /permission denied/);
await user(A, `select motm_vote('w1', $1)`, [mA]); // op jezelf mag
await user(C, `select motm_vote('w1', $1)`, [mC]);
await user(C, `select motm_vote('w1', $1)`, [mA]); // keuze wijzigen
await user(D, `select motm_vote('w1', $1)`, [mC]); // coach stemt mee
await user(E, `select motm_vote('w1', $1)`, [mC]); // trainer stemt mee
assert.deepEqual(await user(C, `select keuze from motm_votes`), [{ keuze: mA }], 'alleen je eigen stem (gewijzigd)');
assert.equal((await user(A, `select * from motm_votes`)).length, 1, 'ook een admin ziet alleen zijn eigen stem');
assert.equal((await user(B, `select winnaars from motm_stand() where wedstrijd_id = 'w1'`))[0].winnaars, null, 'open: geen tussenstand');
assert.equal((await user(X, `select * from motm_stand()`)).length, 0, 'geen teamlid ziet niets');
await db.query(`update motm_rounds set sluit = now() - interval '1 minute' where wedstrijd_id in ('w1', 'w2')`);
await fails(user(B, `select motm_vote('w1', $1)`, [mA]), /gesloten/);
assert.deepEqual((await user(B, `select winnaars from motm_stand() where wedstrijd_id = 'w1'`))[0].winnaars, [mC], '2-2: de stemmen van coach en trainer beslissen');
await user(B, `select set_match_result('w1', 0, 3, '[]')`);
assert.deepEqual((await user(B, `select winnaars from motm_stand() where wedstrijd_id = 'w1'`))[0].winnaars, [mC], 'uitslag wijzigen heropent niets');
await db.query(`update motm_rounds set sluit = now() + interval '1 hour', winnaars = null where wedstrijd_id = 'w2'`);
await user(A, `select motm_vote('w2', $1)`, [mA]);
await user(B, `select motm_vote('w2', $1)`, [mC]);
await db.query(`update motm_rounds set sluit = now() - interval '1 minute' where wedstrijd_id = 'w2'`);
assert.deepEqual(new Set((await user(C, `select winnaars from motm_stand() where wedstrijd_id = 'w2'`))[0].winnaars), new Set([mA, mC]), 'nog gelijk: allebei MotM');
await db.query(`update motm_rounds set sluit = now() - interval '1 minute' where true`);
assert.ok((await user(C, `select winnaars from motm_stand()`)).every((r) => r.winnaars !== null), 'gesloten rondes worden vastgezet');
// Uitslag opnieuw na leegmaken (simulatie 2026-12-09): zonder stemmen een nieuwe stemming, met stemmen loopt hij door
const r3 = async () => (await db.query(`select sluit, winnaars from motm_rounds where wedstrijd_id = 'w3'`)).rows[0];
await user(B, `select set_match_result('w3', 0, 0, '[]')`);
const open3 = await r3();
assert.ok(open3.sluit > new Date(Date.now() + 47.9 * 3600e3) && open3.winnaars === null, 'zonder stemmen: nieuwe stemming van 48 uur');
await user(D, `select motm_vote('w3', $1)`, [mA]);
await user(B, `select clear_match_result('w3')`);
await fails(user(D, `select motm_vote('w3', $1)`, [mC]), /geen uitslag/);
await user(B, `select set_match_result('w3', 1, 0, $1)`, [goals([{ door: mA, assist: null }])]);
assert.equal((await db.query(`select count(*)::int n from motm_votes where wedstrijd_id = 'w3'`)).rows[0].n, 1, 'uitslag opnieuw: stem blijft');
assert.equal((await r3()).sluit.getTime(), open3.sluit.getTime(), 'uitslag opnieuw: stemming loopt door');
await user(B, `select clear_match_result('w3')`);
await user(B, `select match_cancel('w3', true)`);
assert.equal((await db.query(`select count(*)::int n from motm_rounds where wedstrijd_id = 'w3'`)).rows[0].n, 0, 'afgelast: oude stemming weg');
await user(B, `select match_cancel('w3', false)`);

// ── Fantasy en ODCorito: aangepaste lijst per wedstrijd (Rob 2026-12-15); de gewone registratie blijft ongemoeid ──
await user(B, `select set_match_result('w1', 1, 3, $1, $2, 1)`, [goals([{ door: mA, assist: mC, helft: 1 }]), JSON.stringify([{ speler: mC, kleur: 'geel', helft: 2 }])]);
const gewoon = async () => JSON.stringify((await db.query(`select (select json_agg(g order by nr) from match_goals g where wedstrijd_id = 'w1') g,
  (select json_agg(c order by nr) from match_cards c where wedstrijd_id = 'w1') c, (select json_agg(f order by id) from fines f where wedstrijd_id = 'w1') f,
  (select row_to_json(r) from match_results r where wedstrijd_id = 'w1') r`)).rows[0]);
const voorSpel = await gewoon();
const sp = (arr) => JSON.stringify(arr), spZet = (wie, w, arr) => user(wie, `select set_spel_correctie($1, $2)`, [w, sp(arr)]);
const lijst = [{ soort: 'doelpunt', speler: mC, linie: 'A', helft: 1 }, { soort: 'assist', speler: mA, linie: 'M', helft: 1, doel_nr: 1 }, { soort: 'kaart', speler: mC, kleur: 'geel', helft: 2 }];
await fails(spZet(C, 'w1', lijst), /alleen voor spelercoach/);
await fails(user(B, `insert into spel_correcties (wedstrijd_id) values ('w1')`), /permission denied/);
await fails(user(B, `insert into spel_acties (wedstrijd_id, nr, soort, member_id) values ('w1', 1, 'kaart', $1)`, [mA]), /permission denied/);
await fails(spZet(B, 'w9', lijst), /nog geen uitslag/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: gast, linie: 'A' }]), /alleen spelers en spelercoaches/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mE, linie: 'A' }]), /alleen spelers en spelercoaches/); // trainer
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mD, linie: 'A' }]), /alleen spelers en spelercoaches/); // coach
await fails(spZet(B, 'w1', [{ soort: 'assist', speler: mA, linie: 'M', doel_nr: 2 }]), /hoort bij een doelpunt/);
await fails(spZet(B, 'w1', [{ soort: 'kaart', speler: mA, kleur: 'geel' }, { soort: 'assist', speler: mC, linie: 'M', doel_nr: 1 }]), /hoort bij een doelpunt/); // nr 1 is een kaart
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mA, linie: 'A' }, { soort: 'assist', speler: mA, linie: 'A', doel_nr: 1 }]), /niet dezelfde/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mA, linie: 'A' }, { soort: 'assist', speler: mC, linie: 'M', doel_nr: 1 }, { soort: 'assist', speler: mB, linie: 'M', doel_nr: 1 }]), /hoogstens één assist/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mA, linie: 'A', helft: 1 }, { soort: 'assist', speler: mC, linie: 'M', helft: 2, doel_nr: 1 }]), /dezelfde helft/);
// wie later gearchiveerd is (of een andere rol kreeg), kan in een wedstrijd waarin hij scoorde, assisteerde of een kaart kreeg nog in de lijst
await db.query(`update members set archived_at = now() where id = $1`, [mC]);
await spZet(B, 'w1', [{ soort: 'kaart', speler: mC, kleur: 'geel' }]);
await db.query(`update members set archived_at = null where id = $1`, [mC]);
await user(B, `select clear_spel_correctie('w1')`);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mA }]), /linie in/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mA, linie: 'X' }]), /ongeldige linie/);
await fails(spZet(B, 'w1', [{ soort: 'kaart', speler: mA, kleur: 'geel', linie: 'A' }]), /geen linie/);
await fails(spZet(B, 'w1', [{ soort: 'kaart', speler: mA }]), /geel of rood/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: mA, linie: 'A', kleur: 'rood' }]), /alleen een kaart/);
await fails(spZet(B, 'w1', [{ soort: 'boete', speler: mA }]), /doelpunt, assist of kaart/);
await fails(spZet(B, 'w1', [{ soort: 'doelpunt', speler: 'kapot', linie: 'A' }]), /ongeldige regel/);
await fails(spZet(B, 'w1', Array.from({ length: 61 }, () => ({ soort: 'kaart', speler: mA, kleur: 'geel' }))), /ongeldige lijst/);
await spZet(E, 'w1', lijst); // de trainer is staf
assert.deepEqual((await user(C, `select nr, soort, member_id, linie, helft, doel_nr, kleur from spel_acties where wedstrijd_id = 'w1' order by nr`)).map(Object.values),
  [[1, 'doelpunt', mC, 'A', 1, null, null], [2, 'assist', mA, 'M', 1, 1, null], [3, 'kaart', mC, null, 2, null, 'geel']], 'iedereen leest de lijst');
assert.equal((await user(C, `select updated_by from spel_correcties where wedstrijd_id = 'w1'`))[0].updated_by, mE, 'wie het aanpaste');
assert.equal(await gewoon(), voorSpel, 'uitslag, doelpunten, kaarten en boetes blijven ongemoeid');
await spZet(B, 'w1', [{ soort: 'assist', speler: mC, linie: 'V', doel_nr: null }]); // assist bij een doelpunt van een gastplek
assert.equal((await user(C, `select count(*)::int n from spel_acties where wedstrijd_id = 'w1'`))[0].n, 1, 'vervangt de hele lijst');
await fails(user(C, `select clear_spel_correctie('w1')`), /alleen voor spelercoach/);
await user(B, `select clear_spel_correctie('w1')`);
assert.equal((await user(C, `select count(*)::int n from spel_acties`))[0].n, 0, 'terug naar gewone registratie');
await fails(user(B, `select clear_spel_correctie('w1')`), /niets aangepast/);
await spZet(B, 'w1', lijst);
await user(B, `select clear_match_result('w1')`);
assert.equal((await db.query(`select (select count(*) from spel_correcties) + (select count(*) from spel_acties) n`)).rows[0].n, 0, 'uitslag weg: lijst weg');
await user(B, `select set_match_result('w1', 0, 3, '[]')`);
await spZet(B, 'w2', [{ soort: 'kaart', speler: mA, kleur: 'rood' }]); // blijft staan tot het nieuwe seizoen
assert.deepEqual((await db.query(`select action from audit_log where action like 'spel_correctie%' order by id`)).rows.map((r) => r.action),
  ['spel_correctie', 'spel_correctie_weg', 'spel_correctie', 'spel_correctie', 'spel_correctie_weg', 'spel_correctie', 'spel_correctie'], 'logboek');
assert.equal((await user(X, `select * from spel_acties`)).length, 0, 'geen teamlid ziet niets');

// ── ODCorito: uitslag en ruststand voorspellen tot de aftrap; voor de aftrap alleen je eigen voorspelling zichtbaar (Rob 2026-12-15) ──
await db.query(`insert into matches (id, datum, tijd, tegenstander, thuis, afgelast) values ('o1', current_date + 3, '20:00', 'Team D', true, false),
  ('o2', current_date - 1, '14:30', 'Team E', false, false), ('o3', current_date + 3, '20:00', 'Team F', true, true), ('o4', current_date + 3, null, 'Team G', true, false)`);
const vs = (wie, w, v, t, rv, rt) => user(wie, `select set_odc_voorspelling($1, $2, $3, $4, $5)`, [w, v, t, rv, rt]);
await vs(C, 'o1', 2, 1, 1, 0);
await vs(D, 'o1', 3, 0, 1, 0); // de coach doet mee
await vs(E, 'o1', 1, 1, 0, 0); // de trainer ook
await vs(C, 'o1', 3, 1, 2, 1); // wijzigen
assert.deepEqual(await user(C, `select voor, tegen, rust_voor, rust_tegen from odc_voorspellingen`), [{ voor: 3, tegen: 1, rust_voor: 2, rust_tegen: 1 }], 'voor de aftrap: alleen je eigen');
assert.equal((await user(A, `select count(*)::int n from odc_voorspellingen`))[0].n, 0, 'ook een admin ziet voor de aftrap niets van anderen');
await fails(vs(C, 'o2', 1, 0, 0, 0), /tot de aftrap/);
await fails(vs(C, 'o3', 1, 0, 0, 0), /afgelast/);
await fails(vs(C, 'o4', 1, 0, 0, 0), /aftraptijd is nog niet bekend/);
await fails(vs(C, 'w1', 1, 0, 0, 0), /al een uitslag/);
await fails(vs(C, 'o77', 1, 0, 0, 0), /onbekende wedstrijd/);
await fails(vs(C, 'o1', 1, 0, 2, 0), /niet hoger zijn dan de einduitslag/);
await fails(vs(C, 'o1', 31, 0, 0, 0), /geldige einduitslag/);
await fails(vs(C, 'o1', 1, 0, -1, 0), /geldige ruststand/);
await fails(vs(X, 'o1', 1, 0, 0, 0), /geen teamlid/);
await fails(user(C, `insert into odc_voorspellingen (member_id, wedstrijd_id, voor, tegen, rust_voor, rust_tegen) values ($1, 'o1', 1, 0, 0, 0)`, [mC]), /permission denied/);
await fails(user(C, `update odc_voorspellingen set voor = 9`), /permission denied/);
// na de aftrap: iedereen ziet alles, niets meer te wijzigen
await db.query(`update matches set datum = current_date - 1 where id = 'o1'`);
assert.equal((await user(C, `select count(*)::int n from odc_voorspellingen where wedstrijd_id = 'o1'`))[0].n, 3, 'na de aftrap: iedereen ziet alles');
assert.equal((await user(X, `select count(*)::int n from odc_voorspellingen`))[0].n, 0, 'geen teamlid ziet niets');
await fails(vs(C, 'o1', 1, 0, 0, 0), /tot de aftrap/);
await fails(user(C, `select clear_odc_voorspelling('o1')`), /tot de aftrap/);
// aftrap verplaatst naar later: weer open (de voorspellingen bleven staan)
await db.query(`update matches set datum = current_date + 2 where id = 'o1'`);
assert.equal((await user(C, `select count(*)::int n from odc_voorspellingen`))[0].n, 1, 'weer voor de aftrap: alleen je eigen');
await user(C, `select clear_odc_voorspelling('o1')`);
await fails(user(C, `select clear_odc_voorspelling('o1')`), /niets voorspeld/);
// aftraptijd na het voorspellen leeggemaakt: verborgen, maar met een uitslag toch voor iedereen zichtbaar
await db.query(`update matches set tijd = null where id = 'o1'`);
assert.equal((await user(C, `select count(*)::int n from odc_voorspellingen where wedstrijd_id = 'o1'`))[0].n, 0, 'zonder aftraptijd: niet zichtbaar');
await db.query(`insert into match_results (wedstrijd_id, voor, tegen) values ('o1', 1, 0)`);
assert.equal((await user(C, `select count(*)::int n from odc_voorspellingen where wedstrijd_id = 'o1'`))[0].n, 2, 'met een uitslag: zichtbaar');
assert.equal((await user(X, `select count(*)::int n from odc_voorspellingen`))[0].n, 0, 'geen teamlid ziet niets');
// aftrap in Amsterdamse tijd: zomertijd, wintertijd en net na middernacht
await db.query(`insert into matches (id, datum, tijd, tegenstander, thuis) values ('o5', '2027-03-28', '14:30', 'Team H', true), ('o6', '2027-01-10', '00:15', 'Team H', true)`);
assert.equal((await user(C, `select odc_aftrap('o5') = timestamptz '2027-03-28 12:30Z' ok`))[0].ok, true, 'zomertijd (CEST)');
assert.equal((await user(C, `select odc_aftrap('o6') = timestamptz '2027-01-09 23:15Z' ok`))[0].ok, true, 'wintertijd (CET), net na middernacht');
assert.equal((await user(C, `select odc_aftrap('o4') is null and odc_aftrap('o77') is null ok`))[0].ok, true, 'zonder aftraptijd of wedstrijd: leeg');
assert.equal((await user(X, `select odc_aftrap('o5') is null and odc_helft_start(1) is null ok`))[0].ok, true, 'geen teamlid: geen aftraptijden');
await db.query(`delete from matches where id in ('o1', 'o2', 'o3', 'o4', 'o5', 'o6')`);
assert.equal((await db.query(`select count(*)::int n from odc_voorspellingen where wedstrijd_id like 'o%'`)).rows[0].n, 0, 'wedstrijd weg: voorspellingen weg');
await vs(C, 'w8', 2, 0, 1, 0); // blijft staan tot het nieuwe seizoen

// ── ODCorito: drie topscorers per seizoenshelft (Rob 2026-12-15) ──
// Eigen programma: de bestaande wedstrijden tijdelijk afgelast (afgelaste tellen niet mee), daarna terug.
const nietAfgelast = (await db.query(`select id from matches where not afgelast`)).rows.map((r) => r.id);
await db.query(`update matches set afgelast = true where id = any ($1)`, [nietAfgelast]);
const ts = async (wie, top) => (await user(wie, `select set_odc_topscorers($1) h`, [top]))[0].h;
const top3 = [mA, mB, mC];
const zicht = async (wie, h) => (await user(wie, `select count(*)::int n from odc_topscorers where helft = $1`, [h]))[0].n;
await fails(ts(C, top3), /geen wedstrijd meer/);
// t3 is de eerste wedstrijd tegen een tegenstander die al op het programma stond (hoofdletters tellen niet): daar begint helft 2
await db.query(`insert into matches (id, datum, tijd, tegenstander, thuis) values ('t1', current_date + 2, '14:30', 'Team P', true),
  ('t2', current_date + 9, '14:30', 'Team Q', false), ('t3', current_date + 16, '14:30', 'team p', false), ('t4', current_date + 23, null, 'Team Q', true)`);
assert.equal((await user(C, `select odc_helft_start(1) = odc_aftrap('t1') and odc_helft_start(2) = odc_aftrap('t3') ok`))[0].ok, true, 'start helft 1 en 2');
assert.equal(await ts(C, top3), 1);
assert.equal(await ts(C, [mC, mA, mB]), 1, 'voor de start: wijzigen mag');
assert.equal(await ts(D, top3), 1, 'de coach doet mee');
assert.equal(await zicht(C, 1), 1, 'voor de start: alleen je eigen');
assert.equal(await zicht(A, 1), 0, 'ook een admin ziet voor de start niets van anderen');
await fails(ts(C, [mA, mA, mB]), /drie verschillende/);
await fails(ts(C, [mA, mB]), /drie verschillende/);
await fails(ts(C, [mA, mB, null]), /drie verschillende/);
await fails(ts(C, [mA, mB, gast]), /alleen spelers en spelercoaches/);
await fails(ts(C, [mA, mB, mE]), /alleen spelers en spelercoaches/); // trainer
await fails(ts(C, [mA, mB, mD]), /alleen spelers en spelercoaches/); // coach
await fails(ts(X, top3), /geen teamlid/);
await fails(user(C, `insert into odc_topscorers (member_id, helft, top1, top2, top3) values ($1, 2, $2, $3, $4)`, [mC, mA, mB, mC]), /permission denied/);
await fails(user(C, `update odc_topscorers set top1 = $1`, [mA]), /permission denied/);
// helft 1 begonnen: keuzes zichtbaar en vast; wie nog niets koos, mag nog (telt vanaf de volgende aftrap)
await db.query(`update matches set datum = current_date - 1 where id = 't1'`);
assert.equal(await zicht(E, 1), 2, 'na de start: iedereen ziet alles');
assert.equal(await zicht(X, 1), 0, 'geen teamlid ziet niets');
await fails(ts(C, top3), /liggen vast tot de 2e seizoenshelft/);
assert.equal(await ts(E, top3), 1, 'te laat: nog één keer kiezen');
assert.equal((await user(E, `select gekozen_op > odc_aftrap('t1') ok from odc_topscorers where member_id = $1`, [mE]))[0].ok, true, 'gekozen na de eerste aftrap');
await fails(ts(E, [mC, mB, mA]), /liggen vast/);
// alle wedstrijden van helft 1 begonnen: de keuze geldt voor helft 2, voor de start daarvan alleen zichtbaar voor jezelf
await db.query(`update matches set datum = current_date - 1, tijd = '16:00' where id = 't2'`);
assert.equal(await ts(C, [mB, mC, mA]), 2);
assert.equal(await ts(C, [mA, mC, mB]), 2, 'helft 2 voor de start: wijzigen mag');
assert.equal(await zicht(D, 2), 0, 'helft 2: voor de start niet zichtbaar voor anderen');
assert.equal(await zicht(D, 1), 3, 'helft 1 blijft zichtbaar');
// een afgelaste wedstrijd telt niet: zonder t3 begint helft 2 bij t4 (zonder aftraptijd: middernacht)
await db.query(`update matches set afgelast = true where id = 't3'`);
assert.equal((await user(C, `select odc_helft_start(2) = ((current_date + 23) + time '00:00') at time zone 'Europe/Amsterdam' ok`))[0].ok, true, 'afgelast telt niet; zonder tijd middernacht');
await db.query(`update matches set afgelast = false where id = 't3'`);
await db.query(`update matches set datum = current_date - 1, tijd = '18:00' where id = 't3'`);
assert.equal(await zicht(D, 2), 1, 'helft 2 begonnen: zichtbaar');
await fails(ts(C, top3), /liggen vast tot het einde van het seizoen/);
await db.query(`update matches set datum = current_date - 1 where id = 't4'`);
await fails(ts(D, top3), /geen wedstrijd meer/);
await db.query(`delete from matches where id in ('t1', 't2', 't3', 't4')`);
await db.query(`update matches set afgelast = false where id = any ($1)`, [nietAfgelast]);
assert.equal((await db.query(`select count(*)::int n from odc_topscorers`)).rows[0].n, 4, 'topscorers hangen niet aan een wedstrijd; season_reset leegt ze');

// ── Rijschema: coach/trainer kiest rijders bij een uitwedstrijd, iedereen leest ──
await fails(user(C, `select set_match_drivers('w8', $1)`, [[mA]]), /alleen voor spelercoach/);
await fails(user(B, `select set_match_drivers('w1', $1)`, [[mA]]), /alleen voor uitwedstrijden/);
await fails(user(B, `select set_match_drivers('w77', $1)`, [[mA]]), /onbekende wedstrijd/);
await fails(user(B, `select set_match_drivers('w8', $1)`, [[gast]]), /alleen teamleden/);
await fails(user(B, `select set_match_drivers('w8', $1)`, [[X]]), /alleen teamleden/);
await fails(user(B, `insert into match_drivers values ('w8', $1)`, [mA]), /permission denied/);
await user(E, `select set_match_drivers('w8', $1)`, [[mA, mC, mA]]); // trainer mag; dubbel telt één keer
assert.deepEqual((await user(C, `select member_id from match_drivers where wedstrijd_id = 'w8' order by member_id`)).map((r) => r.member_id), [mA, mC].sort(), 'iedereen leest');
await user(B, `select set_match_drivers('w8', $1)`, [[mD]]);
assert.deepEqual((await user(C, `select member_id from match_drivers`)).map((r) => r.member_id), [mD], 'vervangt de vorige keuze');
assert.equal((await user(X, `select * from match_drivers`)).length, 0, 'geen teamlid ziet niets');
await fails(user(B, `select set_match_drivers('w8', $1)`, [[mA, mB, mC, mD, mE, gast]]), /hoogstens 6|alleen teamleden/);

// ── Wachtwoord ──
await db.query(`update members set must_change_password = true where id = $1`, [mC]);
await user(C, `select password_changed()`);
assert.equal((await db.query(`select must_change_password m from members where id = $1`, [mC])).rows[0].m, false);

// ── Nieuw seizoen: alleen admin, met bevestiging; alles van het seizoen weg, accounts en boetelijst blijven ──
const telSeizoen = async () => (await db.query(`select (select count(*) from fines) + (select count(*) from matches) + (select count(*) from league_matches)
  + (select count(*) from match_results) + (select count(*) from activities) + (select count(*) from polls) + (select count(*) from crates)
  + (select count(*) from stat_corrections) + (select count(*) from attendance) + (select count(*) from motm_rounds) + (select count(*) from motm_votes) + (select count(*) from match_drivers)
  + (select count(*) from spel_correcties) + (select count(*) from spel_acties) + (select count(*) from odc_voorspellingen) + (select count(*) from odc_topscorers) n`)).rows[0].n;
assert.ok(Number(await telSeizoen()) > 0, 'er staat seizoensdata in');
const ledenVoor = (await db.query(`select count(*)::int n from members`)).rows[0].n;
await fails(user(C, `select season_reset('nieuw seizoen')`), /alleen voor admins/);
await fails(user(A, `select season_reset('ja')`), /typ "nieuw seizoen"/);
await fails(user(X, `select season_reset('nieuw seizoen')`), /alleen voor admins/);
const rs = (await user(A, `select season_reset(' Nieuw Seizoen ') r`))[0].r;
assert.ok(rs.boetes > 0, 'telt wat er weg ging');
assert.equal(Number(await telSeizoen()), 0, 'alles van het seizoen is weg');
assert.equal((await db.query(`select count(*)::int n from members`)).rows[0].n, ledenVoor, 'leden blijven');
assert.equal((await db.query(`select count(*)::int n from fine_types`)).rows[0].n > 0, true, 'boetelijst blijft');
assert.equal((await db.query(`select count(*)::int n from audit_log where action = 'nieuw_seizoen'`)).rows[0].n, 1, 'in het logboek');

// ── Krat-spin: krat van 24 met minstens één Gerstenatje; alleen kantineleden; niet sneller dan de rol ──
{
  const [{ user_id: K }] = await service(`select user_id from members where role in ('speler', 'spelercoach', 'coach') and user_id is not null limit 1`);
  const [{ r }] = await user(K, `select krat_spin() r`);
  assert.equal(r.krat.length, 24, 'krat van 24 flesjes');
  assert.equal(r.aantal, r.krat.filter((n) => n === 'Gerstenatje').length, 'aantal Gerstenatjes klopt');
  assert.ok(r.aantal >= 1 && r.pak >= 0 && r.pak < 24 && r.krat[r.pak] === r.bijnaam, 'getrokken flesje komt uit het krat');
  await fails(user(K, `select krat_spin()`), /even wachten/);
  const [{ user_id: TR }] = await service(`select user_id from members where role = 'trainer' and user_id is not null limit 1`);
  await fails(user(TR, `select krat_spin()`), /alleen voor spelers/); // trainer
  await fails(user(X, `select krat_spin()`), /alleen voor spelers/); // geen teamlid
  await fails(user(K, `insert into krat_spins (member_id, bijnaam, aantal) values ($1, 'Pintje', 1)`, [mA]), /permission denied/);
  assert.equal((await user(K, `select count(*)::int n from krat_spins`))[0].n, 1, 'teamleden lezen de spins');
  assert.equal((await user(X, `select count(*)::int n from krat_spins`))[0].n, 0, 'buitenstaanders niet');
  // Adtje: alleen je eigen Gerstenatje, één keer, binnen 5 minuten; geweigerd = boete in de pot
  const [{ id: kid }] = await service(`select id from members where user_id = $1`, [K]);
  const spin = async (naam, geleden = '0 seconds') => (await service(`insert into krat_spins (member_id, bijnaam, aantal, created_at) values ($1, $2, 1, now() - $3::interval) returning id`, [kid, naam, geleden]))[0].id;
  const boetes = async () => (await service(`select count(*)::int n from fines where member_id = $1 and naam = 'Adtje geweigerd' and bedrag = 10`, [kid]))[0].n;
  assert.equal(r.id > 0, true, 'krat_spin geeft het id terug');
  await fails(user(K, `select krat_afloop($1, 'geweigerd')`, [await spin('Pintje')]), /niet jouw Gerstenatje/);
  const g1 = await spin('Gerstenatje');
  await fails(user(TR, `select krat_afloop($1, 'geweigerd')`, [g1]), /niet jouw Gerstenatje/);
  await fails(user(K, `select krat_afloop($1, 'weet niet')`, [g1]), /kies Bak getrokken/);
  await user(K, `select krat_afloop($1, 'getrokken')`, [g1]);
  await fails(user(K, `select krat_afloop($1, 'geweigerd')`, [g1]), /al afgerond/);
  assert.equal(await boetes(), 0, 'bak getrokken: geen boete');
  const g2 = await spin('Gerstenatje');
  await user(K, `select krat_afloop($1, 'geweigerd')`, [g2]);
  assert.equal(await boetes(), 1, 'adtje geweigerd: boete van 10 euro');
  await fails(user(K, `select krat_afloop($1, 'geweigerd')`, [await spin('Gerstenatje', '6 minutes')]), /tijd is om/);
  assert.equal(await boetes(), 1, 'na de tijd: geen boete');
  await fails(user(K, `update krat_spins set afloop = 'getrokken'`), /permission denied/);
}

// ── Account weg = lid weg (definitief verwijderen) ──
await db.query(`delete from auth.users where id = $1`, [C]);
assert.equal((await db.query(`select count(*)::int n from members where id = $1`, [mC])).rows[0].n, 0);

console.log('db.test: alles goed');
