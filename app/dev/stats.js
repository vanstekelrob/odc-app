// Berekeningen voor de pagina's: puur (geen DOM, geen netwerk), getest in tests/stats.test.mjs.
// Alles wordt uit de wedstrijden, activiteiten, boetes en kratjes berekend; er wordt niets dubbel bewaard (concept §9.3).
// Spelers zijn sleutels (gebruikersnaam, of 'gast:1'..'gast:3' voor de gastplekken).

export const isGast = (k) => typeof k === 'string' && k.startsWith('gast:');
export const MATCH_MIN = 90;

export const played = (D) => D.wedstrijden.filter((w) => w.status === 'gespeeld');
export const result = (w) => (w.voor > w.tegen ? 'W' : w.voor === w.tegen ? 'G' : 'V');
export const where = (w) => (w.odcThuis ? 'thuis' : 'uit');
const inWhere = (w, f) => !f || f === 'alle' || where(w) === f;

// Volgende wedstrijd en laatste uitslag ten opzichte van "vandaag".
export const nextMatch = (D) => D.wedstrijden.find((w) => w.status !== 'gespeeld' && !w.afgelast && w.datum >= D.vandaag) ?? null;
export const lastMatch = (D) => played(D).at(-1) ?? null;

export function record(D, f = 'alle') {
  const ws = played(D).filter((w) => inWhere(w, f));
  const r = { g: ws.length, w: 0, gl: 0, v: 0, dv: 0, dt: 0, vorm: ws.map(result) };
  for (const w of ws) {
    r.dv += w.voor; r.dt += w.tegen;
    const x = result(w); if (x === 'W') r.w++; else if (x === 'G') r.gl++; else r.v++;
  }
  r.ds = r.dv - r.dt; r.p = r.w * 3 + r.gl;
  return r;
}

// Records van dit seizoen (concept §9.6).
export function records(D) {
  const ws = played(D);
  if (!ws.length) return null;
  const bigWin = ws.filter((w) => w.voor > w.tegen).sort((a, b) => (b.voor - b.tegen) - (a.voor - a.tegen) || b.voor - a.voor)[0] ?? null;
  const mostGoals = [...ws].sort((a, b) => b.voor - a.voor)[0];
  let best = 0, cur = 0, bestEnd = null;
  for (const w of ws) { cur = result(w) === 'V' ? 0 : cur + 1; if (cur > best) { best = cur; bestEnd = w; } }
  return { bigWin, mostGoals, unbeaten: best, unbeatenEnd: bestEnd };
}

// Ranglijst met gedeelde plaatsen; nullen doen niet mee (behalve met nul = true, zoals bij ODCorito).
export function ranking(counts, nul = false) {
  const rows = [...counts].filter(([, n]) => nul || n > 0).sort((a, b) => b[1] - a[1]);
  let rank = 0, prev = null;
  return rows.map(([key, n], i) => { if (n !== prev) { rank = i + 1; prev = n; } return { key, n, rank }; });
}
const tally = (keys) => { const m = new Map(); for (const k of keys) if (k && !isGast(k)) m.set(k, (m.get(k) ?? 0) + 1); return m; };

// Gastplekken en eigen doelpunten van de tegenstander tellen niet mee in ranglijsten (besluit §16 punt 5).
// Correcties (los + en − door de trainer) tellen alleen mee in het seizoenstotaal, niet bij het filter thuis/uit.
const corrected = (m, D, f, kind) => {
  if (f && f !== 'alle') return m;
  for (const [k, c] of Object.entries(D.correcties ?? {})) m.set(k, Math.max(0, (m.get(k) ?? 0) + (c[kind] ?? 0)));
  return m;
};
export const goalCounts = (D, f) => corrected(tally(played(D).filter((w) => inWhere(w, f)).flatMap((w) => w.goals.map((g) => (g.door === 'eigen' ? null : g.door)))), D, f, 'goals');
export const assistCounts = (D, f) => corrected(tally(played(D).filter((w) => inWhere(w, f)).flatMap((w) => w.goals.map((g) => g.assist))), D, f, 'assists');
export const motmCounts = (D) => tally(played(D).flatMap((w) => w.motm?.winnaars ?? []));
export const ownGoals = (D) => played(D).reduce((n, w) => n + w.goals.filter((g) => g.door === 'eigen').length, 0);

