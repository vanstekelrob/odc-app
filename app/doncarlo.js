// Don Carlo in de app: het antwoord van het taalmodel omzetten in een ingevuld formulier.
// Pure functies (getest in tests/doncarlo.test.mjs): namen, teams, boetes en wedstrijden opzoeken.
import { fullName } from './names.js';

export const norm = (s) => String(s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();

// Bewerkingsafstand (spraakherkenning spelt namen vaak net anders).
function lev(a, b) {
  const d = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
const near = (q, s) => q.length >= 3 && s.length >= 3 && lev(q, s) <= (Math.max(q.length, s.length) > 5 ? 2 : 1);

// Het ene lid dat bij een gezegde naam past, of null (niet gevonden of twijfel tussen meer leden).
// ok: wie mag (standaard spelers, spelercoaches en gastplekken; bij een boete ook coaches).
export function findMember(name, members, keyOf, ok = (m) => m.role !== 'coach' && m.role !== 'trainer') {
  const q = norm(name);
  if (!q) return null;
  const gast = q.match(/^gast ?(\d)$/);
  if (gast) return members.find((m) => keyOf(m) === `gast:${gast[1]}`) ? `gast:${gast[1]}` : null;
  const score = (m) => {
    const first = norm(m.first_name), nick = norm(m.nickname), last = norm([m.infix, m.last_name].filter(Boolean).join(' '));
    const names = [first, nick, `${first} ${last}`, nick && `${nick} ${last}`].filter(Boolean);
    if (names.includes(q)) return 0;
    if (q.includes(' ') && first && q.startsWith(`${first} `) && last.startsWith(q.slice(first.length + 1))) return 1; // "piet a"
    if (names.some((n) => near(q, n))) return 2;
    if (q.length >= 3 && [first, nick].some((n) => n && n.startsWith(q))) return 3;
    return 9;
  };
  const scored = members.filter(ok).map((m) => [score(m), m]).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]);
  if (!scored.length || (scored[1] && scored[1][0] === scored[0][0])) return null;
  return keyOf(scored[0][1]);
}

// Het ene team uit de lijst dat bij een gezegde naam past ("udi" → "UDI'19/Swiss Sense O23-4"), of null.
export function findTeam(name, teams) {
  const q = norm(name);
  if (!q) return null;
  const base = (t) => norm(t.replace(/\s+O\d+-\d+$/i, ''));
  const first = (t) => base(t).split(' ')[0];
  for (const test of [(t) => norm(t) === q || base(t) === q, (t) => base(t).startsWith(q) || first(t) === q.split(' ')[0], (t) => near(q.split(' ')[0], first(t))]) {
    const hit = teams.filter(test);
    if (hit.length === 1) return hit[0];
    if (hit.length > 1) return null;
  }
  return null;
}

// Boetes uit de lijst die passen. Eén = duidelijk; meer = de coach kiest (bijv. training of wedstrijd).
export function findFines(name, list) {
  const q = norm(name);
  if (!q) return [];
  const exact = list.filter((b) => norm(b.naam) === q);
  if (exact.length) return exact;
  const part = list.filter((b) => norm(b.naam).includes(q) || q.includes(norm(b.naam).replace(/ (training|wedstrijd|thuis|uit)$/, '')));
  if (part.length) return part;
  return list.filter((b) => near(q, norm(b.naam)));
}

