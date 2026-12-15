// Rekenregels van de pagina's, gecontroleerd op de voorbeelddata (die zelf weer klopt met voetbal.nl).
import assert from 'node:assert/strict';
import { DEMO as D } from './voorbeelddata.js';
import * as S from '../app/stats.js';
import * as SD from '../app/dev/stats.js'; // dev-versie: wedstrijdregistratie in helften en ODCorito (2026-12-15)

const r = S.record(D);
assert.deepEqual([r.g, r.w, r.gl, r.v, r.dv, r.dt, r.p], [13, 7, 2, 4, 49, 30, 23], 'seizoen = stand voetbal.nl');
const odc = S.standings(D).find((t) => t.team === D.odc);
assert.deepEqual([odc.g, odc.w, odc.gl, odc.v, odc.dv, odc.dt, odc.p], [r.g, r.w, r.gl, r.v, r.dv, r.dt, r.p], 'eigen telling = stand');
assert.equal(S.record(D, 'thuis').g + S.record(D, 'uit').g, 13);
// Stand met overige wedstrijden: 3 punten voor winst, gedeelde plaats bij alles gelijk, hoofdletters maken niet uit.
{
  const E = { odc: 'ODC', vandaag: '2026-12-07', wedstrijden: [
    { id: 'a', status: 'gespeeld', tegenstander: 'Team A', voor: 2, tegen: 0 },
    { id: 'b', status: 'gepland', tegenstander: 'Team C', afgelast: true }],
  overige: [{ thuis: 'Team A', uit: 'team b ', voor: 1, tegen: 1 }, { thuis: 'Team B', uit: 'Team D', voor: null, tegen: null }] };
  const st = S.standings(E);
  assert.deepEqual(st.map((t) => [t.pos, t.team, t.g, t.p]), [[1, 'ODC', 1, 3], [2, 'team b', 1, 1], [3, 'Team A', 2, 1], [4, 'Team D', 0, 0]]);
  assert.ok(!st.some((t) => t.team === 'Team C'), 'afgelaste tegenstander zonder andere wedstrijden staat er niet in');
  assert.equal(S.standDate({ ...E, wedstrijden: [], overige: [] }), null);
}

// Ranglijsten: gasten en eigen doelpunten tellen niet mee, maar de totalen sluiten.
const goals = S.goalCounts(D);
assert.ok(![...goals.keys()].some(S.isGast), 'geen gasten in topscorers');
const gastGoals = S.played(D).flatMap((w) => w.goals).filter((g) => S.isGast(g.door)).length;
assert.equal([...goals.values()].reduce((a, b) => a + b, 0) + S.ownGoals(D) + gastGoals, 49, 'alle doelpunten verantwoord');
assert.equal(S.motmCounts(D).get('test_4'), 4);
assert.deepEqual(S.ranking(new Map([['a', 3], ['b', 3], ['c', 1], ['d', 0]])).map((x) => x.rank), [1, 1, 3], 'gedeelde plaatsen, nul doet niet mee');

// Minuten: basisspeler zonder wissel = 90; doorwissel telt beide stukken.
const w1 = D.wedstrijden.find((w) => w.id === 'w1');
const terug = w1.wissels.at(-1).in;
const uitMin = w1.wissels.find((s) => s.uit === terug).min;
assert.equal(S.minutes(w1, terug), uitMin + (90 - w1.wissels.at(-1).min), 'doorwisselen: minuten opgeteld');
for (const w of S.played(D)) {
  const sum = w.selectie.reduce((n, k) => n + S.minutes(w, k), 0);
  assert.equal(sum, 11 * 90, `${w.id}: 11 man x 90 minuten`);
  assert.equal(new Set(Object.values(S.lineupAt(w, 90))).size, 11, `${w.id}: altijd 11 verschillende spelers`);
}

// Boetepot en kratjes.
const pot = S.finePot(D);
assert.equal(pot.rows.reduce((n, x) => n + x.totaal, 0), pot.totaal);
const pot2 = S.finePot({ boetelijst: [], boetes: [
  { id: 1, speler: 'a', naam: 'Geel', bedrag: 10 }, { id: 2, speler: 'b', naam: 'Kramp', bedrag: 1 },
  { id: 3, speler: 'c', naam: 'Te laat', bedrag: 2 }, { id: 4, speler: 'b', naam: 'Blunder', bedrag: 9 }] });
