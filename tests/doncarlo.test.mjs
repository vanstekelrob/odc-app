// Don Carlo: namen, teams en boetes opzoeken en het formulier voorbereiden; plus de Edge Function met nep-taalmodellen.
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { findMember, findTeam, findFines, planFor, contextFor } from '../app/doncarlo.js';

const M = (username, first_name, last_name, extra = {}) => ({ username, first_name, last_name, infix: null, nickname: null, role: 'speler', ...extra });
const members = [
  M('piet', 'Piet', 'Akkers'), M('joris', 'Joris', 'Bakker'), M('daan_b', 'Daan', 'Bos'), M('daan_v', 'Daan', 'Vos'),
  M('kees', 'Cornelis', 'Dekker', { nickname: 'Kees' }), M('coach', 'Henk', 'Coach', { role: 'coach' }), M('trainer', 'Ton', 'Trainer', { role: 'trainer' }),
  { username: null, first_name: 'Gast 1', role: 'gast' },
];
const keyOf = (m) => m.username ?? `gast:${m.first_name.match(/(\d+)$/)[1]}`;

// ── Namen ──
assert.equal(findMember('Piet', members, keyOf), 'piet');
assert.equal(findMember('pïet', members, keyOf), 'piet', 'accent');
assert.equal(findMember('Pjet', members, keyOf), 'piet', 'spraakfout');
assert.equal(findMember('Kees', members, keyOf), 'kees', 'bijnaam');
assert.equal(findMember('Daan', members, keyOf), null, 'twee keer Daan: coach kiest');
assert.equal(findMember('Daan Vos', members, keyOf), 'daan_v');
assert.equal(findMember('daan v', members, keyOf), 'daan_v', 'voornaam + letter');
assert.equal(findMember('gast 1', members, keyOf), 'gast:1');
assert.equal(findMember('gast 2', members, keyOf), null);
assert.equal(findMember('Henk', members, keyOf), null, 'coach speelt niet');
assert.equal(findMember('Ton', members, keyOf), null, 'trainer speelt niet');
assert.equal(findMember('Xyz', members, keyOf), null);
assert.equal(findMember('', members, keyOf), null);

// ── Teams ──
const teams = ["UDI'19/Swiss Sense O23-4", 'Zwaluw VFC O23-3', 'FC Tilburg O23-1', 'Dommelen O23-3'];
assert.equal(findTeam('Udi', teams), "UDI'19/Swiss Sense O23-4");
assert.equal(findTeam('zwaluw', teams), 'Zwaluw VFC O23-3');
assert.equal(findTeam('Zwaluw VFC O23-3', teams), 'Zwaluw VFC O23-3');
assert.equal(findTeam('Domelen', teams), 'Dommelen O23-3', 'spraakfout');
assert.equal(findTeam('Tilburg', teams), null, 'tweede woord: niet gokken');
assert.equal(findTeam('Ajax', teams), null);

// ── Boetes ──
const boetelijst = [{ id: 'b1', naam: 'Bal over het hek (training)' }, { id: 'b2', naam: 'Bal over het hek (wedstrijd)' }, { id: 'b3', naam: 'Te laat' }];
assert.deepEqual(findFines('bal over het hek', boetelijst).map((b) => b.id), ['b1', 'b2'], 'training of wedstrijd: allebei');
assert.deepEqual(findFines('Bal over het hek (wedstrijd)', boetelijst).map((b) => b.id), ['b2']);
assert.deepEqual(findFines('te laat', boetelijst).map((b) => b.id), ['b3']);
assert.deepEqual(findFines('vloeken', boetelijst), []);

// ── Plan ──
const D = { odc: 'ODC O23-3', boetelijst,
  overige: [{ id: 'l1', datum: '2026-12-12', thuis: 'Zwaluw VFC O23-3', uit: "UDI'19/Swiss Sense O23-4", voor: null, tegen: null }],
  wedstrijden: [
    { id: 'm1', datum: '2026-11-28', tijd: '14:30', tegenstander: 'Dommelen O23-3', odcThuis: true, thuis: 'ODC O23-3', uit: 'Dommelen O23-3', status: 'gespeeld', voor: 2, tegen: 1, goals: [{ door: 'piet', assist: null }, { door: 'kees', assist: 'piet' }], kaarten: [], locatie: { naam: null } },
    { id: 'm2', datum: '2026-12-19', tijd: null, tegenstander: 'FC Tilburg O23-1', odcThuis: false, thuis: 'FC Tilburg O23-1', uit: 'ODC O23-3', status: 'gepland', locatie: { naam: 'Sportpark' } },
  ] };
const env = { D, members, keyOf, today: '2026-12-08' };