// Wie stond er op welke plek op minuut m (tijdlijn van de opstelling, §9.2).
export function lineupAt(w, minute) {
  const veld = { ...w.basis };
  for (const s of w.wissels) {
    if (s.min > minute) break;
    const plek = Object.keys(veld).find((p) => veld[p] === s.uit);
    if (plek) veld[plek] = s.in;
  }
  return veld;
}

// Gespeelde minuten (ook bij doorwisselen: in- en uitstappen worden opgeteld).
export function minutes(w, key) {
  let on = Object.values(w.basis).includes(key) ? 0 : null, total = 0;
  for (const s of w.wissels) {
    if (s.uit === key && on !== null) { total += s.min - on; on = null; }
    else if (s.in === key && on === null) on = s.min;
  }
  if (on !== null) total += MATCH_MIN - on;
  return total;
}

const pastTrainings = (D) => D.activiteiten.filter((a) => a.soort === 'training' && a.datum <= D.vandaag);

export function playerStats(D, key) {
  const ws = played(D);
  const mine = ws.filter((w) => w.selectie.includes(key));
  const starts = mine.filter((w) => Object.values(w.basis).includes(key)).length;
  const subIns = mine.filter((w) => !Object.values(w.basis).includes(key) && w.wissels.some((s) => s.in === key)).length;
  const tr = pastTrainings(D);
  const fines = D.boetes.filter((b) => b.speler === key);
  return {
    selecties: mine.length, basis: starts, invaller: subIns, minuten: mine.reduce((n, w) => n + minutes(w, key), 0),
    goals: goalCounts(D).get(key) ?? 0,
    assists: assistCounts(D).get(key) ?? 0,
    motm: ws.filter((w) => w.motm?.winnaars.includes(key)).length,
    training: { ja: tr.filter((a) => a.reacties[key] === 'ja').length, totaal: tr.length },
    wedstrijd: { ja: ws.filter((w) => w.reacties[key] === 'ja').length, totaal: ws.length },
    boetes: { aantal: fines.length, totaal: fines.reduce((n, b) => n + fineOf(D, b).bedrag, 0) },
    kratjes: D.kratjes.filter((k) => k.speler === key).length,
    rijden: D.wedstrijden.filter((w) => w.rijders.includes(key)).length,
  };
}

// Laatste gespeelde wedstrijd tegen hetzelfde team (club én teamnummer, Rob 2026-12-07), vóór wedstrijd w.
const team = (t) => t.trim().toLowerCase();
export const lastVs = (D, w) => played(D).filter((x) => x.id !== w.id && x.datum < w.datum && team(x.tegenstander) === team(w.tegenstander)).at(-1) ?? null;

// Kaarten (Rob 2026-12-07): per speler geel en rood uit de uitslagen; meeste kaarten bovenaan, bij gelijk aantal
// de meeste rode. Gastplekken tellen niet mee.
export function cardRanking(D) {
  const per = new Map();
  for (const w of played(D)) for (const k of w.kaarten ?? []) {
    if (isGast(k.speler)) continue;
    const r = per.get(k.speler) ?? { key: k.speler, geel: 0, rood: 0 };
    r[k.kleur]++; per.set(k.speler, r);
  }
  // los + en − door de coach (kaarten van vóór de app of een vergissing); nooit onder 0
  for (const [k, c] of Object.entries(D.correcties ?? {})) {
    if (isGast(k) || !(c.geel || c.rood)) continue;
    const r = per.get(k) ?? { key: k, geel: 0, rood: 0 };
    r.geel = Math.max(0, r.geel + (c.geel ?? 0)); r.rood = Math.max(0, r.rood + (c.rood ?? 0)); per.set(k, r);
  }
  const rows = [...per.values()].map((r) => ({ ...r, n: r.geel + r.rood })).filter((r) => r.n > 0).sort((a, b) => b.n - a.n || b.rood - a.rood);
  let rank = 0, prev = null;
  rows.forEach((r, i) => { const t = `${r.n}/${r.rood}`; if (t !== prev) { rank = i + 1; prev = t; } r.rank = rank; });
  return rows;
}

// Boetepot (§9.9, aangepast door Rob 2026-12-07): boetes worden het hele seizoen gespaard, geen open of betaald.
// Een boete uit de database heeft naam en bedrag zelf; een voorbeeldboete verwijst naar de boetelijst.
export const fineOf = (D, b) => (b.naam ? b : { ...b, naam: '', bedrag: 0, ...D.boetelijst.find((x) => x.id === b.boete), id: b.id });