assert.deepEqual(pot2.rows.map((r) => [r.key, r.totaal, r.rank]), [['b', 10, 1], ['a', 10, 1], ['c', 2, 3]], 'gelijk bedrag = gedeelde plek, meeste boetes eerst');
assert.equal(pot2.totaal, 22);
const kr = S.cardRanking({ wedstrijden: [{ status: 'gespeeld', kaarten: [{ speler: 'a', kleur: 'geel' }, { speler: 'b', kleur: 'rood' }, { speler: 'gast:1', kleur: 'rood' }, { speler: 'c', kleur: 'geel' }, { speler: 'c', kleur: 'geel' }] }] });
assert.deepEqual(kr.map((r) => [r.key, r.geel, r.rood, r.rank]), [['c', 2, 0, 1], ['b', 0, 1, 2], ['a', 1, 0, 3]], 'kaarten: meeste eerst, dan rood; gast telt niet');
const lv = { wedstrijden: [
  { id: 'a', datum: '2026-09-01', status: 'gespeeld', tegenstander: 'Club X O23-1' },
  { id: 'b', datum: '2026-10-01', status: 'gespeeld', tegenstander: 'Club X O23-2' },
  { id: 'c', datum: '2026-10-08', status: 'gespeeld', tegenstander: 'Club Y O23-1' },
  { id: 'd', datum: '2026-12-12', status: 'gepland', tegenstander: 'Club X O23-1' },
  { id: 'e', datum: '2026-12-19', status: 'gepland', tegenstander: 'Club Z O23-1' }] };
assert.equal(S.lastVs(lv, lv.wedstrijden[3])?.id, 'a', 'laatste tegen hetzelfde team; ander teamnummer telt niet');
assert.equal(S.lastVs(lv, lv.wedstrijden[4]), null, 'nooit tegen gespeeld');
const keys = ['rob', ...Array.from({ length: 15 }, (_, i) => `test_${i + 1}`)];
const order = S.crateOrder(D, keys, (k) => k);
assert.ok(order[0].n <= order.at(-1).n, 'minst gehaald staat bovenaan');
assert.equal(order.find((x) => x.n > 0 && x.key === 'rob')?.laatst, '2026-09-12');

// Volgende wedstrijd en agenda.
assert.equal(S.nextMatch(D).id, 'w8');
assert.equal(S.lastMatch(D).id, 'w13');
const ag = S.agenda(D);
assert.ok(ag.every((a, i) => !i || ag[i - 1].datum <= a.datum), 'agenda op datum');
console.log('stats.test: alles goed');