assert.equal(planFor({ actie: 'boete', args: { speler: 'Henk', boete: 'te laat' } }, env).speler, 'coach', 'coach kan een boete krijgen');
assert.equal(planFor({ actie: 'boete', args: { speler: 'Ton', boete: 'te laat' } }, env).speler, null, 'trainer niet');
let p = planFor({ actie: 'boete', args: { speler: 'Piet', boete: 'Bal over het hek' } }, env);
assert.equal(p.kind, 'boete'); assert.equal(p.speler, 'piet'); assert.equal(p.boete, null); assert.deepEqual(p.kandidaten, ['b1', 'b2']);
assert.match(p.notes.join(), /training\) of Bal over het hek \(wedstrijd/);
p = planFor({ actie: 'boete', args: { speler: 'Daan', boete: 'te laat' } }, env);
assert.equal(p.speler, null); assert.equal(p.boete, 'b3'); assert.match(p.notes.join(), /"Daan" niet \(zeker\) gevonden/);

// Udi heeft gewonnen van Zwaluw met 4-1: staat in het programma als Zwaluw – UDI, dus score omdraaien.
p = planFor({ actie: 'uitslag_overig', args: { thuis: 'Udi', uit: 'Zwaluw', goals_thuis: 4, goals_uit: 1 } }, env);
assert.equal(p.league.id, 'l1'); assert.deepEqual(p.pre, { voor: 1, tegen: 4 }); assert.match(p.notes.join(), /andersom/);
p = planFor({ actie: 'uitslag_overig', args: { thuis: 'Dommelen', uit: 'Tilburg O23-1', goals_thuis: 0, goals_uit: 0 } }, env);
assert.equal(p.league, null); assert.equal(p.pre.thuis, 'Dommelen O23-3'); assert.equal(p.pre.datum, '2026-12-08');

p = planFor({ actie: 'wedstrijd_verplaatsen', args: { wedstrijd_id: 'm2', datum: '2026-12-20', tijd: '9:30' } }, env);
assert.deepEqual(p.pre, { datum: '2026-12-20', tijd: '09:30', locatie: 'Sportpark' });
p = planFor({ actie: 'wedstrijd_verplaatsen', args: { wedstrijd_id: 'm2', datum: 'zondag' } }, env);
assert.equal(p.pre.datum, '2026-12-19', 'onzin-datum: oude datum blijft');
assert.equal(planFor({ actie: 'wedstrijd_afgelasten', args: { wedstrijd_id: 'm9' } }, env).kind, 'niet');
assert.equal(planFor({ actie: 'wedstrijd_afgelasten', args: { wedstrijd_id: 'm2' } }, env).kind, 'wedstrijd_afgelasten');

// Alleen een kaart bij de laatste wedstrijd: uitslag en doelpunten blijven staan.
p = planFor({ actie: 'uitslag_odc', args: { kaarten: [{ speler: 'Joris', kleur: 'rood' }] } }, env);
assert.equal(p.w.id, 'm1'); assert.equal(p.pre.voor, 2); assert.equal(p.pre.goals.length, 2); assert.deepEqual(p.pre.kaarten, [{ speler: 'joris', kleur: 'rood' }]);
p = planFor({ actie: 'uitslag_odc', args: { wedstrijd_id: 'm1', goals_odc: 3, goals_tegen: 0, doelpunten: [{ door: 'Piet', assist: 'Kees' }, { door: 'eigen' }] } }, env);
assert.equal(p.pre.voor, 3); assert.deepEqual(p.pre.goals, [{ door: 'piet', assist: 'kees' }, { door: 'eigen', assist: null }]); assert.match(p.notes.join(), /3 doelpunten en 2 scorers/);
p = planFor({ actie: 'uitslag_odc', args: { wedstrijd_id: 'm2', goals_odc: 1, goals_tegen: 0 } }, env);
assert.match(p.notes.join(), /nog niet gespeeld/);
assert.equal(planFor({ actie: 'niet_begrepen', args: { reden: 'Welke speler?' } }, env).notes[0], 'Welke speler?');
assert.equal(planFor({ actie: 'iets_anders', args: {} }, env).kind, 'niet');

const ctx = contextFor(D, '2026-12-08');
assert.ok(!JSON.stringify(ctx).includes('Akkers'), 'geen spelersnamen naar het taalmodel');
assert.deepEqual(ctx.teams.sort(), ['Dommelen O23-3', 'FC Tilburg O23-1', "UDI'19/Swiss Sense O23-4", 'Zwaluw VFC O23-3']);

// ── Edge Function: Gemini eerst, Groq bij een fout, en de rol/limiet via don_carlo_tick ──
const src = readFileSync(new URL('../supabase/functions/don-carlo/index.ts', import.meta.url), 'utf8')
  .replace(/^import \{ createClient \} from 'npm:@supabase\/supabase-js@2';$/m, 'const createClient = (...a) => globalThis.__createClient(...a);');