// Stand: totaal van de pot en per speler het totaal, hoogste eerst (gelijk bedrag = gedeelde plek).
export function finePot(D) {
  const per = new Map();
  let totaal = 0;
  for (const b of D.boetes) {
    const { bedrag } = fineOf(D, b); totaal += bedrag;
    const p = per.get(b.speler) ?? { key: b.speler, totaal: 0, aantal: 0 };
    p.totaal += bedrag; p.aantal++; per.set(b.speler, p);
  }
  const rows = [...per.values()].sort((a, b) => b.totaal - a.totaal || b.aantal - a.aantal);
  let rank = 0, prev = null;
  rows.forEach((r, i) => { if (r.totaal !== prev) { rank = i + 1; prev = r.totaal; } r.rank = rank; });
  return { totaal, aantal: D.boetes.length, rows };
}

// Kratjes (§9.10): wie het minst haalde is aan de beurt; gelijk → wie het langst geleden haalde; nooit = langst geleden.
// Daarna op naam (aanname, nog te bevestigen).
export function crateOrder(D, keys, nameOf) {
  return keys.map((key) => {
    const mine = D.kratjes.filter((k) => k.speler === key);
    return { key, n: mine.length, laatst: mine.at(-1)?.datum ?? null };
  }).sort((a, b) => a.n - b.n || (a.laatst ?? '').localeCompare(b.laatst ?? '') || nameOf(a.key).localeCompare(nameOf(b.key), 'nl'));
}

// Agenda: wedstrijden en activiteiten in één lijst op datum.
export function agenda(D) {
  const ws = D.wedstrijden.map((w) => ({
    id: w.id, soort: 'wedstrijd', titel: `${w.odcThuis ? 'Thuis' : 'Uit'} tegen ${w.tegenstander}`, datum: w.datum, tijd: w.tijd,
    locatie: w.locatie.naam, reacties: w.reacties, wedstrijd: w, afgelast: !!w.afgelast, start: w.start,
  }));
  return [...ws, ...D.activiteiten].sort((a, b) => a.datum.localeCompare(b.datum) || (a.soort === 'wedstrijd' ? -1 : 1));
}

// Competitiestand, berekend uit alle uitslagen: die van ODC en de overige wedstrijden (D.overige).
// Winst 3, gelijk 1. Volgorde: punten, doelsaldo, doelpunten voor, naam; gelijk op alle drie = gedeelde plaats.
// Teamnamen tellen zonder verschil in hoofdletters of spaties aan de randen.
export function standings(D) {
  const t = new Map();
  const row = (n) => { const k = n.trim().toLowerCase(); if (!t.has(k)) t.set(k, { team: n.trim(), g: 0, w: 0, gl: 0, v: 0, dv: 0, dt: 0, p: 0 }); return t.get(k); };
  const add = (n, voor, tegen) => { const r = row(n); r.g++; r.dv += voor; r.dt += tegen; if (voor > tegen) { r.w++; r.p += 3; } else if (voor === tegen) { r.gl++; r.p++; } else r.v++; };
  row(D.odc);
  for (const w of D.wedstrijden) if (!w.afgelast) row(w.tegenstander);
  for (const l of D.overige ?? []) { row(l.thuis); row(l.uit); }
  for (const w of played(D)) { add(D.odc, w.voor, w.tegen); add(w.tegenstander, w.tegen, w.voor); }
  for (const l of D.overige ?? []) if (l.voor != null) { add(l.thuis, l.voor, l.tegen); add(l.uit, l.tegen, l.voor); }
  const list = [...t.values()].sort((a, b) => b.p - a.p || (b.dv - b.dt) - (a.dv - a.dt) || b.dv - a.dv || a.team.localeCompare(b.team, 'nl'));
  list.forEach((r, i) => { const q = list[i - 1]; r.pos = q && q.p === r.p && q.dv - q.dt === r.dv - r.dt && q.dv === r.dv ? q.pos : i + 1; });
  return list;
}
// Datum van de nieuwste uitslag in de stand (null zonder uitslagen).
export const standDate = (D) => [...played(D).map((w) => w.datum), ...(D.overige ?? []).filter((l) => l.voor != null).map((l) => l.datum)].sort().at(-1) ?? null;

export function rideCounts(D) {
  const m = new Map();
  for (const w of D.wedstrijden) for (const k of w.rijders) m.set(k, (m.get(k) ?? 0) + 1);
  return m;
}