// ── Opstelling: voorstel en wissels ──
{
  const F = ['K', 'LA', 'CVL', 'CVR', 'RA', 'ML', 'MC', 'MR', 'LB', 'SP', 'RB'];
  const v = S.proposeLineup(F, [
    { key: 'a', pos1: 'K', pos2: 'SP' }, { key: 'b', pos1: 'K', pos2: 'CV' }, { key: 'c', pos1: 'K', pos2: 'CV' },
    { key: 'd', pos1: 'CV', pos2: 'M' }, { key: 'e', pos1: 'M', pos2: 'K' }, { key: 'f', pos1: null, pos2: null },
  ]);
  assert.deepEqual(v, { K: 'a', CVL: 'd', ML: 'e', CVR: 'b' }, '1e keus voor, dan 2e keus, rest open');
  assert.ok(!Object.values(v).includes('c') && !Object.values(v).includes('f'), 'past nergens: bank');
  assert.deepEqual(S.periodAt([{ K: 'a' }, null, { K: 'b' }, null], 3), { K: 'b' }, 'lege periode = vorige');
  assert.deepEqual(S.periodAt([{ K: 'a' }, null, null, null], 1), { K: 'a' });
  const s = S.subsBetween({ K: 'a', SP: 'b', LB: 'c' }, { K: 'a', SP: 'x', LB: 'b', RB: 'y' }, F);
  assert.deepEqual(s.wissels, [{ plek: 'SP', in: 'x', uit: 'c' }], 'b schoof door naar LB: x komt in voor c');
  assert.deepEqual(s.erin, [{ plek: 'RB', key: 'y' }], 'y vult een lege plek');
  assert.deepEqual(s.eruit, []);
  assert.deepEqual(s.verschoven, [{ key: 'b', naar: 'LB', van: 'SP' }]);
  assert.deepEqual(S.subsBetween({ SP: 'b' }, { SP: 'x' }, F).wissels, [{ plek: 'SP', in: 'x', uit: 'b' }]);
}
console.log('stats.test opstelling: alles goed');
{
  const v = { K: 'a', SP: 'b' };
  assert.deepEqual(S.moveInLineup(v, { slot: 'K' }, { slot: 'SP' }), { K: 'b', SP: 'a' }, 'ruilen');
  assert.deepEqual(S.moveInLineup(v, { slot: 'K' }, { slot: 'LB' }), { SP: 'b', LB: 'a' }, 'naar lege plek');
  assert.deepEqual(S.moveInLineup(v, { key: 'c' }, { slot: 'SP' }), { K: 'a', SP: 'c' }, 'van de bank erin');
  assert.deepEqual(S.moveInLineup(v, { key: 'a' }, { slot: 'SP' }), { SP: 'a' }, 'nooit twee keer op het veld');
  assert.deepEqual(S.moveInLineup(v, { slot: 'K' }, { bench: true }), { SP: 'b' }, 'naar de bank');
  assert.deepEqual(S.moveInLineup(v, { key: 'c' }, { bench: true }), v, 'bank naar bank: niets');
  assert.deepEqual(v, { K: 'a', SP: 'b' }, 'origineel blijft');
}
console.log('stats.test zetten: alles goed');
{
  const D2 = structuredClone(D);
  const before = S.goalCounts(D2).get('test_5') ?? 0;
  D2.correcties = { test_5: { goals: 2, assists: -100 }, test_14: { goals: 1 } };
  assert.equal(S.goalCounts(D2).get('test_5'), before + 2, 'correctie telt op');
  assert.equal(S.assistCounts(D2).get('test_5'), 0, 'nooit onder 0');
  assert.equal(S.goalCounts(D2, 'thuis').get('test_14') ?? 0, S.goalCounts(D, 'thuis').get('test_14') ?? 0, 'filter: zonder correcties');
  assert.equal(S.playerStats(D2, 'test_5').goals, before + 2, 'spelerskaart telt correctie mee');
  const w0 = S.played(D2)[0]; w0.kaarten = [...(w0.kaarten ?? []), { speler: 'test_3', kleur: 'geel' }];
  const k0 = new Map(S.cardRanking(D2).map((r) => [r.key, r]));
  const someone = k0.get('test_3');
  D2.correcties = { ...D2.correcties, test_15: { geel: 2 }, [someone.key]: { geel: -100, rood: 1 }, 'gast:1': { rood: 3 }, test_9: { geel: 1, rood: -1 } };
  const k = new Map(S.cardRanking(D2).map((r) => [r.key, r]));
  assert.equal(k.get('test_15').geel, (k0.get('test_15')?.geel ?? 0) + 2, 'kaartcorrectie telt op');
  assert.equal(k.get(someone.key).geel, 0, 'kaarten nooit onder 0');
  assert.equal(k.get(someone.key).rood, someone.rood + 1);
  assert.ok(!k.has('gast:1'), 'gastplek telt niet mee');
  if (!k0.has('test_9')) assert.equal(k.get('test_9').geel, 1, 'rood −1 zonder kaarten blijft 0');
  const rows = S.cardRanking(D2);
  assert.ok(rows.every((r, i) => i === 0 || rows[i - 1].n > r.n || (rows[i - 1].n === r.n && rows[i - 1].rood >= r.rood)), 'volgorde');
}
console.log('stats.test correcties: alles goed');

