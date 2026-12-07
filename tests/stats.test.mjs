// Rekenregels van de pagina's, gecontroleerd op de voorbeelddata (die zelf weer klopt met voetbal.nl).
import assert from 'node:assert/strict';
import { DEMO as D } from '../app/demo.js';
import * as S from '../app/stats.js';

const r = S.record(D);
assert.deepEqual([r.g, r.w, r.gl, r.v, r.dv, r.dt, r.p], [13, 7, 2, 4, 49, 30, 23], 'seizoen = stand voetbal.nl');
const odc = D.competitie.stand.find((t) => t.team === D.odc);
assert.deepEqual([odc.g, odc.w, odc.gl, odc.v, odc.dv, odc.dt, odc.p], [r.g, r.w, r.gl, r.v, r.dv, r.dt, r.p], 'eigen telling = stand');
assert.equal(S.record(D, 'thuis').g + S.record(D, 'uit').g, 13);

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
assert.equal(pot.uitgedeeld, pot.betaald + pot.open);
assert.equal(pot.rows.reduce((n, x) => n + x.totaal, 0), pot.uitgedeeld);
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
