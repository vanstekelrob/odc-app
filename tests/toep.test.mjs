// Spelregels van het toep-scorebord (app/toep.js).
import assert from 'node:assert/strict';
import * as T from '../app/toep.js';

const setup = { ...T.emptyState().setup, namen: ['Anna', 'Bas', 'Cor'], limiet: 15 };
assert.equal(T.cleanName(['Anna'], '  anna '), null, 'dubbele naam');
assert.equal(T.cleanName(['Anna'], '  Dirk   de  Vries '), 'Dirk de Vries');
assert.equal(T.cleanName(Array(8).fill('x').map((x, i) => x + i), 'Nieuw'), null, 'hoogstens 8');

const p = T.newPotje(setup, 1);
for (let k = 0; k < 13; k++) T.addPoints(p, 0);
assert.equal(T.inzet(p), 1, '13 van 15: nog geen armoede');
T.addPoints(p, 0);
assert.ok(T.isArmoede(p, p.spelers[0]), '14 van 15 = armoede');
assert.equal(T.inzet(p), 2, 'armoede: inzet 2');
T.toep(p);
assert.equal(p.spelers[0].punten, 14, 'TOEP! telt geen punten op');
assert.equal(T.toepsInRonde(p), 1);
T.nextRound(p);
assert.equal(p.ronde, 2);
assert.equal(T.toepsInRonde(p), 0, 'nieuwe ronde: nog niet getoept');
T.addPoints(p, 0, 2);
assert.ok(T.isAf(p, p.spelers[0]), '16 van 15 = eruit');
assert.equal(T.inzet(p), 1, 'wie eruit ligt telt niet meer voor de inzet');
assert.equal(T.addPoints(p, 0), false, 'eruit = geen punten meer');
for (let k = 0; k < 15; k++) T.addPoints(p, 1);
assert.ok(p.klaar, 'nog één over = klaar');
assert.equal(p.winnaar, 'Cor');
assert.equal(T.addPoints(p, 2), false, 'klaar = geen punten meer');
T.undo(p);
assert.ok(!p.klaar && p.winnaar === null, 'ongedaan maken heropent het potje');
assert.equal(p.spelers[1].punten, 14);
T.undo(p); T.undo(p);
assert.equal(p.spelers[1].punten, 12);
T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p); T.undo(p);
assert.equal(p.spelers[1].punten, 0);
T.undo(p);
assert.equal(p.spelers[0].punten, 14, 'ongedaan: +2 van speler 0');
T.undo(p);
assert.equal(p.ronde, 1, 'ongedaan: volgende ronde terug');
assert.ok(T.minPoint(p, 0) && p.spelers[0].punten === 13);
assert.equal(T.minPoint(p, 1), false, 'niet onder 0');

// Samenvatting en klassement
const q = T.newPotje(setup, 2);
for (let k = 0; k < 14; k++) T.addPoints(q, 0);
T.addPoints(q, 0);
for (let k = 0; k < 15; k++) T.addPoints(q, 1);
const s1 = T.summary(q);
assert.equal(s1.winnaar, 'Cor');
assert.deepEqual(s1.spelers.map((s) => [s.naam, s.punten, s.af, s.armoede]), [['Anna', 15, true, 1], ['Bas', 15, true, 1], ['Cor', 0, false, 0]]);
const r = T.newPotje({ ...setup, limiet: 0 }, 3);
T.addPoints(r, 0, 3); T.addPoints(r, 1, 1); T.addPoints(r, 2, 1);
assert.equal(T.summary(r).winnaar, null, 'gelijk = geen winnaar');
assert.equal(r.armoede, false, 'geen limiet = geen armoede');
T.addPoints(r, 2, 1);
assert.equal(T.summary(r).winnaar, 'Bas', 'gestopt: minste punten wint');
const k = T.klassement([s1, T.summary(r)]);
assert.deepEqual(k.map((x) => [x.naam, x.gewonnen, x.gespeeld, x.punten]), [['Cor', 1, 2, 2], ['Bas', 1, 2, 16], ['Anna', 0, 2, 18]],
  'meeste gewonnen eerst; gelijk: minste punten per potje');

// Regels wijzigen tijdens het potje
const w = T.newPotje(setup, 4);
T.addPoints(w, 0, 10); T.addPoints(w, 1, 10);
T.setRules(w, 10, true);
assert.ok(w.klaar && w.winnaar === 'Cor', 'lagere limiet: twee eruit, potje klaar');
T.setRules(w, 15, true);
assert.ok(!w.klaar, 'limiet terug omhoog: weer bezig');
T.setRules(w, 0, true);
assert.equal(w.armoede, false, 'geen limiet: geen armoede');

// Opslag
const mem = new Map(); const st = { getItem: (x) => mem.get(x) ?? null, setItem: (x, v) => mem.set(x, v) };
assert.deepEqual(T.load(st), T.emptyState());
mem.set('odc-toep-v1', '{kapot'); assert.deepEqual(T.load(st), T.emptyState(), 'kapotte opslag');
const full = { ...T.emptyState(), potje: q }; T.save(st, full); assert.equal(T.load(st).potje.id, q.id);
console.log('toep.test: alles goed');