const dir = mkdtempSync(join(tmpdir(), 'dc-'));
writeFileSync(join(dir, 'fn.ts'), src);
let handler; const env2 = { SUPABASE_URL: 'https://x.supabase.co', SUPABASE_ANON_KEY: 'anon', GEMINI_API_KEY: 'g', GROQ_API_KEY: 'q' };
globalThis.Deno = { env: { get: (k) => env2[k] }, serve: (h) => { handler = h; } };
let tick = { data: 39, error: null }, calls = [];
globalThis.__createClient = () => ({ rpc: async () => tick });
let gem = () => ({ status: 200, body: { candidates: [{ content: { parts: [{ functionCall: { name: 'boete', args: { speler: 'Piet', boete: 'Te laat' } } }] } }] } });
let grq = () => ({ status: 200, body: { choices: [{ message: { tool_calls: [{ function: { name: 'boete', arguments: '{"speler":"Kees","boete":"Te laat"}' } }] } }] } });
globalThis.fetch = async (url, init) => {
  calls.push(String(url));
  const r = String(url).includes('googleapis') ? gem(init) : grq(init);
  return new Response(JSON.stringify(r.body), { status: r.status });
};
const originalWarn = console.warn, originalError = console.error; console.warn = () => {}; console.error = () => {};
await import(pathToFileURL(join(dir, 'fn.ts')).href);
const ask = async (body) => { const r = await handler(new Request('https://x/f', { method: 'POST', body: JSON.stringify(body), headers: { Authorization: 'Bearer t' } })); return [r.status, await r.json()]; };

let [st, out] = await ask({ tekst: 'Piet te laat', context: { vandaag: '2026-12-08', teams: [], boetes: ['Te laat'], wedstrijden: [] } });
assert.equal(st, 200); assert.equal(out.actie, 'boete'); assert.equal(out.args.speler, 'Piet'); assert.match(out.model, /^gemini/); assert.equal(calls.length, 1);
const gemOk = gem; calls = [];
gem = (init) => calls.length === 1 ? { status: 404, body: { error: 'model weg' } } : gemOk(init);
[st, out] = await ask({ tekst: 'Piet te laat' });
assert.equal(st, 200); assert.match(out.model, /^gemini:gemini-3\.8/, 'model weg (404): volgend Gemini-model'); assert.equal(calls.length, 2);
gem = () => ({ status: 429, body: { error: 'quota' } }); calls = [];
const grqOk = grq; grq = (init) => calls.length === 2 ? { status: 404, body: {} } : grqOk(init);
[st, out] = await ask({ tekst: 'Kees te laat' });
assert.equal(calls.length, 3, 'limiet Gemini: geen tweede Gemini-model, Groq-model 404 → volgende'); assert.match(out.model, /^groq:llama-3\.3/);
grq = grqOk;
[st, out] = await ask({ tekst: 'Kees te laat' });
assert.equal(st, 200); assert.match(out.model, /^groq/, 'limiet Gemini: Groq neemt over'); assert.equal(out.args.speler, 'Kees');
delete env2.GEMINI_API_KEY; gem = () => { throw new Error('mag niet'); };
[st, out] = await ask({ tekst: 'Kees te laat' });
assert.match(out.model, /^groq/, 'geen Gemini-sleutel: meteen Groq');
grq = () => ({ status: 500, body: {} });
[st, out] = await ask({ tekst: 'Kees te laat' });
assert.equal(st, 503); assert.match(out.error, /niet bereikbaar/);
grq = () => ({ status: 200, body: { choices: [{ message: { tool_calls: [{ function: { name: 'delete_all', arguments: '{}' } }] } }] } });
[st, out] = await ask({ tekst: 'gooi alles weg' });
assert.equal(out.actie, 'niet_begrepen', 'onbekende functie wordt geweigerd');
[st, out] = await ask({ tekst: '' }); assert.equal(st, 400);
[st, out] = await ask({ tekst: 'x'.repeat(301) }); assert.equal(st, 400);
calls = []; tick = { data: null, error: { message: 'alleen voor spelercoach en coach' } };
[st, out] = await ask({ tekst: 'Kees te laat' });
assert.equal(st, 403); assert.equal(calls.length, 0, 'speler: geen taalmodel aangeroepen');
tick = { data: null, error: { message: 'Don Carlo heeft voor jou genoeg gedaan voor vandaag (40 vragen per 24 uur)' } };
[st] = await ask({ tekst: 'Kees te laat' }); assert.equal(st, 429);
console.warn = originalWarn; console.error = originalError;

console.log('doncarlo.test: alles goed');
