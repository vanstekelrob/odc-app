// Spelregels van het toep-scorebord (app/toep.js).
import assert from 'node:assert/strict';
import * as T from '../app/toep.js';

const plus = (p, i, n) => { for (let k = 0; k < n; k++) T.addPoints(p, i); };
const setup = { ...T.emptyState().setup, namen: ['Anna', 'Bas', 'Cor'], limiet: 15 };
assert.equal(T.cleanName(['Anna'], '  anna '), null, 'dubbele naam');
assert.equal(T.cleanName(['Anna'], '  Dirk   de  Vries '), 'Dirk de Vries');
assert.equal(T.cleanName(Array(8).fill('x').map((x, i) => x + i), 'Nieuw'), null, 'hoogstens 8');

const p = T.newPotje(setup, 1);
plus(p, 0, 13);
assert.ok(!T.isArmoede(p, p.spelers[0]), '13 van 15: nog geen armoede');
T.addPoints(p, 0);
assert.ok(T.isArmoede(p, p.spelers[0]), '14 van 15 = armoede');
T.toep(p);
assert.equal(p.spelers[0].punten, 14, 'TOEP! telt geen punten op');
// Kleine punten: eigen teller, niet onder 0, na 999 weer 0, ongedaan maken zet hem terug
assert.equal(T.addKlein(p, 1, -1), false, 'kleine punten niet onder 0');
T.addKlein(p, 1, 1); T.addKlein(p, 1, 1);
assert.equal(p.spelers[1].klein, 2);
T.undo(p);
assert.equal(p.spelers[1].klein, 1, 'ongedaan: klein punt terug');
p.spelers[1].klein = 999; T.addKlein(p, 1, 1);
assert.equal(p.spelers[1].klein, 0, 'na 999 weer 0');
T.undo(p); assert.equal(p.spelers[1].klein, 999, 'ongedaan na 999: weer 999');
p.spelers[1].klein = 0; p.log.pop(); // de overgebleven klein-actie weg, zodat de rest van de test gelijk blijft
T.addPoints(p, 0);
assert.ok(T.isAf(p, p.spelers[0]) && !T.isArmoede(p, p.spelers[0]), '15 van 15 = eruit, geen armoede meer');
assert.equal(T.addPoints(p, 0), false, 'eruit = geen punten meer');
assert.equal(T.addKlein(p, 0, 1), false, 'eruit = geen kleine punten meer');
plus(p, 1, 15);
assert.ok(p.klaar, 'nog één over = klaar');
assert.equal(p.winnaar, 'Cor');
assert.equal(T.addPoints(p, 2), false, 'klaar = geen punten meer');
T.undo(p);
assert.ok(!p.klaar && p.winnaar === null, 'ongedaan maken heropent het potje');
assert.equal(p.spelers[1].punten, 14);
for (let k = 0; k < 14; k++) T.undo(p);
assert.equal(p.spelers[1].punten, 0);
T.undo(p);
assert.equal(p.spelers[0].punten, 14, 'ongedaan: laatste +1 van speler 0');
T.undo(p);
assert.equal(p.log.at(-1)?.t, 'punt', 'ongedaan: TOEP! weg');
assert.ok(T.minPoint(p, 0) && p.spelers[0].punten === 13);
assert.equal(T.minPoint(p, 1), false, 'niet onder 0');

// Speler toevoegen tijdens het potje: achteraan op 0, geen dubbele naam, ongedaan maken haalt hem weg
const j = T.newPotje(setup, 5);
assert.equal(T.addPlayer(j, ' bas '), null, 'dubbele naam');
assert.equal(T.addPlayer(j, 'Dirk'), 'Dirk');
assert.deepEqual(j.spelers.at(-1), { naam: 'Dirk', punten: 0, klein: 0 });
T.addPoints(j, 3); T.undo(j); T.undo(j);
assert.equal(j.spelers.length, 3, 'ongedaan: Dirk weer weg');

// Zonder limiet: geen armoede, niemand eruit, nooit klaar
const r = T.newPotje({ ...setup, limiet: 0 }, 3);
plus(r, 0, 30);
assert.ok(r.armoede === false && !T.isAf(r, r.spelers[0]) && !r.klaar);

// Regels wijzigen tijdens het potje
const w = T.newPotje(setup, 4);
plus(w, 0, 10); plus(w, 1, 10);
T.setRules(w, 10, true);
assert.ok(w.klaar && w.winnaar === 'Cor', 'lagere limiet: twee eruit, potje klaar');
T.setRules(w, 15, true);
assert.ok(!w.klaar, 'limiet terug omhoog: weer bezig');
T.setRules(w, 0, true);
assert.equal(w.armoede, false, 'geen limiet: geen armoede');

// Opslag (een oud bestand met klassement wordt zonder klassement ingelezen)
const mem = new Map(); const st = { getItem: (x) => mem.get(x) ?? null, setItem: (x, v) => mem.set(x, v) };
assert.deepEqual(T.load(st), T.emptyState());
mem.set('odc-toep-v1', '{kapot'); assert.deepEqual(T.load(st), T.emptyState(), 'kapotte opslag');
T.save(st, { ...T.emptyState(), potje: w }); assert.equal(T.load(st).potje.id, w.id);
mem.set('odc-toep-v1', JSON.stringify({ setup: setup, potje: null, historie: [{ id: 'x' }] }));
assert.deepEqual(T.load(st), { setup, potje: null }, 'oud klassement valt weg');
console.log('toep.test: alles goed');