// ── Dev-versie: wisselbeurten van 30 minuten, Wissel 3 vervalt (Rob 2026-12-15) ──
{
  assert.equal(SD.PERIODE_MIN.length, 3, 'drie wisselbeurten: Begin, Wissel 1, Wissel 2');
  SD.PERIODE_MIN.forEach(([a, b], i) => {
    assert.equal(b - a, SD.WISSEL_MIN, 'een wisselbeurt duurt 30 minuten');
    assert.equal(a, i ? SD.PERIODE_MIN[i - 1][1] : 0, 'blokken sluiten op elkaar aan');
  });
  assert.equal(SD.PERIODE_MIN.at(-1)[1], SD.MATCH_MIN, 'samen de hele wedstrijd');
  const rust = SD.MATCH_MIN / 2;
  for (const h of [1, 2]) assert.deepEqual(SD.PERIODES_IN_HELFT[h],
    SD.PERIODE_MIN.map(([a, b], i) => ((h === 1 ? a < rust : b > rust) ? i : null)).filter((i) => i !== null), `wisselbeurten in helft ${h}`);
}
console.log('stats.test wisselbeurten (dev): alles goed');

// ── Dev-versie: ruststand en linie per doelpunt (Rob 2026-12-15) ──
{
  const W = (x) => ({ status: 'gespeeld', voor: 2, tegen: 1, tegenH1: 0, goals: [{ door: 'a', helft: 1 }, { door: 'eigen', helft: 2 }], ...x });
  assert.deepEqual(SD.ruststand(W()), { voor: 1, tegen: 0 }, 'ODC = doelpunten in de 1e helft (ook een eigen doelpunt van de tegenstander)');
  assert.equal(SD.ruststand(W({ tegenH1: null })), null, 'tegendoelpunten 1e helft onbekend');
  assert.equal(SD.ruststand(W({ goals: [{ door: 'a', helft: 1 }, { door: 'b' }] })), null, 'een doelpunt zonder helft');
  assert.equal(SD.ruststand(W({ status: 'gepland' })), null, 'niet gespeeld');
  assert.deepEqual(SD.ruststand(W({ voor: 0, goals: [], tegenH1: 1 })), { voor: 0, tegen: 1 }, '0 doelpunten: ruststand bestaat');

  // a: Begin Verdediging, Wissel 1 Aanval, Wissel 2 (leeg = als Wissel 1) Aanval. b: Begin Middenveld, Wissel 1 op de bank, Wissel 2 Middenveld.
  const P = [{ K: 'k', CVL: 'a', MC: 'b' }, { K: 'k', SP: 'a' }, null, null];
  const L = (key, h) => SD.liniesVanSpeler(P, key, h);
  assert.deepEqual(L('a', 1), { opties: [{ periode: 0, linie: 'V' }, { periode: 1, linie: 'A' }], keuze: true, linie: null }, 'twee linies in één helft: kiezen');
  assert.deepEqual(L('a', 2), { opties: [{ periode: 1, linie: 'A' }, { periode: 2, linie: 'A' }], keuze: false, linie: 'A' }, '2e helft: twee keer Aanval, geen keuze');
  assert.deepEqual(L('k', 1), { opties: [{ periode: 0, linie: 'K' }, { periode: 1, linie: 'K' }], keuze: false, linie: 'K' }, 'één linie');
  assert.deepEqual(L('b', 1), { opties: [{ periode: 0, linie: 'M' }], keuze: false, linie: 'M' }, 'op de bank in één van de twee wisselbeurten');
  assert.deepEqual(L('x', 1), { opties: [], keuze: false, linie: null }, 'niet in het veld: linie onbekend');
  assert.deepEqual(SD.liniesVanSpeler(null, 'a', 1), { opties: [], keuze: false, linie: null }, 'geen opstelling');
  assert.deepEqual(SD.liniesVanSpeler([{ SP: 'gast:1' }, null, null, null], 'gast:1', 1).opties, [], 'gastplek krijgt geen linie');
  assert.equal(SD.liniesVanSpeler(P, null, 1).linie, null, 'eigen doelpunt (geen speler)');
  assert.equal(L('a', null).keuze, true, 'zonder helft: hele wedstrijd');
  assert.equal(SD.linieVan(P, 'a', 1, 0), 'V', 'gekozen wisselbeurt Begin');
  assert.equal(SD.linieVan(P, 'a', 1, 1), 'A', 'gekozen wisselbeurt Wissel 1');
  assert.equal(SD.linieVan(P, 'a', 1, null), null, 'keuze open: onbekend');
  assert.equal(SD.linieVan(P, 'a', 2, null), 'A', 'enige linie');
  assert.equal(SD.linieVan(P, 'b', 1, 1), null, 'op de bank in de gekozen wisselbeurt');
  assert.equal(SD.linieVan(null, 'a', 1, 0), null, 'geen opstelling');
  assert.deepEqual(Object.keys(SD.LINIE_VAN_PLEK).sort(), ['CVL', 'CVR', 'K', 'LA', 'LB', 'MC', 'ML', 'MR', 'RA', 'RB', 'SP'], 'alle plekken van de 4-3-3');
}
console.log('stats.test ruststand en linies (dev): alles goed');

