// Toepen: scorebord aan de kaarttafel (specificatie Rob 2026-12-07). Alles staat op het toestel van de scorehouder
// (localStorage): snel, ook zonder bereik, en spelers van buiten de selectie kunnen meedoen.
// Regels: strafpunten tot de limiet; wie de limiet haalt ligt eruit. Op precies 1 punt onder de limiet staat een
// speler op armoede: de inzet is dan 2. TOEP! telt nooit punten op; de scorehouder tikt zelf elk punt aan.

export const LIMIETEN = [10, 15, 20, 0]; // 0 = geen limiet
export const MAX_SPELERS = 8;
const KEY = 'odc-toep-v1';

export function emptyState() {
  return { setup: { namen: [], limiet: 15, armoede: true, trillen: true, streepjes: false }, potje: null, historie: [] };
}
export function load(storage) {
  try {
    const s = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (s && s.setup && Array.isArray(s.historie)) return s;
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
// Inzet van de ronde: 2 zodra iemand die nog meedoet op armoede staat, anders 1.
export const inzet = (p) => (p.spelers.some((s) => !isAf(p, s) && isArmoede(p, s)) ? 2 : 1);
export const toepsInRonde = (p) => p.log.filter((l) => l.t === 'toep' && l.ronde === p.ronde).length;

// Na elke wijziging: is er nog maar één speler over, dan is het potje klaar en is die de winnaar.
function checkKlaar(p) {
  const over = actief(p);
  if (p.limiet > 0 && p.spelers.length >= 2 && over.length <= 1) { p.klaar = true; p.winnaar = over[0]?.naam ?? null; }
  else { p.klaar = false; p.winnaar = null; }
}

export function addPoints(p, i, n = 1) {
  const s = p.spelers[i];
  if (!s || p.klaar || isAf(p, s)) return false;
  s.punten += n;
  p.log.push({ t: 'punt', i, n, ronde: p.ronde, at: Date.now() });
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

// Hoe vaak stond iemand op armoede: elke keer dat hij precies op limiet − 1 terechtkwam.
export function armoedeCount(p) {
  const pts = p.spelers.map(() => 0), out = p.spelers.map(() => 0);
  if (!p.armoede || !(p.limiet > 0)) return out;
  for (const l of p.log) {
    if (l.t === 'punt') pts[l.i] += l.n; else if (l.t === 'min') pts[l.i] -= 1; else continue;
    if (pts[l.i] === p.limiet - 1) out[l.i]++;
  }
  return out;
}

// Samenvatting voor het klassement. Zonder limiet (of handmatig gestopt) wint wie de minste punten heeft;
// bij gelijk aantal is er geen winnaar.
export function summary(p) {
  const arm = armoedeCount(p);
  let winnaar = p.winnaar;
  if (!p.klaar) {
    const over = actief(p), min = Math.min(...over.map((s) => s.punten));
    const low = over.filter((s) => s.punten === min);
    winnaar = low.length === 1 ? low[0].naam : null;
  }
  return {
    id: p.id, datum: new Date(p.start).toISOString().slice(0, 10), limiet: p.limiet, rondes: p.ronde,
    toeps: p.log.filter((l) => l.t === 'toep').length, winnaar,
    spelers: p.spelers.map((s, i) => ({ naam: s.naam, punten: s.punten, af: isAf(p, s), armoede: arm[i] })),
  };
}
export const hasPoints = (p) => p.spelers.some((s) => s.punten > 0);

// Klassement over alle bewaarde potjes: meeste overwinningen, dan minst strafpunten per potje.
export function klassement(historie) {
  const per = new Map();
  for (const h of historie) for (const s of h.spelers) {
    const r = per.get(s.naam) ?? { naam: s.naam, gewonnen: 0, gespeeld: 0, punten: 0, armoede: 0 };
    r.gespeeld++; r.punten += s.punten; r.armoede += s.armoede; if (h.winnaar === s.naam) r.gewonnen++;
    per.set(s.naam, r);
  }
  return [...per.values()].map((r) => ({ ...r, gem: r.punten / r.gespeeld }))
    .sort((a, b) => b.gewonnen - a.gewonnen || a.gem - b.gem || a.naam.localeCompare(b.naam, 'nl'));
}

// Tussenstand van het potje: minste strafpunten bovenaan, wie eruit ligt onderaan.
export const tussenstand = (p) => p.spelers.map((s, i) => ({ ...s, i, af: isAf(p, s), armoede: isArmoede(p, s) }))
  .sort((a, b) => a.af - b.af || a.punten - b.punten);