// ───────── Opstelling: Begin en wisselbeurt 1 en 2 (Wissel 3 vervalt, Rob 2026-12-15) ─────────
// In de database blijft het een lijst van 4 periodes; de laatste is altijd leeg.
// Een wisselbeurt duurt altijd 30 minuten (vast gegeven): Begin 0-30, Wissel 1 30-60, Wissel 2 60-90.
export const WISSEL_MIN = 30;
export const PERIODE_MIN = [[0, 30], [30, 60], [60, 90]];
// Wissel 1 loopt over de rust heen: in de 1e helft geldt Begin of Wissel 1, in de 2e Wissel 1 of Wissel 2.
export const PERIODES_IN_HELFT = { 1: [0, 1], 2: [1, 2] };

// Ruststand (ODC, tegenstander): alleen als elk doelpunt een helft heeft en de tegendoelpunten in de 1e helft bekend zijn.
export function ruststand(w) {
  if (w.status !== 'gespeeld' || w.tegenH1 == null || w.goals.some((g) => !g.helft)) return null;
  return { voor: w.goals.filter((g) => g.helft === 1).length, tegen: w.tegenH1 };
}

// Linie per plek in de 4-3-3: Keeper, Verdediging, Middenveld, Aanval.
export const LINIE_VAN_PLEK = { K: 'K', LA: 'V', CVL: 'V', CVR: 'V', RA: 'V', ML: 'M', MC: 'M', MR: 'M', LB: 'A', SP: 'A', RB: 'A' };
export const LINIE_NAAM = { K: 'Keeper', V: 'Verdediging', M: 'Middenveld', A: 'Aanval' };
const plekVan = (veld, key) => Object.keys(veld).find((p) => veld[p] === key) ?? null;
// In welke wisselbeurten van een helft (of de hele wedstrijd als helft leeg is) stond een speler in het veld, en in welke linie?
// keuze = de staf moet de wisselbeurt kiezen, omdat de speler in die helft in twee linies stond. Gastplekken krijgen geen linie.
export function liniesVanSpeler(periodes, key, helft) {
  const opties = [];
  if (periodes && key && !isGast(key)) for (const p of PERIODES_IN_HELFT[helft] ?? [0, 1, 2]) {
    const plek = plekVan(periodAt(periodes, p), key);
    if (plek) opties.push({ periode: p, linie: LINIE_VAN_PLEK[plek] });
  }
  const linies = [...new Set(opties.map((o) => o.linie))];
  return { opties, keuze: linies.length > 1, linie: linies.length === 1 ? linies[0] : null };
}
// De linie van een scorer of aangever: uit de gekozen wisselbeurt, anders de enige mogelijke; onbekend = null.
export function linieVan(periodes, key, helft, periode) {
  if (periode == null) return liniesVanSpeler(periodes, key, helft).linie;
  return periodes && key && !isGast(key) ? LINIE_VAN_PLEK[plekVan(periodAt(periodes, periode), key)] ?? null : null;
}

// Fantasy en ODCorito: doelpunten, assists en kaarten met speler, linie en helft. Een opgeslagen lijst van de staf (w.spel) gaat voor;
// anders afgeleid uit de uitslag en de definitieve opstelling. Gastplekken en eigen doelpunten van de tegenstander doen niet mee,
// een assist bij een doelpunt van een gastplek wel (doel leeg). doel = nr (1, 2, ...) van het doelpunt in deze lijst.
// linie leeg = "linie ontbreekt": telt pas mee als de staf hem invult.
export function spelActies(w, periodes) {
  if (w.spel) return w.spel.acties;
  const out = [], rij = (soort, speler, linie, helft, doel = null, kleur = null) => ({ soort, speler, linie, helft: helft ?? null, doel, kleur });
  for (const g of w.goals) {
    let doel = null;
    if (g.door && g.door !== 'eigen' && !isGast(g.door)) { out.push(rij('doelpunt', g.door, linieVan(periodes, g.door, g.helft, g.periode), g.helft)); doel = out.length; }
    if (g.assist && !isGast(g.assist) && g.door !== 'eigen') out.push(rij('assist', g.assist, linieVan(periodes, g.assist, g.helft, g.assistPeriode), g.helft, doel));
  }
  for (const k of w.kaarten ?? []) if (!isGast(k.speler)) out.push(rij('kaart', k.speler, null, k.helft, null, k.kleur));
  return out;
}
// Voorkeursposities (8 keuzes) en de plekken van de 4-3-3 die ze vullen.
export const POSITIES = [['K', 'Keeper'], ['LA', 'Linksachter'], ['CV', 'Centrale verdediger'], ['RA', 'Rechtsachter'],
  ['M', 'Middenvelder'], ['LB', 'Linksbuiten'], ['SP', 'Spits'], ['RB', 'Rechtsbuiten']];