// ── Dev-versie: Fantasy en ODCorito, afgeleide en opgeslagen lijst (Rob 2026-12-15) ──
{
  const P = [{ K: 'k', CVL: 'a', MC: 'b' }, { K: 'k', SP: 'a' }, null, null];
  const w = { status: 'gespeeld', goals: [
    { door: 'a', assist: 'b', helft: 1, periode: 1, assistPeriode: null }, // a koos Wissel 1 (Aanval); b alleen Begin in het veld: Middenveld
    { door: 'a', assist: null, helft: 1, periode: null }, // keuze open: linie ontbreekt
    { door: 'gast:1', assist: 'k', helft: 2 }, // gastplek scoort: telt niet, de assist wel
    { door: 'eigen', assist: null, helft: 2 }, // eigen doelpunt tegenstander: telt niet
    { door: 'x', assist: null }, // oude uitslag zonder helft, x stond niet in de opstelling
  ], kaarten: [{ speler: 'b', kleur: 'geel', helft: 2 }, { speler: 'gast:1', kleur: 'rood', helft: 1 }] };
  assert.deepEqual(SD.spelActies(w, P), [
    { soort: 'doelpunt', speler: 'a', linie: 'A', helft: 1, doel: null, kleur: null },
    { soort: 'assist', speler: 'b', linie: 'M', helft: 1, doel: 1, kleur: null },
    { soort: 'doelpunt', speler: 'a', linie: null, helft: 1, doel: null, kleur: null },
    { soort: 'assist', speler: 'k', linie: 'K', helft: 2, doel: null, kleur: null },
    { soort: 'doelpunt', speler: 'x', linie: null, helft: null, doel: null, kleur: null },
    { soort: 'kaart', speler: 'b', linie: null, helft: 2, doel: null, kleur: 'geel' },
  ], 'afgeleid uit uitslag en opstelling');
  assert.equal(SD.spelActies(w, null).filter((r) => r.linie).length, 0, 'zonder opstelling: alle linies ontbreken');
  const eigen = [{ soort: 'doelpunt', speler: 'x', linie: 'V', helft: 2, doel: null, kleur: null }];
  assert.deepEqual(SD.spelActies({ ...w, spel: { acties: eigen } }, P), eigen, 'opgeslagen lijst gaat voor');
}
console.log('stats.test spelActies (dev): alles goed');

