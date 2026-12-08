// Darts: scorebord voor 2 tot 8 spelers (DartCounter v1, specificatie Rob 2026-12-08). Staat alleen op dit toestel
// (localStorage), net als toepen: geen standen, records of boetes. Elke beurt is één getal (0–180); de stand
// rekenen we telkens opnieuw uit alle beurten, zodat ongedaan maken altijd klopt (ook na een gewonnen leg of potje).
const KEY = 'odc-darts-v1';
export const STARTS = [501, 301, 701];
export const LEGS_MAX = 9;
export const MAX_SPELERS = 8;
// Met 3 pijlen niet te gooien (zelfs zonder dubbel op het eind).
const ONMOGELIJK = new Set([163, 166, 169, 172, 173, 175, 176, 178, 179]);

export function emptyState() {
  return { setup: { start: 501, uit: 'dubbel', legs: 2, spelers: ['', ''], gasten: ['', ''], begint: 0, geluid: true, pijlen: true }, potje: null };
}
export function load(storage) {
  try {
    const s = JSON.parse(storage.getItem(KEY) ?? 'null');
    if (s?.setup && Array.isArray(s.setup.spelers)) return { setup: { ...emptyState().setup, ...s.setup }, potje: s.potje ?? null };
  } catch { /* kapotte opslag: opnieuw beginnen */ }
  return emptyState();
}
export const save = (storage, s) => storage.setItem(KEY, JSON.stringify(s));

export function newPotje(setup, namen, now = Date.now()) {
  return { id: `d${now}`, start: setup.start, uit: setup.uit, legs: setup.legs, namen, begint: setup.begint, beurten: [] };
}

// De stand na alle beurten. Om de beurt in de volgorde van de spelers; elke leg begint de volgende speler.
export function stand(p) {
  const sp = p.namen.map((naam) => ({ naam, rest: p.start, legs: 0, punten: 0, pijlen: 0, hoog: 0, finish: 0, tons: 0, laatst: null }));
  let leg = 0, aan = p.begint, winnaar = null;
  for (const b of p.beurten) {
    const s = sp[aan];
    s.pijlen += b.pijlen;
    if (b.bust) s.laatst = 'Bust';
    else {
      s.punten += b.score; s.rest -= b.score; s.laatst = String(b.score);
      s.hoog = Math.max(s.hoog, b.score); if (b.score >= 100) s.tons++;
      if (s.rest === 0) {
        s.legs++; s.finish = Math.max(s.finish, b.score); s.laatst = `Uit ${b.score}`;
        if (s.legs >= p.legs) { winnaar = aan; break; }
        leg++; aan = (p.begint + leg) % sp.length; for (const x of sp) x.rest = p.start;
        continue;
      }
    }
    aan = (aan + 1) % sp.length;
  }
  return { spelers: sp, leg: leg + 1, aan, winnaar };
}
// 3-darts gemiddelde: punten per pijl × 3.
export const gemiddelde = (s) => (s.pijlen ? (s.punten / s.pijlen) * 3 : 0);

// Wat gebeurt er met deze worp? { fout } bij een onmogelijke invoer, anders { bust } of { uit, min } (min = minste pijlen).
export function check(p, score) {
  if (!Number.isInteger(score) || score < 0 || score > 180) return { fout: 'Vul een score van 0 tot en met 180 in.' };
  if (ONMOGELIJK.has(score)) return { fout: `${score} kan niet met 3 pijlen.` };
  const st = stand(p);
  if (st.winnaar != null) return { fout: 'Het potje is al klaar.' };
  const na = st.spelers[st.aan].rest - score;
  if (na < 0 || (p.uit === 'dubbel' && na === 1)) return { bust: true };
  if (na === 0) {
    const min = minPijlen(score, p.uit);
    return min ? { uit: true, min } : { fout: `${score} kan niet uitgegooid worden${p.uit === 'dubbel' ? ' met een dubbel' : ''}.` };
  }
  return {};
}
// Beurt erbij. Een bust telt als 3 pijlen zonder punten; bij uitgooien geeft de scorehouder het aantal pijlen.
export function gooi(p, score, pijlen = 3) {
  const r = check(p, score);
  if (r.fout) return r;
  p.beurten.push(r.bust ? { score, pijlen: 3, bust: true } : { score, pijlen: r.uit ? Math.max(r.min, Math.min(3, pijlen)) : 3 });
  return r;
}
export function bust(p) {
  if (stand(p).winnaar != null) return false;
  p.beurten.push({ score: 0, pijlen: 3, bust: true });
  return true;
}
export const undo = (p) => p.beurten.pop() ?? null;

