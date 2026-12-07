// Toepen: scorebord aan de kaarttafel (specificatie Rob 2026-12-07). Alles staat op het toestel van de scorehouder
// (localStorage): snel, ook zonder bereik, en spelers van buiten de selectie kunnen meedoen.
// Regels: strafpunten tot de limiet; wie de limiet haalt ligt eruit. Op precies 1 punt onder de limiet staat een
// speler op armoede; dat tonen we alleen (wie meegaat bepaalt de tafel). TOEP! telt nooit punten op; de scorehouder
// tikt zelf elk punt aan. Geen stand of klassement over potjes heen (Rob 2026-12-07).

export const LIMIETEN = [10, 15, 20, 0]; // 0 = geen limiet
export const MAX_SPELERS = 8;
const KEY = 'odc-toep-v1';

export function emptyState() {
  return { setup: { namen: [], limiet: 15, armoede: true, trillen: true, streepjes: false }, potje: null };
}
export function load(storage) {
  try {
    const s = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (s && s.setup && Array.isArray(s.setup.namen)) return { setup: s.setup, potje: s.potje ?? null }; // oud klassement valt weg
  } catch { /* kapotte opslag: opnieuw beginnen */ }
  return emptyState();
}
export const save = (storage, s) => storage.setItem(KEY, JSON.stringify(s));

// Naam netjes maken; null als hij niet mag (leeg, te lang, al in de lijst, lijst vol).
export function cleanName(namen, naam) {
  const n = String(naam ?? '').trim().replace(/\s+/g, ' ');
  if (!n || n.length > 20 || namen.length >= MAX_SPELERS) return null;
  if (namen.some((x) => x.toLowerCase() === n.toLowerCase())) return null;
  return n;
}

export function newPotje(setup, now = Date.now()) {
  return {
    id: `t${now}`, start: now, limiet: setup.limiet, armoede: setup.armoede && setup.limiet > 0,
    spelers: setup.namen.map((naam) => ({ naam, punten: 0 })), ronde: 1, log: [], klaar: false, winnaar: null,
  };
}

export const isAf = (p, s) => p.limiet > 0 && s.punten >= p.limiet;
export const isArmoede = (p, s) => p.armoede && p.limiet > 0 && s.punten === p.limiet - 1;
export const actief = (p) => p.spelers.filter((s) => !isAf(p, s));
export const toepsInRonde = (p) => p.log.filter((l) => l.t === 'toep' && l.ronde === p.ronde).length;

// Na elke wijziging: is er nog maar één speler over, dan is het potje klaar en is die de winnaar.
function checkKlaar(p) {
  const over = actief(p);
  if (p.limiet > 0 && p.spelers.length >= 2 && over.length <= 1) { p.klaar = true; p.winnaar = over[0]?.naam ?? null; }
  else { p.klaar = false; p.winnaar = null; }
}

export function addPoints(p, i) {
  const s = p.spelers[i];
  if (!s || p.klaar || isAf(p, s)) return false;
  s.punten += 1;
  p.log.push({ t: 'punt', i, n: 1, ronde: p.ronde, at: Date.now() });
  checkKlaar(p);
  return true;
}
export function minPoint(p, i) {
  const s = p.spelers[i];
  if (!s || s.punten <= 0) return false;
  s.punten -= 1;
  p.log.push({ t: 'min', i, ronde: p.ronde, at: Date.now() });
  checkKlaar(p);
  return true;
}
export function toep(p) {
  if (p.klaar) return false;
  p.log.push({ t: 'toep', ronde: p.ronde, at: Date.now() });
  return true;
}
export function nextRound(p) {
  if (p.klaar) return false;
  p.log.push({ t: 'ronde', ronde: p.ronde, at: Date.now() });
  p.ronde += 1;
  return true;
}
// Limiet of armoede wijzigen tijdens een potje (instellingen gelden direct).
export function setRules(p, limiet, armoede) {
  p.limiet = limiet; p.armoede = armoede && limiet > 0;
  checkKlaar(p);
}
// Ongedaan maken: draait de laatste actie terug (ook na het einde van het potje).
export function undo(p) {
  const l = p.log.pop();
  if (!l) return null;
  if (l.t === 'punt') p.spelers[l.i].punten -= l.n;
  if (l.t === 'min') p.spelers[l.i].punten += 1;
  if (l.t === 'ronde') p.ronde = l.ronde;
  checkKlaar(p);
  return l;
}