// Van het antwoord van Don Carlo naar wat er in het formulier moet. notes: wat de coach zelf moet nakijken.
// Wie een boete kan krijgen (Rob 2026-12-08: coaches wel, trainers niet).
export const FINE_ROLES = ['speler', 'spelercoach', 'coach'];
export function planFor(res, { D, members, keyOf, today }) {
  const a = res?.args ?? {}, notes = [];
  const who = (n, rol = 'speler', ok) => {
    if (n == null || n === '') return null;
    const k = findMember(n, members, keyOf, ok);
    if (!k) notes.push(`"${n}" niet (zeker) gevonden: kies de ${rol} zelf.`);
    return k;
  };
  const naam = (k) => { const m = members.find((x) => keyOf(x) === k); return m ? fullName(m) : '?'; };
  const match = (id, fallback) => D.wedstrijden.find((w) => w.id === id) ?? fallback?.() ?? null;
  const date = (s) => (/^\d{4}-\d{2}-\d{2}$/.test(s ?? '') ? s : null);
  const time = (s) => (/^\d{1,2}:\d{2}$/.test(s ?? '') ? s.padStart(5, '0') : null);
  switch (res?.actie) {
    case 'boete': {
      const speler = who(a.speler, 'speler', (m) => FINE_ROLES.includes(m.role));
      const fits = findFines(a.boete, D.boetelijst);
      if (!fits.length) notes.push(`Boete "${a.boete ?? ''}" staat niet in de boetelijst: kies de boete zelf.`);
      else if (fits.length > 1) notes.push(`Kies welke: ${fits.map((b) => b.naam).join(' of ')}.`);
      const boete = fits.length === 1 ? fits[0].id : null;
      return { kind: 'boete', speler, boete, kandidaten: fits.map((b) => b.id), notes,
        samenvatting: `Boete voor ${speler ? naam(speler) : '?'}: ${boete ? fits[0].naam : (fits.map((b) => b.naam).join(' of ') || '?')}` };
    }
    case 'uitslag_overig': {
      const teams = [...new Set([...D.overige.flatMap((l) => [l.thuis, l.uit]), ...D.wedstrijden.map((w) => w.tegenstander)])].filter((t) => t !== D.odc);
      const team = (n, wat) => { const t = findTeam(n, teams); if (!t) notes.push(`Team "${n ?? ''}" niet (zeker) gevonden: controleer de ${wat}.`); return t ?? String(n ?? ''); };
      const thuis = team(a.thuis, 'thuisploeg'), uit = team(a.uit, 'uitploeg');
      const gt = Number.isInteger(a.goals_thuis) ? a.goals_thuis : null, gu = Number.isInteger(a.goals_uit) ? a.goals_uit : null;
      // Bestaat de wedstrijd al zonder uitslag? Dan die invullen (ook als thuis en uit omgedraaid zijn gezegd).
      const open = D.overige.filter((l) => l.voor == null);
      const same = open.find((l) => l.thuis === thuis && l.uit === uit), flip = !same && open.find((l) => l.thuis === uit && l.uit === thuis);
      const league = same ?? flip ?? null;
      const pre = league ? { voor: flip ? gu : gt, tegen: flip ? gt : gu } : { thuis, uit, voor: gt, tegen: gu, datum: date(a.datum) ?? today };
      if (flip) notes.push('Thuis en uit stonden andersom in het programma; de score is daarop aangepast.');
      const l = league ?? pre;
      return { kind: 'uitslag_overig', league, pre, notes, samenvatting: `${l.thuis} – ${l.uit}: ${pre.voor ?? '?'}-${pre.tegen ?? '?'}${league ? '' : ' (nieuwe wedstrijd)'}` };
    }
    case 'wedstrijd_verplaatsen': case 'wedstrijd_afgelasten': {
      const w = match(a.wedstrijd_id);
      if (!w) return { kind: 'niet', notes: ['Welke wedstrijd bedoel je? Noem de tegenstander of de datum.'] };
      if (res.actie === 'wedstrijd_afgelasten') return { kind: 'wedstrijd_afgelasten', w, notes, samenvatting: `Afgelasten: ${w.thuis} – ${w.uit}, ${w.datum}` };
      const pre = { datum: date(a.datum) ?? w.datum, tijd: time(a.tijd) ?? w.tijd, locatie: a.locatie ? String(a.locatie).slice(0, 80) : w.locatie.naam };
      return { kind: 'wedstrijd_verplaatsen', w, pre, notes, samenvatting: `${w.thuis} – ${w.uit}: ${pre.datum}${pre.tijd ? ` ${pre.tijd}` : ''}${pre.locatie ? `, ${pre.locatie}` : ''}` };
    }
    case 'uitslag_odc': {
      const last = () => [...D.wedstrijden].filter((w) => w.datum <= today && !w.afgelast).sort((x, y) => y.datum.localeCompare(x.datum))[0];
      const w = match(a.wedstrijd_id, last);
      if (!w) return { kind: 'niet', notes: ['Welke wedstrijd bedoel je? Noem de tegenstander of de datum.'] };
      if (w.datum > today) notes.push('Deze wedstrijd is nog niet gespeeld; de uitslag kan pas vanaf de wedstrijddag.');
      const nieuw = (Array.isArray(a.doelpunten) ? a.doelpunten : []).slice(0, 30).map((g) => ({
        door: norm(g?.door) === 'eigen' ? 'eigen' : who(g?.door, 'scorer'), assist: g?.assist ? who(g.assist, 'assist') : null }));
      const kaarten = (Array.isArray(a.kaarten) ? a.kaarten : []).slice(0, 30).map((k) => ({ speler: who(k?.speler), kleur: k?.kleur === 'rood' ? 'rood' : 'geel' }));
      let goals, voor;
      if (Number.isInteger(a.goals_odc)) { voor = a.goals_odc; goals = nieuw.length ? nieuw : (w.goals ?? []); }
      else { goals = [...(w.goals ?? []), ...nieuw]; voor = Math.max(goals.length, w.voor ?? 0); }
      if (goals.length !== voor) notes.push(`${voor} doelpunt${voor === 1 ? '' : 'en'} en ${goals.length} scorer${goals.length === 1 ? '' : 's'} bekend: controleer de doelpunten.`);
      const pre = { voor, tegen: Number.isInteger(a.goals_tegen) ? a.goals_tegen : (w.tegen ?? 0), goals: goals.slice(0, voor), kaarten: [...(w.kaarten ?? []), ...kaarten] };
      const extra = [nieuw.length && `${nieuw.length} doelpunt${nieuw.length > 1 ? 'en' : ''}`, kaarten.length && `${kaarten.length} kaart${kaarten.length > 1 ? 'en' : ''}`].filter(Boolean).join(', ');
      return { kind: 'uitslag_odc', w, pre, notes, samenvatting: `${w.thuis} – ${w.uit}: ODC ${pre.voor}, tegenstander ${pre.tegen}${extra ? ` (${extra})` : ''}` };
    }
    default: return { kind: 'niet', notes: [String(a.reden ?? 'Dat begreep Don Carlo niet. Probeer het anders te zeggen.').slice(0, 200)] };
  }
}

// Wat het taalmodel mag weten: teams, boetelijst en wedstrijden. Geen spelerslijst (namen zoekt de app zelf op).
export function contextFor(D, today) {
  const teams = [...new Set([...D.overige.flatMap((l) => [l.thuis, l.uit]), ...D.wedstrijden.map((w) => w.tegenstander)])].filter((t) => t !== D.odc);
  return { vandaag: today, teams, boetes: D.boetelijst.map((b) => b.naam),
    wedstrijden: D.wedstrijden.map((w) => ({ id: w.id, datum: w.datum, tijd: w.tijd, tegenstander: w.tegenstander, thuis: w.odcThuis, gespeeld: w.status === 'gespeeld', afgelast: !!w.afgelast })) };
}