// ── Dev-versie: ODCorito-punten en klassement (Rob 2026-12-15) ──
{
  const E = SD.ODC_EIND, R = SD.ODC_RUST, u = (voor, tegen) => ({ voor, tegen });
  assert.equal(SD.uitkomstPunten(u(2, 1), u(2, 1), E), 20, 'exact 2-1');
  assert.equal(SD.uitkomstPunten(u(3, 0), u(2, 1), E), 10, '3-0 bij 2-1: juiste winnaar');
  assert.equal(SD.uitkomstPunten(u(1, 1), u(0, 0), E), 12, '1-1 bij 0-0: juist gelijkspel');
  assert.equal(SD.uitkomstPunten(u(0, 2), u(1, 3), E), 10, 'verlies goed voorspeld');
  assert.equal(SD.uitkomstPunten(u(1, 1), u(2, 1), E), 0, 'gelijk voorspeld, winst');
  assert.equal(SD.uitkomstPunten(u(2, 1), u(1, 2), E), 0, 'fout');
  assert.equal(SD.uitkomstPunten(u(1, 0), null, R), 0, 'ruststand onbekend');
  assert.equal(SD.uitkomstPunten(u(1, 0), u(1, 0), R), 10, 'ruststand exact');
  assert.equal(SD.uitkomstPunten(u(0, 0), u(1, 1), R), 6, 'ruststand gelijk');
  assert.equal(SD.uitkomstPunten(u(2, 0), u(1, 0), R), 5, 'ruststand winnaar');

  // a: Begin Aanval, Wissel 1 Verdediging (staf koos per doelpunt de wisselbeurt); b: Keeper; c stond niet in de opstelling
  const P = [{ K: 'b', SP: 'a' }, { K: 'b', CVL: 'a' }, null, null];
  const W = (x) => ({ id: 'w', status: 'gespeeld', voor: 5, tegen: 1, tegenH1: 0, rust: { voor: 2, tegen: 0 }, kaarten: [], goals: [
    { door: 'a', helft: 1, periode: 0 }, { door: 'a', helft: 1, periode: 1 }, { door: 'a', helft: 2 }, { door: 'c', helft: 2 }, { door: 'eigen', helft: 2 }], ...x });
  assert.equal(SD.topPunten(W(), P, ['a', 'x', 'y']), 4 + 12 + 12, 'één speler, doelpunten in twee linies (4 + 12), geen maximum');
  assert.equal(SD.topPunten(W(), P, ['c', 'x', 'y']), 0, 'linie onbekend: 0');
  assert.equal(SD.topPunten(W({ goals: [{ door: 'b', helft: 1 }] }), P, ['b', 'x', 'y']), 16, 'keeper');
  assert.equal(SD.topPunten(W(), null, ['a', 'x', 'y']), 0, 'geen opstelling: linie onbekend');
  assert.equal(SD.topPunten(W({ spel: { acties: [{ soort: 'doelpunt', speler: 'c', linie: 'M' }] } }), P, ['c', 'a', 'y']), 7, 'correctie van de staf gaat voor');
  const vs = { voor: 5, tegen: 1, rustVoor: 2, rustTegen: 0 }, top = ['a', 'b', 'c'];
  assert.deepEqual(SD.odcoritoPunten(W(), vs, P, top), { eind: 20, rust: 10, top: 28, totaal: 58 });
  assert.deepEqual(SD.odcoritoPunten(W({ rust: null }), vs, P, top), { eind: 20, rust: 0, top: 28, totaal: 48 }, 'geen ruststand: dat onderdeel 0');
  assert.deepEqual(SD.odcoritoPunten(W(), null, P, top), { eind: 0, rust: 0, top: 28, totaal: 28 }, 'alleen topscorers gekozen');
  assert.deepEqual(SD.odcoritoPunten(W(), vs, P, null), { eind: 20, rust: 10, top: 0, totaal: 30 }, 'geen topscorers gekozen');
  assert.equal(SD.odcoritoPunten(W({ afgelast: true }), vs, P, top), null, 'afgelast telt niet');
  assert.equal(SD.odcoritoPunten(W({ status: 'gepland' }), vs, P, top), null, 'nog niet gespeeld');
  assert.equal(SD.odcoritoPunten(W(), null, P, null), null, 'niet meegedaan');

  // Seizoenshelften: helft 2 begint bij de eerste wedstrijd tegen een tegenstander die al op het programma stond (hoofdletters
  // tellen niet, afgelast telt niet); een ingehaalde wedstrijd na dat moment hoort bij helft 2.
  const M = (id, datum, tijd, tegenstander, x) => ({ id, datum, tijd, tegenstander, status: 'gepland', goals: [], ...x });
  const prog = [M('r1', '2027-09-04', '14:30', 'Team P'), M('r2', '2027-09-11', '14:30', 'Team Q', { afgelast: true }), M('r3', '2027-09-18', null, 'Team R'),
    M('r4', '2027-09-25', '14:30', 'team p'), M('r5', '2027-10-02', '14:30', 'Team Q'), M('r6', '2027-10-09', '14:30', 'Team R')];
  const Dp = { wedstrijden: prog };
  assert.equal(SD.odcHelftStart(Dp, 1), SD.odcStart(prog[0]), 'helft 1: eerste wedstrijd');
  assert.equal(SD.odcHelftStart(Dp, 2), SD.odcStart(prog[3]), 'helft 2: eerste terugwedstrijd (r2 is afgelast, dus r5 telt niet als terugwedstrijd)');
  assert.deepEqual(prog.map((w) => SD.odcHelftVan(Dp, w)), [1, 1, 1, 2, 2, 2]);
  assert.equal(SD.odcHelftStart({ wedstrijden: prog.slice(0, 3) }, 2), null, 'nog geen terugwedstrijd op het programma');
  assert.equal(SD.odcHelftStart({ wedstrijden: [M('a', '2027-09-04', '14:30', 'Team P'), M('b', '2027-09-04', '14:30', 'team p')] }, 2), null, 'zelfde begin is geen terugwedstrijd (zoals de database)');
  assert.equal(SD.topPunten(W({ spel: { acties: [{ soort: 'doelpunt', speler: null, linie: 'V' }] } }), P, [null, 'x', 'y']), 0, 'lege plek (verwijderd lid) scoort niet');
  assert.equal(SD.odcStart(prog[2]), new Date('2027-09-18T00:00').getTime(), 'zonder aftraptijd: middernacht');
  assert.equal(SD.odcHelftNu(Dp, new Date('2027-09-01T12:00').getTime()), 1);
  assert.equal(SD.odcHelftNu(Dp, new Date('2027-09-18T12:00').getTime()), 2, 'na de laatste wedstrijd van helft 1: kiezen voor helft 2');
  assert.equal(SD.odcHelftNu(Dp, new Date('2027-10-10T12:00').getTime()), null, 'seizoen voorbij');
  const Dt = { wedstrijden: prog, odcTop: { jan: { 1: { top: ['a'], wanneer: '2027-09-01T10:00:00Z' }, 2: { top: ['b'], wanneer: '2027-09-20T10:00:00Z' } },
    laat: { 1: { top: ['c'], wanneer: '2027-09-10T10:00:00Z' } } } };
  assert.deepEqual(SD.odcTopVoor(Dt, 'jan', prog[0]), ['a']);
  assert.deepEqual(SD.odcTopVoor(Dt, 'jan', prog[4]), ['b'], 'helft 2: de nieuwe keuze');
  assert.equal(SD.odcTopVoor(Dt, 'laat', prog[0]), null, 'te laat gekozen: telt niet voor een eerdere wedstrijd');
  assert.deepEqual(SD.odcTopVoor(Dt, 'laat', prog[2]), ['c'], 'telt vanaf de eerstvolgende aftrap');
  assert.equal(SD.odcTopVoor(Dt, 'laat', prog[3]), null, 'geen keuze voor helft 2');
  assert.equal(SD.odcTopVoor(Dt, 'piet', prog[0]), null);

  // Klassement: wedstrijd 1 (helft 1) gespeeld; jan voorspelde exact en koos a (2 doelpunten: 4 + 12); piet en kees alleen een uitslag
  const g1 = W({ id: 'w1', datum: '2027-09-04', tijd: '14:30', tegenstander: 'Team P', voorspellingen: { jan: vs, piet: { ...vs, voor: 3, tegen: 0 }, kees: { ...vs, voor: 3, tegen: 0 } } });
  const D = { wedstrijden: [
    g1,
    W({ id: 'w2', datum: '2027-09-11', tijd: '14:30', tegenstander: 'Team Q', afgelast: true, voorspellingen: { jan: vs, anna: vs } }),
    M('w3', '2027-09-18', '14:30', 'Team R', { voorspellingen: { bob: vs } }),
  ], odcTop: { jan: { 1: { top: ['a', 'x', 'y'], wanneer: '2027-09-01T10:00:00Z' } }, lot: { 1: { top: ['a', 'x', 'y'], wanneer: '2027-09-05T10:00:00Z' } } } };
  const st = SD.odcoritoStand(D, { w1: { periodes: P } });
  assert.deepEqual(st.map((r) => [r.key, r.n, r.rank, r.perfect]), [['jan', 58, 1, 1], ['piet', 20, 2, 0], ['kees', 20, 2, 0], ['lot', 0, 4, 0], ['bob', 0, 4, 0]],
    'gelijke punten zelfde plek; lot koos a pas na wedstrijd 1 (telt niet); afgelast telt niet (anna niet in het klassement); bob voorspelde alleen een komende wedstrijd');
}
console.log('stats.test ODCorito (dev): alles goed');