const GROEP = { K: 'K', LA: 'LA', CVL: 'CV', CVR: 'CV', RA: 'RA', ML: 'M', MC: 'M', MR: 'M', LB: 'LB', SP: 'SP', RB: 'RB' };

// Voorstel: iedereen eerst op zijn 1e keus, wie daar niet meer past op zijn 2e keus; lege plekken blijven open.
// spelers: [{ key, pos1, pos2 }] in volgorde van voorrang (wie eerder staat, gaat voor bij dezelfde keus).
export function proposeLineup(formatie, spelers) {
  const veld = {}, geplaatst = new Set();
  for (const keus of ['pos1', 'pos2']) {
    for (const p of spelers) {
      if (geplaatst.has(p.key) || !p[keus]) continue;
      const plek = formatie.find((s) => GROEP[s] === p[keus] && !veld[s]);
      if (plek) { veld[plek] = p.key; geplaatst.add(p.key); }
    }
  }
  return veld;
}

// Periode i zonder eigen invulling = zelfde als de vorige.
export const periodAt = (periodes, i) => { for (let k = i; k >= 0; k--) if (periodes[k]) return periodes[k]; return {}; };

// Wie wisselt voor wie tussen twee periodes. Op dezelfde plek: "in voor uit"; verder losse wissels en positiewissels.
export function subsBetween(voor, na, formatie) {
  const opVeld = (v) => new Set(Object.values(v));
  const voorSet = opVeld(voor), naSet = opVeld(na);
  const wissels = [], erin = [], eruit = [], verschoven = [];
  for (const s of formatie) {
    const a = voor[s], b = na[s];
    if (a === b) continue;
    const bNieuw = b && !voorSet.has(b), aWeg = a && !naSet.has(a);
    if (bNieuw && aWeg) wissels.push({ plek: s, in: b, uit: a });
    else { if (bNieuw) erin.push({ plek: s, key: b }); if (aWeg) eruit.push({ plek: s, key: a }); }
    if (b && voorSet.has(b)) verschoven.push({ key: b, naar: s, van: formatie.find((x) => voor[x] === b) });
  }
  // Wie op een andere plek inviel dan waar iemand eruit ging (er schoof iemand door): toch "in voor uit", op volgorde.
  while (erin.length && eruit.length) { const i = erin.shift(), u = eruit.shift(); wissels.push({ plek: i.plek, in: i.key, uit: u.key }); }
  return { wissels, erin, eruit, verschoven };
}

// Eén zet in de editor. van/naar: { slot } (plek op het veld), { key } (speler op de bank) of { bench: true } (de bank).
// Plek → plek ruilt; bank → plek zet erin (wie er stond gaat naar de bank); plek → bank haalt eruit.
export function moveInLineup(veld, van, naar) {
  const v = { ...veld };
  const zet = (s, k) => { if (k) v[s] = k; else delete v[s]; };
  if (van.slot && naar.slot) { const a = v[van.slot], b = v[naar.slot]; zet(van.slot, b); zet(naar.slot, a); }
  else if (van.key && naar.slot) { for (const s of Object.keys(v)) if (v[s] === van.key) delete v[s]; v[naar.slot] = van.key; }
  else if (van.slot && (naar.bench || naar.key)) delete v[van.slot];
  return v;
}

// ───────── ODCorito (Rob 2026-12-15): punten per wedstrijd en het seizoensklassement; niets opgeslagen, alles berekend ─────────
export const ODC_EIND = { exact: 20, winnaar: 10, gelijk: 12 };
export const ODC_RUST = { exact: 10, winnaar: 5, gelijk: 6 };
export const ODC_TOP = { A: 4, M: 7, V: 12, K: 16 };
// voorspeld en werkelijk als { voor, tegen } (ODC eerst). Onbekende uitkomst (bv. geen ruststand) geeft 0.
export function uitkomstPunten(v, w, tabel) {
  if (!v || !w) return 0;
  if (v.voor === w.voor && v.tegen === w.tegen) return tabel.exact;
  if (v.voor === v.tegen && w.voor === w.tegen) return tabel.gelijk;
  return Math.sign(v.voor - v.tegen) === Math.sign(w.voor - w.tegen) ? tabel.winnaar : 0;
}
// Elk doelpunt van een gekozen topscorer, naar de linie van dat doelpunt (spelActies); onbekende linie = 0. Geen maximum.
export const topPunten = (w, periodes, top) => spelActies(w, periodes)
  .filter((a) => a.soort === 'doelpunt' && a.speler && top.includes(a.speler)).reduce((n, a) => n + (ODC_TOP[a.linie] ?? 0), 0);

