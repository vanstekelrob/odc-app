// Darts: rekenregels van het scorebord (app/darts.js).
import assert from 'node:assert/strict';
import * as D from '../app/darts.js';

const setup = { ...D.emptyState().setup, start: 101, legs: 2 };
const nieuw = (s = setup) => D.newPotje(s, ['Piet', 'Klaas'], 1);

// Uitgooiroutes: elke route telt op en eindigt (bij dubbel uit) op een dubbel of Bull.
const BOGEY = [159, 162, 163, 165, 166, 168, 169];
for (let n = 2; n <= 170; n++) {
  const r = D.uitgooi(n, 'dubbel');
  if (BOGEY.includes(n)) { assert.equal(r, null, `${n} hoort geen route te hebben`); continue; }
  assert.ok(r && r.length <= 3, `route voor ${n}`);
  assert.equal(r.reduce((a, l) => a + D.waarde(l), 0), n, `route ${r.join(' ')} telt niet op tot ${n}`);
  assert.ok(/^D\d+$|^Bull$/.test(r.at(-1)), `${n} eindigt niet op een dubbel: ${r.join(' ')}`);
}
assert.equal(D.uitgooi(1, 'dubbel'), null);
assert.equal(D.uitgooi(171, 'dubbel'), null);
for (let n = 1; n <= 180; n++) {
  const r = D.uitgooi(n, 'enkel');
  if ([163, 166, 169, 172, 173, 175, 176, 178, 179].includes(n)) { assert.equal(r, null, `${n} enkel`); continue; }
  assert.equal(r.reduce((a, l) => a + D.waarde(l), 0), n, `enkel ${n}`);
}
assert.deepEqual(D.uitgooi(121, 'dubbel'), ['T20', 'T11', 'D14']);
assert.deepEqual(D.uitgooi(57, 'enkel'), ['T19']);
assert.equal(D.minPijlen(40, 'dubbel'), 1);
assert.equal(D.minPijlen(100, 'dubbel'), 2);
assert.equal(D.minPijlen(121, 'dubbel'), 3);
assert.equal(D.minPijlen(60, 'enkel'), 1);

// Invoer: onmogelijke scores en buiten 0–180.
let p = nieuw();
assert.ok(D.check(p, 181).fout);
assert.ok(D.check(p, 179).fout);
assert.ok(D.check(p, 2.5).fout);

// Een leg: Piet begint (101), bust boven de rest en op 1 bij dubbel uit.
assert.equal(D.stand(p).aan, 0);
D.gooi(p, 60);                       // Piet 41
D.gooi(p, 45);                       // Klaas 56
assert.deepEqual(D.gooi(p, 40), { bust: true }); // Piet 41 − 40 = 1: bust
let st = D.stand(p);
assert.equal(st.spelers[0].rest, 41);
assert.equal(st.spelers[0].laatst, 'Bust');
assert.equal(st.spelers[0].pijlen, 6);
assert.equal(st.aan, 1);
D.gooi(p, 26);                       // Klaas 30
assert.ok(D.check(p, 41).uit);       // Piet kan uit
assert.equal(D.check(p, 41).min, 2);
D.gooi(p, 41, 1);                    // 1 pijl kan niet: minstens 2
st = D.stand(p);
assert.equal(st.spelers[0].legs, 1);
assert.equal(st.spelers[0].pijlen, 8);
assert.equal(st.spelers[0].finish, 41);
assert.equal(st.leg, 2);
assert.equal(st.aan, 1, 'leg 2 begint bij Klaas');
assert.equal(st.spelers[1].rest, 101);
assert.equal(D.gemiddelde(st.spelers[0]).toFixed(1), (101 / 8 * 3).toFixed(1));

// Ongedaan maken draait de gewonnen leg terug.
D.undo(p);
st = D.stand(p);
assert.equal(st.spelers[0].legs, 0);
assert.equal(st.spelers[0].rest, 41);
assert.equal(st.aan, 0);

// Potje uitspelen: first to 2.
D.gooi(p, 41, 2);                    // Piet 1-0
D.gooi(p, 101, 3);                   // Klaas gooit 101 uit: 1-1, leg 3 begint bij Piet
st = D.stand(p);
assert.deepEqual(st.spelers.map((s) => s.legs), [1, 1]);
assert.equal(st.aan, 0);
assert.equal(st.spelers[1].tons, 1);
assert.deepEqual(D.gooi(p, 100), { bust: true }); // 101 − 100 = 1: bust
D.gooi(p, 0);
D.bust(p);                           // Piet bust, Klaas aan
assert.equal(D.stand(p).aan, 1);
assert.equal(D.stand(p).spelers[0].rest, 101);
D.gooi(p, 101, 3);                   // Klaas wint 2-1
st = D.stand(p);
assert.equal(st.winnaar, 1);
assert.ok(D.check(p, 20).fout, 'potje klaar');

// 165 kan niet met een dubbel uit: fout, telt niet als beurt.
const b = nieuw({ ...setup, start: 165 });
assert.ok(D.check(b, 165).fout);
assert.equal(D.gooi(b, 165).fout !== undefined, true);
assert.equal(b.beurten.length, 0);

// Enkel uit: op 1 uitgooien mag.
const e = nieuw({ ...setup, uit: 'enkel', legs: 1 });
D.gooi(e, 100);
D.gooi(e, 0);
assert.ok(D.check(e, 1).uit);
D.gooi(e, 1, 1);
assert.equal(D.stand(e).winnaar, 0);
assert.ok(D.check(e, 20).fout, 'potje klaar');
assert.equal(D.bust(e), false);

// Drie spelers: om de beurt in volgorde, elke leg begint de volgende speler.
const drie = D.newPotje({ ...setup, legs: 2, begint: 1 }, ['Piet', 'Klaas', 'Jan'], 1);
assert.equal(D.stand(drie).aan, 1);
D.gooi(drie, 60); D.gooi(drie, 0);
assert.equal(D.stand(drie).aan, 0, 'na Jan weer Piet');
D.gooi(drie, 0); D.gooi(drie, 41, 2);   // Klaas gooit 101 uit
st = D.stand(drie);
assert.equal(st.spelers[1].legs, 1);
assert.equal(st.leg, 2);
assert.equal(st.aan, 2, 'leg 2 begint bij Jan');
assert.ok(st.spelers.every((x) => x.rest === 101));

// Opslag: kapot of oud = opnieuw beginnen.
const mem = (v) => ({ getItem: () => v });
assert.deepEqual(D.load(mem('{kapot')), D.emptyState());
assert.equal(D.load(mem(JSON.stringify({ setup: { spelers: ['a', 'b'], start: 301 } }))).setup.legs, 2);

console.log('darts.test: alles goed');