// ───────── Uitgooien ─────────
// Vakken: 1–20 enkel, dubbel en triple, 25 en Bull (50, telt als dubbel).
const SEG = [
  ...Array.from({ length: 20 }, (_, i) => [`T${20 - i}`, 3 * (20 - i)]), ['Bull', 50], ['25', 25],
  ...Array.from({ length: 20 }, (_, i) => [String(20 - i), 20 - i]),
  ...Array.from({ length: 20 }, (_, i) => [`D${20 - i}`, 2 * (20 - i)]),
];
const DUBBELS = [...[20, 16, 18, 12, 10, 8, 19, 17, 15, 14, 13, 11, 9, 7, 6, 5, 4, 3, 2, 1].map((n) => [`D${n}`, 2 * n]), ['Bull', 50]];
// Route in precies k pijlen, het hoogste vak eerst; bij dubbel uit eindigt hij op een dubbel of Bull.
function route(n, k, uit) {
  if (k === 1) return (uit === 'dubbel' ? DUBBELS : SEG).find(([, v]) => v === n)?.slice(0, 1) ?? null;
  for (const [l, v] of SEG) if (v < n) { const r = route(n - v, k - 1, uit); if (r) return [l, ...r]; }
  return null;
}
// Minste pijlen om n uit te gooien (1–3), of 0 als het niet kan.
export function minPijlen(n, uit) {
  for (let k = 1; k <= 3; k++) if (route(n, k, uit)) return k;
  return 0;
}
// Gangbare routes bij dubbel uit (voorwerk Rob 2026-12-08); de rest rekent route() uit.
const ROUTES = {
  170: 'T20 T20 Bull', 167: 'T20 T19 Bull', 164: 'T20 T18 Bull', 161: 'T20 T17 Bull', 160: 'T20 T20 D20', 158: 'T20 T20 D19',
  157: 'T20 T19 D20', 156: 'T20 T20 D18', 155: 'T20 T19 D19', 154: 'T20 T18 D20', 153: 'T20 T19 D18', 152: 'T20 T20 D16',
  151: 'T20 T17 D20', 150: 'T20 T18 D18', 149: 'T20 T19 D16', 148: 'T20 T16 D20', 147: 'T20 T17 D18', 146: 'T20 T18 D16',
  145: 'T20 T15 D20', 144: 'T20 T20 D12', 143: 'T20 T17 D16', 142: 'T20 T14 D20', 141: 'T20 T19 D12', 140: 'T20 T20 D10',
  139: 'T19 T14 D20', 138: 'T20 T18 D12', 137: 'T20 T19 D10', 136: 'T20 T20 D8', 135: 'Bull T15 D20', 134: 'T20 T14 D16',
  133: 'T20 T19 D8', 132: 'Bull Bull D16', 131: 'T20 T13 D16', 130: 'T20 T20 D5', 129: 'T19 T16 D12', 128: 'T18 T14 D16',
  127: 'T20 T17 D8', 126: 'T19 T19 D6', 125: '25 T20 D20', 124: 'T20 T16 D8', 123: 'T19 T16 D9', 122: 'T18 T20 D4',
  121: 'T20 T11 D14', 120: 'T20 20 D20', 119: 'T19 T12 D13', 118: 'T20 18 D20', 117: 'T20 17 D20', 116: 'T20 16 D20',
  115: 'T20 15 D20', 114: 'T20 14 D20', 113: 'T20 13 D20', 112: 'T20 12 D20', 111: 'T20 19 D16', 110: 'T20 18 D16',
  109: 'T20 17 D16', 108: 'T20 16 D16', 107: 'T19 18 D16', 106: 'T20 14 D16', 105: 'T20 13 D16', 104: 'T18 18 D16',
  103: 'T19 10 D18', 102: 'T20 10 D16', 101: 'T17 18 D16', 100: 'T20 D20', 99: 'T19 10 D16', 98: 'T20 D19', 97: 'T19 D20',
  96: 'T20 D18', 95: 'T19 D19', 94: 'T18 D20', 93: 'T19 D18', 92: 'T20 D16', 91: 'T17 D20', 90: 'T18 D18', 89: 'T19 D16',
  88: 'T16 D20', 87: 'T17 D18', 86: 'T18 D16', 85: 'T15 D20', 84: 'T20 D12', 83: 'T17 D16', 82: 'Bull D16', 81: 'T19 D12',
  80: 'T20 D10', 79: 'T19 D11', 78: 'T18 D12', 77: 'T19 D10', 76: 'T20 D8', 75: 'T17 D12', 74: 'T14 D16', 73: 'T19 D8',
  72: 'T16 D12', 71: 'T13 D16', 70: 'T18 D8', 69: 'T19 D6', 68: 'T20 D4', 67: 'T17 D8', 66: 'T10 D18', 65: '25 D20',
  64: 'T16 D8', 63: 'T13 D12', 62: 'T10 D16', 61: '25 D18', 60: '20 D20', 59: '19 D20', 58: '18 D20', 57: '17 D20',
  56: '16 D20', 55: '15 D20', 54: '14 D20', 53: '13 D20', 52: '12 D20', 51: '11 D20', 50: 'Bull', 49: '9 D20', 48: '16 D16',
  47: '7 D20', 46: '6 D20', 45: '13 D16', 44: '4 D20', 43: '3 D20', 42: '10 D16', 41: '9 D16', 39: '7 D16', 37: '5 D16',
  35: '3 D16', 33: '1 D16', 31: '15 D8', 29: '13 D8', 27: '11 D8', 25: '9 D8', 23: '7 D8', 21: '5 D8', 19: '3 D8', 17: '1 D8',
  15: '7 D4', 13: '5 D4', 11: '3 D4', 9: '1 D4', 7: '3 D2', 5: '1 D2', 3: '1 D1',
};
// Uitgooiroute voor wie op n staat (lijst vakken), of null als het in één beurt niet kan.
export function uitgooi(n, uit) {
  if (n < 1 || n > 180) return null;
  if (uit === 'dubbel' && ROUTES[n]) return ROUTES[n].split(' ');
  for (let k = 1; k <= 3; k++) { const r = route(n, k, uit); if (r) return r; }
  return null;
}
export const waarde = (l) => (l === 'Bull' ? 50 : l === '25' ? 25 : l[0] === 'T' ? 3 * l.slice(1) : l[0] === 'D' ? 2 * l.slice(1) : Number(l));