// Seizoenshelften (Rob 2026-12-15): de 2e helft begint bij de eerste wedstrijd tegen een tegenstander die ODC dit seizoen
// al trof; afgelaste wedstrijden tellen niet. Begin = aftrap (zonder aftraptijd: middernacht), zoals odc_helft_start in de database.
export const odcStart = (w) => new Date(`${w.datum}T${w.tijd ?? '00:00'}`).getTime();
export function odcHelftStart(D, h) {
  const ws = D.wedstrijden.filter((w) => !w.afgelast).sort((a, b) => odcStart(a) - odcStart(b)), gehad = new Map();
  if (h === 1) return ws.length ? odcStart(ws[0]) : null;
  // net als de database: pas een láter begin tegen dezelfde tegenstander is een terugwedstrijd
  for (const w of ws) { const t = w.tegenstander.trim().toLowerCase(); if (gehad.has(t) && gehad.get(t) < odcStart(w)) return odcStart(w); if (!gehad.has(t)) gehad.set(t, odcStart(w)); }
  return null;
}
export const odcHelftVan = (D, w, h2 = odcHelftStart(D, 2)) => (h2 != null && odcStart(w) >= h2 ? 2 : 1);
// De helft waarvoor je nu kiest: die van de eerstvolgende wedstrijd (null als er geen meer komt).
export function odcHelftNu(D, nu) {
  const volgende = D.wedstrijden.filter((w) => !w.afgelast && odcStart(w) > nu).sort((a, b) => odcStart(a) - odcStart(b))[0];
  return volgende ? odcHelftVan(D, volgende) : null;
}
// De topscorers van deelnemer k die voor wedstrijd w tellen: de keuze voor die helft, als die vóór de aftrap gemaakt is.
// D.odcTop = { [k]: { 1: { top: [3 sleutels], wanneer }, 2: ... } }
export function odcTopVoor(D, k, w, h2 = odcHelftStart(D, 2)) {
  const t = D.odcTop?.[k]?.[odcHelftVan(D, w, h2)];
  return t && Date.parse(t.wanneer) < odcStart(w) ? t.top : null;
}
// vs = { voor, tegen, rustVoor, rustTegen } of null; top = de topscorers die voor deze wedstrijd tellen, of null.
// Alleen gespeelde, niet afgelaste wedstrijden tellen; zonder voorspelling en zonder topscorers: null.
export function odcoritoPunten(w, vs, periodes, top = null) {
  if ((!vs && !top) || w.status !== 'gespeeld' || w.afgelast) return null;
  const eind = vs ? uitkomstPunten(vs, w, ODC_EIND) : 0, rust = vs ? uitkomstPunten({ voor: vs.rustVoor, tegen: vs.rustTegen }, w.rust, ODC_RUST) : 0;
  const tp = top ? topPunten(w, periodes, top) : 0;
  return { eind, rust, top: tp, totaal: eind + rust + tp };
}
// Klassement: iedereen met minstens één (zichtbare) voorspelling voor een niet-afgelaste wedstrijd of een topscorerkeuze;
// gelijke punten = zelfde plek. team = de definitieve opstellingen per wedstrijd ({ [id]: { periodes } }). perfect = exact goede einduitslagen.
export function odcoritoStand(D, team = {}) {
  const ws = D.wedstrijden.filter((x) => !x.afgelast), h2 = odcHelftStart(D, 2);
  const keys = new Set([...Object.keys(D.odcTop ?? {}), ...ws.flatMap((w) => Object.keys(w.voorspellingen ?? {}))]);
  const tot = new Map(), perfect = new Map();
  for (const k of keys) {
    tot.set(k, 0);
    for (const w of ws) {
      const p = odcoritoPunten(w, w.voorspellingen?.[k], team[w.id]?.periodes, odcTopVoor(D, k, w, h2));
      if (!p) continue;
      tot.set(k, tot.get(k) + p.totaal);
      if (p.eind === ODC_EIND.exact) perfect.set(k, (perfect.get(k) ?? 0) + 1);
    }
  }
  return ranking(tot, true).map((r) => ({ ...r, perfect: perfect.get(r.key) ?? 0 }));
}
