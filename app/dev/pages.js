// Concept van alle pagina's (2026-12-07): portaal → hubs → eindpagina's, in de stijl van de menu's van Football Manager.
//   Portaal (homepage): kiesbare vakken; elk vak linkt naar een hub, nooit naar een eindpagina.
//   Hub: overzicht van één sectie met vaste panelen; elk paneel linkt naar een eindpagina (of een tussenlaag).
//   Tussenlaag: een lijst waaruit je één item kiest (programma, agenda, selectie).
//   Eindpagina: alles over één onderwerp; daar klik je niet verder door.
// De gegevens komen uit de database (c.D, gevuld in refresh()).
import { esc, icon, dShort, dLong, dDay, dMon, dMonth, daysBetween, euro, euro2 } from './html.js';
import { fullName, shortName } from './names.js';
import * as S from './stats.js';
import * as T from './toep.js';
import * as DT from './darts.js';
import { FINE_ROLES } from './doncarlo.js';

// ───────── Secties en hun pagina's (de subnavigatie bovenaan, zoals in FM) ─────────
// Demo (Rob 2026-12-08): iedereen ziet lichtgrijs "komt eraan" (niet klikbaar); alleen admins kunnen erin om te zien hoe het ervoor staat.
const DEMO = { demo: true };
export const SECTIONS = {
  wedstrijden: { title: 'Wedstrijden', icon: 'ball', nav: 'wedstrijden', desc: 'Programma, uitslagen, wedstrijdkaart en opstelling',
    pages: [['wedstrijden', 'Overzicht'], ['wedstrijden/programma', 'Programma'], ['opstelling', 'Opstelling']] },
  statistieken: { title: 'Statistieken', icon: 'chartbar', nav: 'statistieken', desc: 'Competitie, topscorers, assists, Man of the Match en seizoen',
    pages: [['statistieken', 'Overzicht'], ['competitie', 'Competitie'], ['topscorers', 'Topscorers'], ['assists', 'Assists'], ['kaarten', 'Kaarten'], ['motm', 'Man of the Match'], ['seizoen', 'Seizoen']] },
  agenda: { title: 'Agenda', icon: 'calendar', nav: 'agenda', desc: 'Trainingen, wedstrijden, aanwezigheid en rijschema',
    pages: [['agenda', 'Overzicht'], ['agenda/lijst', 'Agenda'], ['rijschema', 'Rijschema']] },
  team: { title: 'Team', icon: 'people', nav: 'meer', desc: 'Selectie, staf en spelerskaarten',
    pages: [['team', 'Overzicht'], ['selectie', 'Selectie en staf']] },
  kantine: { title: 'Kantine', icon: 'beer', nav: 'meer', desc: 'Boetepot, kratjes, krat-spin, toepen, darts en ODCorito',
    pages: [['kantine', 'Overzicht'], ['boetepot', 'Boetepot'], ['kratjes', 'Kratjes'], ['kratspin', 'Krat-spin'], ['toepen', 'Toepen'], ['darts', 'Darts'], ['odcorito', 'ODCorito']] },
  polls: { title: 'Polls', icon: 'news', nav: 'meer', desc: 'Stemmen over teamzaken',
    pages: [['polls', 'Polls']] },
};

// ───────── Kleine bouwstenen ─────────
const mem = (c, k) => c.byKey.get(k);
const nm = (c, k) => { const m = mem(c, k); return m ? fullName(m) : 'Onbekend'; };
const sn = (c, k) => { const m = mem(c, k); return m ? shortName(m, c.members) : 'Onbekend'; };
const av = (c, k, cls = 'sm') => c.avatar(mem(c, k) ?? { first_name: '?' }, cls);
const known = (c) => (r) => c.byKey.has(r.key);
const players = (c) => c.members.filter((m) => m.role === 'speler' || m.role === 'spelercoach');
const STAF = ['spelercoach', 'coach', 'trainer'];
// Boetepot, kratjes en toepen: spelers, spelercoaches en coaches; trainers niet (Rob 2026-12-08).
const kantineLeden = (c) => c.members.filter((m) => FINE_ROLES.includes(m.role));
const teamShort = (t) => t.replace(/\s+O23-\d+$/, '');
const POSTCODE = /^\d{4}\s?[A-Z]{2}\s+/; // '5404NH Uden' → 'Uden'
const plaats = (w) => (w.locatie.plaats ?? w.locatie.naam ?? 'locatie volgt').replace(POSTCODE, '');
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
const plural = (n, een, veel) => `${n} ${n === 1 ? een : veel}`;
const ev = (n, een, veel) => (n === 1 ? een : veel); // label onder een getal: 1 Goal, 2 Goals
const RES_LABEL = { W: 'winst', G: 'gelijk', V: 'verlies' };
// "Test10 (2), Test2, e.d." in de volgorde van scoren.
function scorers(c, w) {
  const n = new Map();
  for (const g of w.goals) { const k = g.door === 'eigen' ? 'e.d.' : sn(c, g.door); n.set(k, (n.get(k) ?? 0) + 1); }
  return [...n].map(([k, x]) => (x > 1 ? `${k} (${x})` : k)).join(', ');
}

const badge = (cls, txt) => `<span class="badge ${cls}">${esc(txt)}</span>`;
const formChips = (list) => `<span class="form" role="img" aria-label="Vorm: ${list.map((x) => RES_LABEL[x]).join(', ')}">${list.map((x) => `<i class="${x}">${x}</i>`).join('')}</span>`;
const rk = (n) => `<span class="rk${n <= 3 ? ` r${n}` : ''}">${n}</span>`;
const kpis = (items, cols = 4) => `<div class="kpis c${cols}">${items.map(([v, l, cls = '']) => `<div class="kpi ${cls}"><b>${esc(v)}</b><span>${esc(l)}</span></div>`).join('')}</div>`;
const empty = (txt, ic = 'news') => `<div class="card empty">${icon(ic)}<p>${esc(txt)}</p></div>`;
const h2 = (txt, extra = '') => `<h2 class="list-title">${esc(txt)}${extra}</h2>`;
const coachBar = (c, labels) => (c.canEdit
  ? `<div class="coachbar"><span class="kicker-dark">Coach</span><div class="btn-row start">${labels.map((l) => `<button class="btn ghost sm" data-action="concept">${esc(l)}</button>`).join('')}</div></div>` : '');
// Echte knoppen voor spelercoach en coach (coachBar hierboven toont nog niet-gebouwde knoppen als concept).
const editBar = (c, buttons) => (c.canEdit ? `<div class="coachbar"><span class="kicker-dark">Coach</span><div class="btn-row start">${buttons}</div></div>` : '');
const chips = (key, cur, opts) => `<div class="chips">${opts.map(([v, l]) => `<button aria-pressed="${cur === v}" data-action="ui" data-k="${key}" data-v="${v}">${esc(l)}</button>`).join('')}</div>`;
const tabs = (base, cur, opts) => `<nav class="tabs" aria-label="Onderdelen">${opts.map(([v, l]) => `<a href="#/${base}${v ? `/${v}` : ''}"${cur === v ? ' aria-current="page"' : ''}>${esc(l)}</a>`).join('')}</nav>`;
const statusBadge = (r) => (r === 'ja' ? badge('blue', 'Aanwezig') : r === 'nee' ? badge('red', 'Afwezig') : badge('grey', 'Geen reactie'));
const tbl = (head, rows) => `<div class="tbl-wrap"><table class="tbl"><thead><tr>${head.map(([h, cls = '']) => `<th class="${cls}" scope="col">${h}</th>`).join('')}</tr></thead>
  <tbody>${rows.map((r) => `<tr${r.hl ? ' class="hl"' : ''}>${r.cells.map(([v, cls = '']) => `<td class="${cls}">${v}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const who = (c, k) => `<span class="who">${av(c, k)}<span class="ell">${esc(nm(c, k))}</span></span>`;

// Paginaframe: blauwe sectiekop + subnavigatie van de sectie.
function page(c, { sec, active, title, back = null, kicker, band = '', body, bare = false, hide = null }) {
  // bare: zonder sectiekop en tabbladen (toepen tijdens een potje: meer ruimte voor spelers)
  if (bare) return `<h1 class="sr-only">${esc(title)}</h1><div class="pg">${body}</div>`;
  const s = SECTIONS[sec];
  const sub = s?.pages.length > 1 ? `<nav class="subnav" aria-label="${esc(s.title)}">${s.pages.filter(([href]) => href !== hide).map(([href, label, o]) =>
    (o?.demo && !c.isAdmin ? `<span class="soon" aria-disabled="true">${esc(label)} <small>komt eraan</small></span>`
      : `<a href="#/${href}"${href === active ? ' aria-current="page"' : ''}>${esc(label)}${o?.demo ? ' <small class="demo-tag">demo</small>' : ''}</a>`)).join('')}</nav>` : '';
  return `<header class="sec">
      <div class="sec-row">${back ? `<a class="back" href="#/${back}" aria-label="Terug">${icon('back')}</a>` : `<span class="sec-ic">${icon(s?.icon ?? 'home')}</span>`}
        <div class="grow"><span class="kicker">${esc(kicker ?? (s && s.title !== title ? s.title : 'ODC O23-3'))}</span><h1>${esc(title)}</h1></div></div>${band}
    </header>${sub}<div class="pg">${body}</div>`;
}

// Paneel op een hub: kop met titel en "Alles ›", het hele paneel is één link.
// Demo-paneel: grijs en niet klikbaar met "komt eraan"; admins kunnen erin.
const demoPanel = (c, { href, title, body, soon }) => (c.isAdmin ? panel({ href, title, more: 'Demo', body })
  : `<div class="panel soon" aria-disabled="true"><div class="panel-h"><span>${esc(title)}</span><span class="more">Komt eraan</span></div><div class="panel-b"><p class="m0 small">${esc(soon)}</p></div></div>`);
const panel = ({ href, title, red, wide, body, more = 'Bekijk' }) =>
  `<a class="panel${red ? ' red' : ''}${wide ? ' wide' : ''}" href="#/${href}">
    <div class="panel-h"><span>${esc(title)}</span><span class="more">${esc(more)}${icon('chevron')}</span></div>
    <div class="panel-b">${body}</div></a>`;

// Wedstrijdregel (div in panelen, a in lijsten).
// "Vorige keer": laatste uitslag tegen hetzelfde team (club + teamnummer), als die er is (verzoek Rob 2026-12-07).
function lastVsLine(c, w) {
  const v = S.lastVs(c.D, w);
  if (!v) return '';
  return `<span>${icon('swap')}Vorige keer: <b class="num">${v.odcThuis ? v.voor : v.tegen}-${v.odcThuis ? v.tegen : v.voor}</b> ${v.odcThuis ? 'thuis' : 'uit'} ${formChips([S.result(v)])} <span class="muted">${esc(dShort(v.datum))}</span></span>`;
}
function matchRow(w, tag = 'div') {
  const right = w.afgelast ? badge('red', 'Afgelast') : w.status === 'gespeeld'
    ? `<span class="score-sm num">${w.odcThuis ? w.voor : w.tegen}-${w.odcThuis ? w.tegen : w.voor}</span>${formChips([S.result(w)])}`
    : `<span class="badge blue">${esc(w.tijd ?? 'tijd volgt')}</span>`;
  const href = tag === 'a' ? ` href="#/wedstrijd/${w.id}"` : '';
  return `<${tag} class="row${tag === 'div' ? ' static' : ''}"${href}>
    <span class="dateblk${w.status === 'gespeeld' ? '' : ' next'}"><b>${dDay(w.datum)}</b><span>${esc(dMon(w.datum))}</span></span>
    <span class="grow"><span class="name">${esc(teamShort(w.tegenstander))}</span><span class="muted small">${w.odcThuis ? 'Thuis' : 'Uit'}${w.ronde ? ` · ronde ${w.ronde}` : ''}</span></span>
    ${right}</${tag}>`;
}

// Het veld (4-3-3) met de spelers op hun plek.
// tiny: smal homepagevak, alleen foto of initialen (de naam staat in het label van het veld).
// gn: namen van de gastplekken.
function pitch(c, veld, { small = false, tiny = false, gn = {} } = {}) {
  const sn = (c2, k) => lsn(c2, k, gn);
  const label = tiny ? `Opstelling: ${c.D.formatie.filter((p) => veld[p]).map((p) => sn(c, veld[p])).join(', ')}` : 'Opstelling';
  return `<div class="pitch${small || tiny ? ' small' : ''}${tiny ? ' tiny' : ''}" role="img" aria-label="${esc(label)}">
    <i class="pl-line"></i><i class="pl-circle"></i><i class="pl-box pl-top"></i><i class="pl-box pl-bot"></i>
    ${c.D.formatie.map((p) => { const k = veld[p]; return `<span class="pl p-${p}">${av(c, k, 'pl-av')}${tiny ? '' : `<span class="pl-n">${esc(sn(c, k))}</span>`}</span>`; }).join('')}
  </div>`;
}

const myReaction = (c, a) => a.reacties[c.meKey];
// Knop onder de keuze: toont in een venster wie aanwezig, afwezig of nog niet gereageerd heeft (verzoek Rob 2026-12-07).
const viewBtn = (a) => `<button class="btn ghost sm block" data-action="att-view" data-id="${esc(a.id)}">${icon('people')}Bekijk aanwezigheid</button>`;
export function attendanceSheet(c, id) {
  const a = S.agenda(c.D).find((x) => x.id === id);
  if (!a) return null;
  const n = counts(c, a);
  const group = (t, l) => (l.length ? `${h2(t, ` <span class="muted">(${l.length})</span>`)}<div class="list">${l.map((m) => `<div class="row static">${c.avatar(m, 'sm')}<span class="grow name">${esc(fullName(m))}</span></div>`).join('')}</div>` : '');
  return `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>Aanwezigheid</h2><div class="muted small">${esc(a.titel ?? `Wedstrijd tegen ${teamShort(a.tegenstander)}`)} · ${esc(dShort(a.datum))}</div></div></div>
    ${kpis([[n.ja.length, 'Aanwezig', 'blue'], [n.nee.length, 'Afwezig', 'red'], [n.geen.length, 'Geen reactie']], 3)}
    ${group('Aanwezig', n.ja)}${group('Afwezig', n.nee)}${group('Geen reactie', n.geen)}
    <button class="btn link" data-action="sheet-close">Sluiten</button></div>`;
}
function reactButtons(c, a, { view = true } = {}) {
  const r = myReaction(c, a);
  return `<div class="seg" role="group" aria-label="Jouw aanwezigheid">
    <button class="${r === 'ja' ? 'on ja' : ''}" aria-pressed="${r === 'ja'}" data-action="react" data-id="${a.id}" data-v="ja">${icon('check')}Aanwezig</button>
    <button class="${r === 'nee' ? 'on nee' : ''}" aria-pressed="${r === 'nee'}" data-action="react" data-id="${a.id}" data-v="nee">${icon('x')}Afwezig</button></div>${view ? viewBtn(a) : ''}`;
}
// Wie hoort in de aanwezigheidslijst: spelers en spelercoaches (coaches niet, besluit §16 punt 1).
function counts(c, a) {
  const ps = players(c);
  const ja = ps.filter((m) => a.reacties[m.username] === 'ja'), nee = ps.filter((m) => a.reacties[m.username] === 'nee');
  return { ja, nee, geen: ps.filter((m) => !a.reacties[m.username]), totaal: ps.length };
}
const countLine = (n) => `<span class="cnt"><b class="blue">${n.ja.length}</b> aanwezig · <b class="red">${n.nee.length}</b> afwezig · <b>${n.geen.length}</b> geen reactie</span>`;

// ═════════ WEDSTRIJDEN ═════════
function hubWedstrijden(c) {
  const next = S.nextMatch(c.D), last = S.lastMatch(c.D), rec = S.record(c.D);
  const p = [];
  if (next) {
    const dagen = daysBetween(c.D.vandaag, next.datum);
    p.push(panel({ href: `wedstrijd/${next.id}`, title: 'Volgende wedstrijd', wide: true, more: 'Wedstrijdkaart', body: `
      <div class="score"><span class="team${next.odcThuis ? ' odc' : ''}">${esc(teamShort(next.thuis))}</span><span class="vs">${esc(next.tijd ?? '–')}</span><span class="team${next.odcThuis ? '' : ' odc'}">${esc(teamShort(next.uit))}</span></div>
      <p class="center m0 small"><b>${esc(dLong(next.datum))}</b> · ${dagen === 0 ? 'vandaag' : `over ${plural(dagen, 'dag', 'dagen')}`}</p>
      <div class="facts">
        <span>${icon('pin')}${esc([next.locatie.naam ?? 'Locatie volgt', next.locatie.plaats?.replace(POSTCODE, '')].filter(Boolean).join(', '))}</span>
        <span>${icon('check')}Jij: ${statusBadge(myReaction(c, next))}</span>
        ${lastVsLine(c, next)}
        ${next.rijders.length ? `<span>${icon('car')}Rijden: ${next.rijders.map((k) => esc(sn(c, k))).join(', ')}</span>` : ''}
      </div>` }));
  }
  if (last) {
    p.push(panel({ href: `wedstrijd/${last.id}`, title: 'Laatste uitslag', more: 'Wedstrijdkaart', body: `
      <div class="score"><span class="team${last.odcThuis ? ' odc' : ''}">${esc(teamShort(last.thuis))}</span><span class="res num">${last.odcThuis ? last.voor : last.tegen}-${last.odcThuis ? last.tegen : last.voor}</span><span class="team${last.odcThuis ? '' : ' odc'}">${esc(teamShort(last.uit))}</span></div>
      <p class="center m0 small muted">${esc(dShort(last.datum))} · ${formChips([S.result(last)])}</p>
      <p class="m0 small"><b>Doelpunten:</b> ${last.goals.length ? esc(scorers(c, last)) : 'geen'}</p>
      ${last.motm.winnaars.length ? `<p class="m0 small"><b>Man of the Match:</b> ${esc(last.motm.winnaars.map((k) => sn(c, k)).join(', '))}</p>` : ''}` }));
  }
  const recent = S.played(c.D).slice(-4).reverse();
  p.push(panel({ href: 'wedstrijden/programma', title: 'Programma en uitslagen', more: 'Alles', body: `
    <div class="between"><span class="small muted">Vorm (laatste 5)</span>${formChips(rec.vorm.slice(-5))}</div>
    ${next || recent.length ? `<div class="list flat">${[...(next ? [next] : []), ...recent].map((w) => matchRow(w)).join('')}</div>` : '<p class="muted m0">Nog geen wedstrijden.</p>'}` }));
  if (next?.gepubliceerd) {
    p.push(panel({ href: `wedstrijd/${next.id}/opstelling`, title: 'Opstelling', more: 'Volledig', body: `
      <p class="m0 small muted">Tegen ${esc(teamShort(next.tegenstander))} · 4-3-3</p>${pitch(c, next.basis, { small: true, gn: c.lu.team[next.id]?.gasten ?? {} })}` }));
  }
  return page(c, { sec: 'wedstrijden', active: 'wedstrijden', title: 'Wedstrijden', body: `<div class="panels">${p.join('')}</div>` });
}

function listProgramma(c) {
  const f = c.ui.prog ?? 'alle';
  const ws = c.D.wedstrijden.filter((w) => f === 'alle' || (f === 'programma' ? w.status !== 'gespeeld' : f === 'uitslagen' ? w.status === 'gespeeld' : S.where(w) === f));
  const byMonth = (list) => { const g = new Map(); for (const w of list) { const k = w.datum.slice(0, 7); if (!g.has(k)) g.set(k, []); g.get(k).push(w); } return [...g]; };
  const months = (list) => byMonth(list).map(([k, l]) => `<h3 class="list-title small">${esc(dMonth(`${k}-01`))}</h3><div class="list">${l.map((w) => matchRow(w, 'a')).join('')}</div>`).join('');
  const todo = ws.filter((w) => w.status !== 'gespeeld'), done = ws.filter((w) => w.status === 'gespeeld').reverse();
  const body = `${chips('prog', f, [['alle', 'Alles'], ['programma', 'Programma'], ['uitslagen', 'Uitslagen'], ['thuis', 'Thuis'], ['uit', 'Uit']])}
    ${ws.length ? `${todo.length ? `${h2('Programma')}${months(todo)}` : ''}${done.length ? `${h2('Uitslagen', ' <span class="muted small">nieuwste eerst</span>')}${months(done)}` : ''}` : empty('Geen wedstrijden met dit filter.')}
    <p class="muted small">${plural(S.played(c.D).length, 'wedstrijd', 'wedstrijden')} gespeeld · ${plural(c.D.wedstrijden.filter((w) => w.status !== 'gespeeld' && !w.afgelast).length, 'wedstrijd', 'wedstrijden')} te spelen.</p>
    ${editBar(c, `<button class="btn primary sm" data-action="match-new">${icon('plus')}Wedstrijd toevoegen</button>`)}
    ${c.canEdit ? '<p class="muted small">Verplaatsen of afgelasten doe je op de wedstrijdkaart. Ook al gespeelde wedstrijden van dit seizoen kun je toevoegen.</p>' : ''}`;
  return page(c, { sec: 'wedstrijden', active: 'wedstrijden/programma', title: 'Programma en uitslagen', back: 'wedstrijden', body });
}

const MATCH_TABS = [['', 'Overzicht'], ['opstelling', 'Opstelling'], ['verloop', 'Verloop'], ['stemming', 'MotM'], ['aanwezig', 'Aanwezig']];
// Ruststand in thuis-uit volgorde, zoals de uitslag.
const rustScore = (w) => (w.odcThuis ? `${w.rust.voor}-${w.rust.tegen}` : `${w.rust.tegen}-${w.rust.voor}`);
function matchCard(c, id, tab = '') {
  const w = c.D.wedstrijden.find((x) => x.id === id);
  if (!w) return null;
  const gespeeld = w.status === 'gespeeld';
  const band = `<div class="score band">
      <span class="team">${esc(w.thuis)}</span>
      ${gespeeld ? `<span class="res num">${w.odcThuis ? w.voor : w.tegen} - ${w.odcThuis ? w.tegen : w.voor}</span>` : `<span class="vs num">${esc(w.tijd ?? '–')}</span>`}
      <span class="team">${esc(w.uit)}</span></div>
    <p class="band-sub">${esc(dLong(w.datum))}${w.ronde ? ` · ronde ${w.ronde}` : ''} · ${gespeeld ? `${esc(RES_LABEL[S.result(w)])}${w.rust ? ` · rust ${rustScore(w)}` : ''}` : w.afgelast ? 'afgelast' : 'nog te spelen'}</p>`;
  const name = (k) => (k === 'eigen' ? 'Eigen doelpunt tegenstander' : nm(c, k));
  const hTxt = (x) => (x.helft ? `${x.helft}e helft` : '');
  let body = '';
  if (tab === '') {
    const loc = w.locatie, adres = [loc.adres, loc.plaats].filter(Boolean).join(', ');
    const route = loc.naam ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([loc.naam, adres].filter(Boolean).join(', '))}` : null;
    body = `${w.afgelast ? `<div class="card between"><b>Deze wedstrijd is afgelast.</b>${badge('red', 'Afgelast')}</div>` : gespeeld ? '' : `<div class="card">${h2('Jouw aanwezigheid')}${reactButtons(c, w)}</div>`}
      <div class="card info">
        <div><span>Datum</span><b>${esc(dLong(w.datum))}</b></div>
        <div><span>Aftrap</span><b>${esc(w.tijd ?? (gespeeld ? 'niet bekend' : 'volgt'))}</b></div>
        <div><span>Locatie</span><b>${esc(loc.naam ?? 'volgt')}${adres ? `<br><span class="muted small">${esc(adres)}${loc.veld ? ` · ${esc(loc.veld)}` : ''}</span>` : ''}</b></div>
        ${w.nr ? `<div><span>Wedstrijdnr.</span><b class="num">${w.nr}</b></div>` : ''}
        ${route ? `<a class="btn ghost sm" href="${route}" target="_blank" rel="noopener noreferrer">${icon('ext')}Route</a>` : ''}
      </div>
      ${gespeeld ? `${h2('Doelpunten')}${w.goals.length ? `<div class="list">${w.goals.map((g) => `<div class="row static"><span class="min num">${g.min == null ? '' : `${g.min}'`}</span>${icon('ball')}
          <span class="grow"><span class="name">${esc(name(g.door))}</span>${g.assist || g.helft ? `<span class="muted small">${[hTxt(g), g.assist && `assist ${esc(nm(c, g.assist))}`].filter(Boolean).join(' · ')}</span>` : ''}</span></div>`).join('')}</div>` : empty('Geen doelpunten.')}
        ${w.kaarten?.length ? `${h2('Kaarten')}<div class="list">${w.kaarten.map((k) => `<div class="row static">${cardChip(k.kleur)}<span class="grow name">${esc(name(k.speler))}</span><span class="muted small">${[k.kleur === 'geel' ? 'Geel' : 'Rood', hTxt(k)].filter(Boolean).join(' · ')}</span></div>`).join('')}</div>` : ''}
        ${w.motm.winnaars.length ? h2('Man of the Match') : ''}<div class="list">${w.motm.winnaars.map((k) => `<div class="row static">${av(c, k)}<span class="grow name">${esc(nm(c, k))}</span>${icon('star')}</div>`).join('')}</div>` : ''}
      ${w.rijders.length ? `${h2('Rijden')}<div class="list">${w.rijders.map((k) => `<div class="row static">${av(c, k)}<span class="grow name">${esc(nm(c, k))}</span>${k === c.meKey ? badge('blue', 'Jij') : ''}</div>`).join('')}</div>` : ''}
      ${editBar(c, `${w.datum <= c.today && !w.afgelast ? `<button class="btn primary sm" data-action="result-open" data-id="${w.id}">${icon('edit')}${gespeeld ? 'Uitslag wijzigen' : 'Uitslag invullen'}</button>` : ''}
        ${gespeeld ? `<button class="btn ghost sm" data-action="spel-open" data-id="${w.id}">${icon('target')}Fantasy en ODCorito${w.spel ? ` ${badge('red', 'aangepast')}` : ''}</button>` : ''}
        ${w.odcThuis ? '' : `<button class="btn ghost sm" data-action="drivers-open" data-id="${w.id}">${icon('car')}Rijders kiezen</button>`}
        ${w.start ? `<button class="btn ghost sm" data-action="match-edit" data-id="${w.id}">${icon('edit')}Wijzigen of verplaatsen</button>
        ${gespeeld ? '' : `<button class="btn ghost sm" data-action="match-cancel" data-id="${w.id}">${w.afgelast ? 'Toch laten doorgaan' : 'Afgelasten'}</button>`}` : ''}`)}`;
  } else if (tab === 'opstelling') {
    body = cardLineup(c, w);
  } else if (tab === 'verloop') {
    // Per helft (Rob 2026-12-15): doelpunten en kaarten hebben een helft maar geen minuut. Wissels (nog niet gebouwd) wel een minuut.
    const inH = (h) => [...w.wissels.filter((s) => (h === 1 ? s.min <= 45 : s.min > 45)).sort((a, b) => a.min - b.min).map((s) => ({ min: s.min, t: 'w', s })),
      ...w.goals.filter((g) => g.helft === h).map((g) => ({ t: 'g', g })), ...(w.kaarten ?? []).filter((k) => k.helft === h).map((k) => ({ t: 'c', k }))];
    const eind = `${w.odcThuis ? w.voor : w.tegen}-${w.odcThuis ? w.tegen : w.voor}`;
    const zonder = w.goals.some((g) => !g.helft) || (w.kaarten ?? []).some((k) => !k.helft);
    body = !gespeeld ? empty('Het verloop staat hier tijdens en na de wedstrijd.', 'clock')
      : `<div class="list timeline-list">${[{ min: 0, t: 'k', label: 'Aftrap' }, ...inH(1), { min: 45, t: 'k', label: w.rust ? `Rust · ${rustScore(w)}` : 'Rust' }, ...inH(2), { min: 90, t: 'k', label: `Einde · ${eind}` }]
        .map((e) => { const min = `<span class="min num">${e.min == null ? '' : `${e.min}'`}</span>`;
          return e.t === 'k' ? `<div class="row static mark">${min}<span class="grow"><b>${esc(e.label)}</b></span></div>`
            : e.t === 'w' ? `<div class="row static">${min}${icon('swap')}<span class="grow"><span class="name"><span class="in">▲</span> ${esc(nm(c, e.s.in))}</span><span class="muted small"><span class="out">▼</span> ${esc(nm(c, e.s.uit))}</span></span></div>`
              : e.t === 'c' ? `<div class="row static">${min}${cardChip(e.k.kleur)}<span class="grow"><span class="name">${esc(name(e.k.speler))}</span><span class="muted small">${e.k.kleur === 'geel' ? 'Gele kaart' : 'Rode kaart'}</span></span></div>`
                : `<div class="row static">${min}${icon('ball')}<span class="grow"><span class="name">${esc(name(e.g.door))}</span>${e.g.assist ? `<span class="muted small">assist ${esc(nm(c, e.g.assist))}</span>` : ''}</span></div>`; }).join('')}</div>
        ${zonder ? '<p class="muted small">Doelpunten en kaarten zonder helft (ingevuld voordat er per helft werd geregistreerd) staan niet op de tijdlijn; je ziet ze bij Overzicht.</p>' : ''}`;
  } else if (tab === 'stemming') {
    const m = w.motm, open = m.sluit > Date.now();
    if (!gespeeld) body = empty('Stemmen opent als de uitslag is ingevuld en duurt 48 uur.', 'star');
    else if (!m.sluit) body = empty('Voor deze wedstrijd is er geen stemming.', 'star');
    else if (!open && !m.vast) body = empty('Het stemmen is gesloten. Open de app opnieuw om te zien wie Man of the Match is.', 'star');
    else if (!open) body = m.winnaars.length ? `${h2('Man of the Match')}<div class="list">${m.winnaars.map((k) => `<div class="row static">${av(c, k)}<span class="grow name">${esc(nm(c, k))}</span>${icon('star')}</div>`).join('')}</div>`
      : empty('Er is niet gestemd.', 'star');
    else if (m.keuze && c.motmEdit !== w.id) body = `<div class="card">${h2('Je hebt gekozen voor')}<div class="list"><div class="row static">${av(c, m.keuze)}<span class="grow name">${esc(nm(c, m.keuze))}</span>${icon('star')}</div></div>
        <button class="btn ghost block" data-action="motm-change" data-id="${w.id}">Keuze wijzigen</button></div>
      <p class="muted small">Stemmen kan tot ${esc(dShort(m.sluitDatum))} ${esc(m.sluitTijd)}. Daarna hoort iedereen wie het is geworden.</p>`;
    else body = `<p class="muted small">Kies de Man of the Match. Stemmen kan tot ${esc(dShort(m.sluitDatum))} ${esc(m.sluitTijd)}; niemand ziet tussenstanden.</p>
      <div class="list">${players(c).map((p) => `<button class="row" data-action="motm-vote" data-id="${w.id}" data-m="${p.id}">${c.avatar(p, 'sm')}<span class="grow name">${esc(fullName(p))}</span></button>`).join('')}</div>
      ${m.keuze ? `<button class="btn link block" data-action="motm-change" data-id="">Toch niet wijzigen</button>` : ''}`;
  } else if (tab === 'aanwezig') {
    const n = counts(c, w);
    body = `${gespeeld || w.afgelast ? '' : `<div class="card">${h2('Jouw aanwezigheid')}${reactButtons(c, w, { view: false })}<p class="muted small m0">Wijzigen kan tot de aftrap.</p></div>`}
      ${kpis([[n.ja.length, 'Aanwezig', 'blue'], [n.nee.length, 'Afwezig', 'red'], [n.geen.length, 'Geen reactie']], 3)}
      ${[['Aanwezig', n.ja], ['Afwezig', n.nee], ['Geen reactie', n.geen]].map(([t, list]) => (list.length ? `${h2(t, ` <span class="muted">(${list.length})</span>`)}<div class="list">${list.map((m) => `<div class="row static">${c.avatar(m, 'sm')}<span class="grow name">${esc(fullName(m))}</span></div>`).join('')}</div>` : '')).join('')}`;
  } else return null;
  return page(c, { sec: 'wedstrijden', active: 'wedstrijden/programma', hide: 'opstelling', title: `${w.odcThuis ? 'Thuis' : 'Uit'} tegen ${teamShort(w.tegenstander)}`, kicker: 'Wedstrijdkaart', back: 'wedstrijden/programma', band,
    body: `${tabs(`wedstrijd/${w.id}`, tab, MATCH_TABS)}${body}` });
}

// ═════════ STATISTIEKEN ═════════
function rankRows(c, ranked, extra = () => []) {
  return ranked.filter(known(c)).map((r) => ({ hl: r.key === c.meKey, cells: [[rk(r.rank), 'rkc'], [who(c, r.key), 'wide'], [r.n, 'n b'], ...extra(r)] }));
}
const top3 = (c, ranked, unit) => (ranked.length ? `<ol class="top3">${ranked.filter(known(c)).slice(0, 3).map((r) => `<li>${rk(r.rank)}${av(c, r.key)}<span class="grow ell">${esc(nm(c, r.key))}</span><b class="num">${r.n}</b><span class="muted small">${unit}</span></li>`).join('')}</ol>` : '<p class="muted m0">Nog niets ingevuld.</p>');

function compactStand(c, rows = S.standings(c.D)) {
  return tbl([['#', 'n'], ['Team', 'wide'], ['G', 'n'], ['DS', 'n'], ['P', 'n']],
    rows.map((t) => ({ hl: t.team === c.D.odc, cells: [[t.pos, 'n'], [esc(teamShort(t.team)), 'wide ell'], [t.g, 'n'], [t.dv - t.dt > 0 ? `+${t.dv - t.dt}` : t.dv - t.dt, 'n'], [t.p, 'n b']] })));
}

function hubStatistieken(c) {
  const rec = S.record(c.D), me = S.playerStats(c.D, c.meKey);
  const odc = S.standings(c.D).find((t) => t.team === c.D.odc), bij = S.standDate(c.D);
  const lastW = S.lastMatch(c.D);
  const p = [
    panel({ href: 'competitie', title: 'Competitiestand', wide: true, more: 'Volledige stand', body: `${compactStand(c)}<p class="muted small m0">ODC staat ${odc.pos}e met ${plural(odc.p, 'punt', 'punten')}${bij ? ` · t/m ${esc(dShort(bij))}` : ''}</p>` }),
    panel({ href: 'topscorers', title: 'Topscorers', red: true, more: 'Ranglijst', body: top3(c, S.ranking(S.goalCounts(c.D)), 'goals') }),
    panel({ href: 'assists', title: 'Assists', more: 'Ranglijst', body: top3(c, S.ranking(S.assistCounts(c.D)), 'assists') }),
    panel({ href: 'kaarten', title: 'Kaarten', more: 'Ranglijst', body: cardTop3(c) }),
    panel({ href: 'motm', title: 'Man of the Match', red: true, more: 'Ranglijst', body: `${top3(c, S.ranking(S.motmCounts(c.D)), '×')}
      ${lastW?.motm.winnaars.length ? `<p class="m0 small"><b>Laatste:</b> ${esc(lastW.motm.winnaars.map((k) => nm(c, k)).join(', '))} <span class="muted">(${esc(teamShort(lastW.tegenstander))})</span></p>` : ''}` }),
    panel({ href: 'seizoen', title: 'Seizoen in cijfers', more: 'Seizoensoverzicht', body: `${kpis([[rec.g, 'Gespeeld'], [rec.w, 'Winst', 'blue'], [rec.gl, 'Gelijk'], [rec.v, 'Verlies', 'red']])}
      <div class="between"><span class="small muted">Doelsaldo <b class="num">${rec.dv}-${rec.dt}</b></span>${formChips(rec.vorm.slice(-5))}</div>` }),
    panel({ href: 'seizoen/jezelf', title: 'Jouw seizoen', more: 'Jouw cijfers', body: kpis([[me.selecties, 'Wedstr.'], [me.goals, ev(me.goals, 'Goal', 'Goals'), 'red'], [me.assists, ev(me.assists, 'Assist', 'Assists'), 'blue'], [me.motm, 'MotM']]) }),
  ];
  return page(c, { sec: 'statistieken', active: 'statistieken', title: 'Statistieken', body: `<div class="panels">${p.join('')}</div>` });
}

function pageCompetitie(c, tab = '') {
  if (tab !== '' && tab !== 'resultaten') return null;
  const st = S.standings(c.D), bij = S.standDate(c.D);
  const head = `<p class="muted small">${esc(c.D.competitie.naam)}${bij ? ` · uitslagen t/m ${esc(dLong(bij))}` : ''}</p>
    ${tabs('competitie', tab, [['', 'Stand'], ['resultaten', 'Overige resultaten']])}`;
  if (tab === 'resultaten') return page(c, { sec: 'statistieken', active: 'competitie', title: 'Competitie', back: 'statistieken', body: `${head}${leagueList(c)}` });
  const table = tbl([['#', 'n'], ['Team', 'wide'], ['G', 'n'], ['W', 'n'], ['G', 'n'], ['V', 'n'], ['DV', 'n'], ['DT', 'n'], ['DS', 'n'], ['P', 'n']],
    st.map((t) => ({ hl: t.team === c.D.odc, cells: [[t.pos, 'n'], [esc(teamShort(t.team)), 'wide ell'], [t.g, 'n'], [t.w, 'n'], [t.gl, 'n'], [t.v, 'n'], [t.dv, 'n'], [t.dt, 'n'], [t.dv - t.dt > 0 ? `+${t.dv - t.dt}` : t.dv - t.dt, 'n'], [t.p, 'n b']] })));
  const opp = st.filter((t) => t.team !== c.D.odc).map((t) => {
    const ws = S.played(c.D).filter((w) => w.tegenstander.trim().toLowerCase() === t.team.toLowerCase());
    return { cells: [[esc(teamShort(t.team)), 'wide ell'], [ws.map((w) => `<span class="nowrap">${w.odcThuis ? 'T' : 'U'} <b class="num">${w.voor}-${w.tegen}</b> ${formChips([S.result(w)])}</span>`).join(' ') || '<span class="muted">nog niet</span>', '']] };
  });
  const body = `${head}
    ${table}
    <p class="muted small">G gespeeld · W winst · G gelijk · V verlies · DV/DT doelpunten voor/tegen · DS doelsaldo · P punten</p>
    <a class="btn ghost block" href="${esc(c.D.competitie.url)}" target="_blank" rel="noopener noreferrer">${icon('ext')}Officiële stand op Voetbal.nl</a>
    ${opp.length ? `${h2('Onze resultaten per tegenstander')}${tbl([['Tegenstander', 'wide'], ['Uitslagen (ODC eerst)', '']], opp)}` : ''}
    <p class="muted small">De stand rekent de app zelf uit: met de uitslagen van ODC (op de wedstrijdkaart) en die bij Overige resultaten. Er is geen koppeling met Voetbal.nl.</p>`;
  return page(c, { sec: 'statistieken', active: 'competitie', title: 'Competitie', back: 'statistieken', body });
}

// Overige resultaten: alle wedstrijden in de competitie. Die van ODC (uit het programma, naar de wedstrijdkaart) en de rest (de coach vult ze in).
// Eerst wat nog geen uitslag heeft (eerstvolgende eerst), daarna de uitslagen (nieuwste eerst; keuze Rob 2026-12-08).
function leagueList(c) {
  const odc = c.D.wedstrijden.filter((w) => !w.afgelast).map((w) => ({ id: w.id, odc: true, datum: w.datum, tijd: w.tijd, thuis: w.thuis, uit: w.uit,
    voor: w.status === 'gespeeld' ? (w.odcThuis ? w.voor : w.tegen) : null, tegen: w.status === 'gespeeld' ? (w.odcThuis ? w.tegen : w.voor) : null }));
  const all = [...odc, ...(c.D.overige ?? [])];
  const byDate = (a, b) => a.datum.localeCompare(b.datum) || (a.tijd ?? '').localeCompare(b.tijd ?? '');
  const open = all.filter((m) => m.voor == null).sort(byDate), done = all.filter((m) => m.voor != null).sort(byDate).reverse();
  const row = (m) => {
    const tag = m.odc ? 'a' : c.canEdit ? 'button' : 'div';
    const attr = m.odc ? ` href="#/wedstrijd/${esc(m.id)}"` : c.canEdit ? ` type="button" data-action="league-edit" data-id="${esc(m.id)}"` : '';
    const team = (n) => `<span${n === c.D.odc ? ' class="b"' : ''}>${esc(teamShort(n))}</span>`;
    return `<${tag} class="row${tag === 'div' ? ' static' : ''}"${attr}>
      <span class="dateblk${m.voor == null ? ' next' : ''}"><b>${dDay(m.datum)}</b><span>${esc(dMon(m.datum))}</span></span>
      <span class="grow"><span class="name wrap">${team(m.thuis)} – ${team(m.uit)}</span>${m.odc ? '<span class="muted small">ODC · wedstrijdkaart</span>' : ''}</span>
      ${m.voor != null ? `<span class="score-sm num">${m.voor}-${m.tegen}</span>` : `<span class="badge blue">${esc(m.tijd ?? (m.datum < c.today ? 'geen uitslag' : 'tijd volgt'))}</span>`}</${tag}>`;
  };
  return `${editBar(c, `<button class="btn primary sm" data-action="league-new">${icon('plus')}Wedstrijd toevoegen</button>`)}
    ${all.length ? '' : empty('Nog geen wedstrijden in de competitie.', 'calendar')}
    ${open.length ? `${h2('Nog te spelen')}<div class="list">${open.map(row).join('')}</div>` : ''}
    ${done.length ? `${h2('Uitslagen', ' <span class="muted small">nieuwste eerst</span>')}<div class="list">${done.map(row).join('')}</div>` : ''}
    <p class="muted small">${c.canEdit ? 'Tik op een wedstrijd om de uitslag in te vullen of hem te wijzigen. ' : ''}Wedstrijden van ODC staan in het programma; de uitslag daarvan vul je in op de wedstrijdkaart.</p>`;
}

// Los + en − per speler, voor als er bij de uitslag iets misging (in principe gaat alles via de uitslag).
function correctBlock(c, kind, ranked) {
  const n = new Map(ranked.map((r) => [r.key, r.n]));
  const rows = players(c).map((m) => {
    const k = m.username, v = n.get(k) ?? 0, label = kind === 'goals' ? 'goal' : 'assist';
    return `<div class="row static">${c.avatar(m, 'sm')}<span class="grow name ell">${esc(fullName(m))}</span>
      <span class="stepper"><button class="btn ghost sm" data-action="stat-adj" data-key="${esc(k)}" data-kind="${kind}" data-d="-1" aria-label="${label} eraf bij ${esc(fullName(m))}"${v ? '' : ' disabled'}>−</button>
      <b class="num">${v}</b><button class="btn ghost sm" data-action="stat-adj" data-key="${esc(k)}" data-kind="${kind}" data-d="1" aria-label="${label} erbij bij ${esc(fullName(m))}">+</button></span></div>`;
  }).join('');
  // open/dicht via ui, zodat het blok open blijft na elke + of −
  const open = c.ui[`corr_${kind}`] === '1';
  return `<div class="coachbar"><span class="kicker-dark">Coach</span>
    <button class="btn ghost sm" data-action="ui" data-k="corr_${kind}" data-v="${open ? '0' : '1'}" aria-expanded="${open}">${open ? 'Corrigeren sluiten' : 'Corrigeren'}</button>
    ${open ? `<p class="muted small m0">Goals en assists komen uit de uitslagen. Klopt er iets niet, corrigeer het hier per speler.</p><div class="list">${rows}</div>` : ''}</div>`;
}

function pageRanking(c, kind) {
  const f = c.ui[`rf_${kind}`] ?? 'alle';
  const counts = kind === 'topscorers' ? S.goalCounts(c.D, f) : S.assistCounts(c.D, f);
  const ranked = S.ranking(counts);
  const sel = (k) => S.played(c.D).filter((w) => (f === 'alle' || S.where(w) === f) && w.selectie.includes(k)).length;
  const gastN = S.played(c.D).filter((w) => f === 'alle' || S.where(w) === f).flatMap((w) => w.goals).filter((g) => S.isGast(kind === 'topscorers' ? g.door : g.assist)).length;
  const label = kind === 'topscorers' ? 'Goals' : 'Assists';
  const body = `${chips(`rf_${kind}`, f, [['alle', 'Alles'], ['thuis', 'Thuis'], ['uit', 'Uit']])}
    ${ranked.length ? tbl([['#', 'n'], ['Speler', 'wide'], [label, 'n'], ['Wed.', 'n'], ['Gem.', 'n']],
      rankRows(c, ranked, (r) => [[sel(r.key), 'n'], [(r.n / Math.max(1, sel(r.key))).toFixed(2).replace('.', ','), 'n muted']])) : empty('Nog niets ingevuld.')}
    ${c.canEdit ? correctBlock(c, kind === 'topscorers' ? 'goals' : 'assists', S.ranking(kind === 'topscorers' ? S.goalCounts(c.D) : S.assistCounts(c.D))) : ''}
    <p class="muted small">Wed. = keer in de wedstrijdselectie · Gem. = per wedstrijd. ${kind === 'topscorers' ? `Eigen doelpunten van de tegenstander (${S.ownGoals(c.D)})${gastN ? ` en doelpunten van gastplekken (${gastN})` : ''} tellen niet mee.` : gastN ? `Assists van gastplekken (${gastN}) tellen niet mee.` : ''}</p>`;
  return page(c, { sec: 'statistieken', active: kind, title: kind === 'topscorers' ? 'Topscorers' : 'Assists', back: 'statistieken', body });
}

// Kaarten: geel en rood per speler, ingevuld bij de uitslag.
const cardChip = (kleur) => `<span class="kc ${kleur}" aria-hidden="true"></span>`;
const cardCells = (r) => `<span class="nowrap">${cardChip('geel')}<b class="num">${r.geel}</b></span> <span class="nowrap">${cardChip('rood')}<b class="num">${r.rood}</b></span>`;
function cardTop3(c) {
  const rows = S.cardRanking(c.D).filter(known(c)).slice(0, 3);
  return rows.length ? `<ol class="top3">${rows.map((r) => `<li>${rk(r.rank)}${av(c, r.key)}<span class="grow ell">${esc(nm(c, r.key))}</span>${cardCells(r)}</li>`).join('')}</ol>` : '<p class="muted m0">Nog geen kaarten.</p>';
}
// Kaarten corrigeren met + en − per speler (geen boete erbij; die gaat alleen via de uitslag).
function correctCards(c, rows) {
  const n = new Map(rows.map((r) => [r.key, r]));
  const step = (m, kleur, v) => `<span class="stepper">${cardChip(kleur)}<button class="btn ghost sm" data-action="stat-adj" data-key="${esc(m.username)}" data-kind="${kleur}" data-d="-1" aria-label="${kleur === 'geel' ? 'gele' : 'rode'} kaart eraf bij ${esc(fullName(m))}"${v ? '' : ' disabled'}>−</button>
    <b class="num">${v}</b><button class="btn ghost sm" data-action="stat-adj" data-key="${esc(m.username)}" data-kind="${kleur}" data-d="1" aria-label="${kleur === 'geel' ? 'gele' : 'rode'} kaart erbij bij ${esc(fullName(m))}">+</button></span>`;
  const open = c.ui.corr_kaarten === '1';
  return `<div class="coachbar"><span class="kicker-dark">Coach</span>
    <button class="btn ghost sm" data-action="ui" data-k="corr_kaarten" data-v="${open ? '0' : '1'}" aria-expanded="${open}">${open ? 'Corrigeren sluiten' : 'Corrigeren'}</button>
    ${open ? `<p class="muted small m0">Kaarten komen uit de uitslagen. Klopt er iets niet, of zijn er kaarten van vóór de app, corrigeer het hier. Een correctie geeft geen boete.</p>
      <div class="list">${players(c).map((m) => `<div class="row static card-corr">${c.avatar(m, 'sm')}<span class="grow name ell">${esc(fullName(m))}</span>
        ${step(m, 'geel', n.get(m.username)?.geel ?? 0)}${step(m, 'rood', n.get(m.username)?.rood ?? 0)}</div>`).join('')}</div>` : ''}</div>`;
}

function pageKaarten(c) {
  const rows = S.cardRanking(c.D).filter(known(c));
  const tot = rows.reduce((t, r) => ({ geel: t.geel + r.geel, rood: t.rood + r.rood }), { geel: 0, rood: 0 });
  const body = `${kpis([[tot.geel, 'Geel'], [tot.rood, 'Rood', 'red']], 2)}
    ${rows.length ? tbl([['#', 'n'], ['Speler', 'wide'], [`${cardChip('geel')}<span class="sr-only">Geel</span>`, 'n'], [`${cardChip('rood')}<span class="sr-only">Rood</span>`, 'n']],
      rows.map((r) => ({ hl: r.key === c.meKey, cells: [[rk(r.rank), 'rkc'], [who(c, r.key), 'wide'], [r.geel, 'n b'], [r.rood, 'n b red']] }))) : empty('Nog geen kaarten.', 'shield')}
    <p class="muted small">Kaarten worden ingevuld bij de uitslag op de wedstrijdkaart. Meeste kaarten bovenaan, bij gelijk aantal de meeste rode. Gastplekken tellen niet mee. Een kaart geeft automatisch de boete Geel of Rood in de boetepot.</p>
    ${c.canEdit ? correctCards(c, rows) : ''}`;
  return page(c, { sec: 'statistieken', active: 'kaarten', title: 'Kaarten', back: 'statistieken', body });
}

function pageMotm(c) {
  const ranked = S.ranking(S.motmCounts(c.D));
  const per = S.played(c.D).filter((w) => w.motm.winnaars.length).reverse().map((w) => `<div class="row static"><span class="dateblk"><b>${dDay(w.datum)}</b><span>${esc(dMon(w.datum))}</span></span>
    <span class="grow"><span class="name">${esc(w.motm.winnaars.map((k) => nm(c, k)).join(', '))}</span><span class="muted small">${w.odcThuis ? 'thuis' : 'uit'} tegen ${esc(teamShort(w.tegenstander))}</span></span>
    ${formChips([S.result(w)])}</div>`).join('');
  const body = `${h2('Seizoensstand')}${ranked.length ? tbl([['#', 'n'], ['Speler', 'wide'], ['×', 'n']], rankRows(c, ranked)) : empty('Nog geen winnaars.', 'star')}
    ${per ? `${h2('Per wedstrijd')}<div class="list">${per}</div>` : ''}
    <p class="muted small">Na elke uitslag stemt het team 48 uur lang op een speler of spelercoach. Je mag op jezelf stemmen.</p>`;
  return page(c, { sec: 'statistieken', active: 'motm', title: 'Man of the Match', back: 'statistieken', body });
}

// Cijfers van één speler: gebruikt door Seizoen › Jezelf en de spelerskaart.
function playerBlock(c, key) {
  const m = mem(c, key);
  if (m?.role === 'coach' || m?.role === 'trainer') return empty('Coaches en trainers doen niet mee in de statistieken.', 'people');
  const s = S.playerStats(c.D, key);
  const recent = S.played(c.D).filter((w) => w.selectie.includes(key)).slice(-6).reverse();
  return `${kpis([[s.selecties, 'Wedstr.'], [s.basis, 'Basis'], [s.invaller, 'Invaller'], [s.minuten, 'Minuten'],
      [s.goals, ev(s.goals, 'Goal', 'Goals'), 'red'], [s.assists, ev(s.assists, 'Assist', 'Assists'), 'blue'], [s.motm, 'MotM', 'red'], [s.kratjes, ev(s.kratjes, 'Kratje', 'Kratjes'), 'blue']])}
    ${h2('Aanwezigheid')}
    <div class="card bars">
      <div><span>Trainingen</span><progress class="bar" max="${s.training.totaal}" value="${s.training.ja}"></progress><b class="num">${s.training.ja}/${s.training.totaal}</b></div>
      <div><span>Wedstrijden</span><progress class="bar" max="${s.wedstrijd.totaal}" value="${s.wedstrijd.ja}"></progress><b class="num">${s.wedstrijd.ja}/${s.wedstrijd.totaal}</b></div>
    </div>
    ${h2('Kantine')}
    ${kpis([[s.boetes.aantal, ev(s.boetes.aantal, 'Boete', 'Boetes')], [euro(s.boetes.totaal), 'Boetepot', 'red'], [s.rijden, ev(s.rijden, 'Rit', 'Ritten')]], 3)}
    ${h2('Laatste wedstrijden')}
    ${recent.length ? tbl([['Datum', ''], ['Tegen', 'wide'], ['Rol', ''], ['Min', 'n'], ['G', 'n'], ['A', 'n']], recent.map((w) => ({ cells: [
      [esc(dShort(w.datum)), 'nowrap'], [`${esc(teamShort(w.tegenstander))} ${formChips([S.result(w)])}`, 'wide ell'],
      [Object.values(w.basis).includes(key) ? 'Basis' : S.minutes(w, key) ? 'Invaller' : 'Bank', ''], [S.minutes(w, key), 'n'],
      [w.goals.filter((g) => g.door === key).length || '–', 'n'], [w.goals.filter((g) => g.assist === key).length || '–', 'n']] }))) : empty('Nog geen wedstrijden gespeeld.', 'ball')}`;
}

function pageSeizoen(c, tab = '') {
  const rec = S.record(c.D);
  let body;
  if (tab === '') {
    const t = S.record(c.D, 'thuis'), u = S.record(c.D, 'uit'), r = S.records(c.D);
    const row = (l, x) => ({ cells: [[l, 'wide'], [x.g, 'n'], [x.w, 'n'], [x.gl, 'n'], [x.v, 'n'], [`${x.dv}-${x.dt}`, 'n'], [x.p, 'n b']] });
    body = `${kpis([[rec.g, 'Gespeeld'], [rec.w, 'Winst', 'blue'], [rec.gl, 'Gelijk'], [rec.v, 'Verlies', 'red'], [rec.dv, 'Voor', 'blue'], [rec.dt, 'Tegen', 'red'], [rec.ds > 0 ? `+${rec.ds}` : rec.ds, 'Saldo'], [rec.p, 'Punten']])}
      ${h2('Vorm (hele seizoen)')}<div class="card">${formChips(rec.vorm)}</div>
      ${h2('Thuis en uit')}${tbl([['', 'wide'], ['G', 'n'], ['W', 'n'], ['G', 'n'], ['V', 'n'], ['Dlp', 'n'], ['P', 'n']], [row('Thuis', t), row('Uit', u), { hl: true, ...row('Totaal', rec) }])}
      ${r ? `${h2('Records')}<div class="list">
        ${r.bigWin ? `<div class="row static">${icon('star')}<span class="grow"><span class="name">Grootste overwinning</span><span class="muted small">${r.bigWin.voor}-${r.bigWin.tegen} tegen ${esc(teamShort(r.bigWin.tegenstander))} · ${esc(dShort(r.bigWin.datum))}</span></span></div>` : ''}
        ${r.unbeaten ? `<div class="row static">${icon('chartbar')}<span class="grow"><span class="name">Langste reeks zonder verlies</span><span class="muted small">${plural(r.unbeaten, 'wedstrijd', 'wedstrijden')}, tot ${esc(dShort(r.unbeatenEnd.datum))}</span></span></div>` : ''}
        <div class="row static">${icon('ball')}<span class="grow"><span class="name">Meeste doelpunten in één wedstrijd</span><span class="muted small">${r.mostGoals.voor} tegen ${esc(teamShort(r.mostGoals.tegenstander))} · ${esc(dShort(r.mostGoals.datum))}</span></span></div>
      </div>` : empty('Nog geen gespeelde wedstrijden.', 'chartbar')}
      <p class="muted small">Alles wordt berekend uit de ingevoerde wedstrijden.</p>`;
  } else if (tab === 'spelers') {
    const sort = c.ui.sq ?? 'selecties';
    const rows = players(c).map((m) => ({ m, s: S.playerStats(c.D, m.username) })).sort((a, b) => b.s[sort] - a.s[sort] || fullName(a.m).localeCompare(fullName(b.m), 'nl'));
    body = `${chips('sq', sort, [['selecties', 'Wedstrijden'], ['minuten', 'Minuten'], ['goals', 'Goals'], ['assists', 'Assists'], ['motm', 'MotM']])}
      ${tbl([['Speler', 'wide'], ['Wed', 'n'], ['Min', 'n'], ['G', 'n'], ['A', 'n'], ['MotM', 'n']], rows.map(({ m, s }) => ({ hl: m.username === c.meKey, cells: [
        [`<span class="who">${c.avatar(m, 'sm')}<span class="ell">${esc(shortName(m, c.members))}</span></span>`, 'wide'], [s.selecties, `n${sort === 'selecties' ? ' b' : ''}`], [s.minuten, `n${sort === 'minuten' ? ' b' : ''}`],
        [s.goals, `n${sort === 'goals' ? ' b' : ''}`], [s.assists, `n${sort === 'assists' ? ' b' : ''}`], [s.motm, `n${sort === 'motm' ? ' b' : ''}`]] })))}
      <p class="muted small">Tik op een kolomknop om te sorteren.</p>`;
  } else if (tab === 'jezelf') {
    body = `<div class="card me-head">${c.avatar(c.me)}<div><b>${esc(fullName(c.me))}</b><div class="muted small">Jouw seizoen</div></div></div>${playerBlock(c, c.meKey)}`;
  } else return null;
  return page(c, { sec: 'statistieken', active: 'seizoen', title: 'Seizoensoverzicht', back: 'statistieken',
    body: `${tabs('seizoen', tab, [['', 'Team'], ['spelers', 'Spelers'], ['jezelf', 'Jezelf']])}${body}` });
}

// ═════════ AGENDA ═════════
const findAct = (c, id) => S.agenda(c.D).find((a) => a.id === id);
// Echte activiteiten (met start) gaan op de echte datum, voorbeeldwedstrijden op de vaste voorbeelddatum.
const dayRef = (c, a) => (a.start ? c.today : c.D.vandaag);
const upcoming = (c) => S.agenda(c.D).filter((a) => !a.afgelast && a.datum >= dayRef(c, a));
// Reageren en wijzigen kan tot het begin (de database controleert dat ook).
const isOpen = (c, a) => !a.afgelast && (a.start ? Date.now() < a.start : a.datum >= c.D.vandaag);
const actHref = (a) => (a.soort === 'wedstrijd' ? `wedstrijd/${a.id}/aanwezig` : `activiteit/${a.id}`);
const SOORT = { wedstrijd: 'Wedstrijd', training: 'Training', overig: 'Overig' };

function actRow(c, a, tag = 'div') {
  const n = counts(c, a);
  return `<${tag} class="row${tag === 'div' ? ' static' : ''}"${tag === 'a' ? ` href="#/${actHref(a)}"` : ''}>
    <span class="dateblk${a.soort === 'wedstrijd' ? ' next' : ''}"><b>${dDay(a.datum)}</b><span>${esc(dMon(a.datum))}</span></span>
    <span class="grow"><span class="name">${esc(a.titel)}</span><span class="muted small">${[a.titel === SOORT[a.soort] ? '' : SOORT[a.soort], a.tijd, a.locatie ?? 'locatie volgt'].filter(Boolean).map(esc).join(' · ')}</span>
      ${tag === 'a' && !a.afgelast ? `<span class="small">${countLine(n)}</span>` : ''}</span>
    ${a.afgelast ? badge('red', 'Afgelast') : statusBadge(myReaction(c, a))}</${tag}>`;
}

function hubAgenda(c) {
  const next = upcoming(c);
  const tr = next.find((a) => a.soort === 'training');
  const me = S.playerStats(c.D, c.meKey);
  const nextRide = c.D.wedstrijden.find((w) => w.status !== 'gespeeld' && w.rijders.length);
  const open = next.filter((a) => !myReaction(c, a)).length;
  const p = [];
  if (tr) {
    const n = counts(c, tr);
    p.push(panel({ href: `activiteit/${tr.id}`, title: 'Volgende training', wide: true, more: 'Aanwezigheid', body: `
      <div class="between"><div><b class="big">${esc(dLong(tr.datum))}</b><div class="muted small">${icon('pin')}${esc(tr.locatie ?? 'locatie volgt')}</div></div>${statusBadge(myReaction(c, tr))}</div>
      <progress class="bar" max="${n.totaal}" value="${n.ja.length}"></progress><p class="m0 small">${countLine(n)}</p>` }));
  }
  p.push(panel({ href: 'agenda/lijst', title: 'Komende activiteiten', more: 'Hele agenda', body: `
    ${open ? `<p class="m0 small"><b class="red">${plural(open, 'activiteit', 'activiteiten')}</b> zonder jouw reactie</p>` : '<p class="m0 small">Je hebt overal gereageerd.</p>'}
    <div class="list flat">${next.slice(0, 4).map((a) => actRow(c, a)).join('')}</div>` }));
  p.push(panel({ href: 'agenda/lijst', title: 'Jouw aanwezigheid', more: 'Agenda', body: `
    <div class="bars"><div><span>Trainingen</span><progress class="bar" max="${me.training.totaal}" value="${me.training.ja}"></progress><b class="num">${pct(me.training.ja, me.training.totaal)}%</b></div>
    <div><span>Wedstrijden</span><progress class="bar" max="${me.wedstrijd.totaal}" value="${me.wedstrijd.ja}"></progress><b class="num">${pct(me.wedstrijd.ja, me.wedstrijd.totaal)}%</b></div></div>` }));
  if (nextRide) {
    const mine = nextRide.rijders.includes(c.meKey);
    p.push(panel({ href: 'rijschema', title: 'Rijschema', red: mine, more: 'Hele schema', body: `
      <p class="m0"><b>${esc(dShort(nextRide.datum))}</b> naar ${esc(teamShort(nextRide.tegenstander))} <span class="muted">(${esc(plaats(nextRide))})</span></p>
      <div class="chips-static">${nextRide.rijders.map((k) => `<span class="badge ${k === c.meKey ? 'red' : 'blue'}">${esc(sn(c, k))}${k === c.meKey ? ' (jij)' : ''}</span>`).join('')}</div>
      ${mine ? '<p class="m0 small"><b>Jij rijdt deze keer.</b></p>' : ''}` }));
  }
  return page(c, { sec: 'agenda', active: 'agenda', title: 'Agenda', body: `<div class="panels">${p.join('')}</div>` });
}

function listAgenda(c) {
  const f = c.ui.ag ?? 'alle', when = c.ui.agw ?? 'komend';
  let list = S.agenda(c.D).filter((a) => (f === 'alle' || a.soort === f) && (when === 'komend' ? a.datum >= dayRef(c, a) : a.datum < dayRef(c, a)));
  if (when === 'geweest') list = list.reverse();
  const groups = new Map();
  for (const a of list) { const k = a.datum.slice(0, 7); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(a); }
  const body = `${chips('ag', f, [['alle', 'Alles'], ['wedstrijd', 'Wedstrijden'], ['training', 'Training'], ['overig', 'Overig']])}
    ${chips('agw', when, [['komend', 'Komend'], ['geweest', 'Geweest']])}
    ${list.length ? [...groups].map(([k, l]) => `${h2(dMonth(`${k}-01`))}<div class="list">${l.map((a) => actRow(c, a, 'a')).join('')}</div>`).join('') : empty('Geen activiteiten met dit filter.', 'calendar')}
    <p class="muted small">Je geeft per activiteit Aanwezig of Afwezig door, tot het begin.</p>
    ${editBar(c, `<button class="btn primary sm" data-action="act-new">${icon('plus')}Activiteit toevoegen</button>`)}`;
  return page(c, { sec: 'agenda', active: 'agenda/lijst', title: 'Agenda en aanwezigheid', back: 'agenda', body });
}

function pageActiviteit(c, id) {
  const a = findAct(c, id);
  if (!a || a.soort === 'wedstrijd') return null;
  const n = counts(c, a), future = isOpen(c, a);
  const band = `<p class="band-sub">${esc(dLong(a.datum))}${a.tijd ? ` · ${esc(a.tijd)}` : ''} · ${esc(a.locatie ?? 'locatie volgt')}</p>`;
  const body = `
    ${a.afgelast ? `<div class="card between"><b>Deze activiteit is afgelast.</b>${badge('red', 'Afgelast')}</div>`
      : future ? `<div class="card">${h2('Jouw aanwezigheid')}${reactButtons(c, a)}<p class="muted small m0">Wijzigen kan tot het begin. Er is geen veld voor een reden.</p></div>`
      : `<div class="card between"><span>Jouw reactie</span>${statusBadge(myReaction(c, a))}</div>`}
    ${kpis([[n.ja.length, 'Aanwezig', 'blue'], [n.nee.length, 'Afwezig', 'red'], [n.geen.length, 'Geen reactie']], 3)}
    <progress class="bar" max="${n.totaal}" value="${n.ja.length}"></progress>
    ${future && !a.afgelast ? '' : viewBtn(a)}
    ${a.start && (future || a.afgelast) && Date.now() < a.start ? editBar(c, `<button class="btn ghost sm" data-action="act-edit" data-id="${a.id}">${icon('edit')}Wijzigen</button>
      <button class="btn ghost sm" data-action="act-cancel" data-id="${a.id}">${a.afgelast ? 'Toch laten doorgaan' : 'Afgelasten'}</button>`) : ''}
    ${future ? '' : coachBar(c, ['Aanwezigheid corrigeren'])}`;
  return page(c, { sec: 'agenda', active: 'agenda/lijst', title: a.titel, kicker: a.titel === SOORT[a.soort] ? 'Agenda' : SOORT[a.soort], back: 'agenda/lijst', band, body });
}

function pageRijschema(c) {
  const away = c.D.wedstrijden.filter((w) => !w.odcThuis);
  const row = (w) => `<a class="row${w.rijders.includes(c.meKey) ? ' mine' : ''}" href="#/wedstrijd/${w.id}"><span class="dateblk${w.status === 'gespeeld' ? '' : ' next'}"><b>${dDay(w.datum)}</b><span>${esc(dMon(w.datum))}</span></span>
    <span class="grow"><span class="name">${esc(teamShort(w.tegenstander))}</span><span class="muted small">${esc(plaats(w))} · ${w.rijders.map((k) => esc(sn(c, k))).join(', ') || 'nog niemand'}</span></span>
    ${w.rijders.includes(c.meKey) ? badge('red', 'Jij rijdt') : ''}</a>`;
  const komend = away.filter((w) => w.status !== 'gespeeld'), geweest = away.filter((w) => w.status === 'gespeeld').reverse();
  const ranked = [...S.rideCounts(c.D)].map(([key, n]) => ({ key, n })).filter(known(c)).sort((a, b) => b.n - a.n || nm(c, a.key).localeCompare(nm(c, b.key), 'nl'));
  const body = `${h2('Komend')}${komend.length ? `<div class="list">${komend.map(row).join('')}</div>` : empty('Geen uitwedstrijden meer gepland.', 'car')}
    ${h2('Geweest')}<div class="list">${geweest.map(row).join('')}</div>
    ${h2('Ritten per speler')}${tbl([['Speler', 'wide'], ['Ritten', 'n']], ranked.map((r) => ({ hl: r.key === c.meKey, cells: [[who(c, r.key), 'wide'], [r.n, 'n b']] })))}
    <p class="muted small">De rijders staan op de wedstrijdkaart${c.canEdit ? '; daar kies je ze ook (knop Rijders kiezen)' : ''}. Wie rijdt krijgt een melding. Ruilen regel je via WhatsApp met de coach.</p>`;
  return page(c, { sec: 'agenda', active: 'rijschema', title: 'Rijschema', back: 'agenda', body });
}

// ═════════ TEAM ═════════
function hubTeam(c) {
  const sel = players(c), staf = c.members.filter((m) => STAF.includes(m.role));
  const p = [
    panel({ href: 'selectie', title: 'Selectie', wide: true, more: 'Alle spelers', body: `
      ${kpis([[sel.length, 'Spelers'], [staf.length, 'Staf'], [c.members.filter((m) => m.role === 'gast').length, 'Gastplekken']], 3)}
      <div class="avatars">${sel.slice(0, 10).map((m) => c.avatar(m, 'sm')).join('')}${sel.length > 10 ? `<span class="more-n">+${sel.length - 10}</span>` : ''}</div>` }),
    panel({ href: 'selectie/staf', title: 'Staf', more: 'Staf', body: staf.length ? `<div class="list flat">${staf.map((m) => `<div class="row static">${c.avatar(m, 'sm')}<span class="grow name">${esc(fullName(m))}</span>${badge(m.role === 'spelercoach' ? 'blue' : 'red', ROLE[m.role])}</div>`).join('')}</div>` : '<p class="muted m0">Nog geen staf.</p>' }),
  ];
  return page(c, { sec: 'team', active: 'team', title: 'Team', body: `<div class="panels">${p.join('')}</div>` });
}

const ROLE = { speler: 'Speler', spelercoach: 'Spelercoach', coach: 'Coach', trainer: 'Trainer', gast: 'Gast' };
function listSelectie(c, tab = '') {
  const sort = c.ui.sel ?? 'naam';
  let body;
  if (tab === '') {
    const rows = players(c).map((m) => ({ m, s: S.playerStats(c.D, m.username) }))
      .sort((a, b) => (sort === 'naam' ? 0 : b.s[sort] - a.s[sort]) || fullName(a.m).localeCompare(fullName(b.m), 'nl'));
    body = `${chips('sel', sort, [['naam', 'Naam'], ['selecties', 'Wedstrijden'], ['goals', 'Goals'], ['assists', 'Assists']])}
      <div class="list">${rows.map(({ m, s }) => `<a class="row" href="#/speler/${esc(m.username)}">${c.avatar(m)}<span class="grow"><span class="name">${esc(fullName(m))}</span>
        <span class="muted small num">${s.selecties} wed · ${s.goals} G · ${s.assists} A</span></span>${m.role === 'spelercoach' ? badge('blue', 'Spelercoach') : ''}${icon('chevron')}</a>`).join('')}</div>`;
  } else if (tab === 'staf') {
    const staf = c.members.filter((m) => STAF.includes(m.role));
    body = staf.length ? `<div class="list">${staf.map((m) => `<a class="row" href="#/speler/${esc(m.username)}">${c.avatar(m)}<span class="grow name">${esc(fullName(m))}</span>${badge(m.role === 'spelercoach' ? 'blue' : 'red', ROLE[m.role])}${icon('chevron')}</a>`).join('')}</div>`
      : empty('Nog geen staf.', 'people');
  } else if (tab === 'gasten') {
    body = `<div class="list">${c.members.filter((m) => m.role === 'gast').map((m) => `<div class="row static">${c.avatar(m)}<span class="grow"><span class="name">${esc(m.first_name)}</span><span class="muted small">Naam per wedstrijd aan te passen</span></span></div>`).join('')}</div>
      <p class="muted small">Gastplekken zijn voor eenmalige invallers. Ze staan op de wedstrijdkaart, maar niet in ranglijsten, boetepot, kratjes, aanwezigheid of Man of the Match.</p>`;
  } else return null;
  return page(c, { sec: 'team', active: 'selectie', title: 'Selectie en staf', back: 'team',
    body: `${tabs('selectie', tab, [['', `Selectie (${players(c).length})`], ['staf', 'Staf'], ['gasten', 'Gasten']])}${body}` });
}

function pageSpeler(c, username) {
  const m = c.members.find((x) => x.username === username);
  if (!m) return null;
  const band = `<div class="player-band">${c.avatar(m, 'lg')}<div><b>${esc(fullName(m))}</b><span>${ROLE[m.role]}${m.nickname ? ` · "${esc(m.nickname)}"` : ''}</span></div></div>`;
  return page(c, { sec: 'team', active: 'selectie', title: 'Spelerskaart', kicker: 'Team', back: 'selectie', band, body: playerBlock(c, m.username) });
}


// ═════════ KANTINE ═════════
function hubKantine(c) {
  const pot = S.finePot(c.D);
  const order = S.crateOrder(c.D, kantineLeden(c).map((m) => m.username), (k) => nm(c, k));
  const last = c.D.boetes.filter((b) => c.byKey.has(b.speler)).slice(-3).reverse().map((b) => S.fineOf(c.D, b));
  const mine = pot.rows.find((r) => r.key === c.meKey), canFine = FINE_ROLES.includes(c.me.role);
  const tp = c.toep.potje;
  const p = [
    odcBalk(c),
    panel({ href: 'boetepot', title: 'Boetepot', red: true, wide: true, more: 'Stand', body: `
      ${kpis([[euro(pot.totaal), 'In de pot', 'red'], [canFine ? euro(mine?.totaal ?? 0) : '–', canFine ? 'Jij staat op' : 'Jij (trainer)']], 2)}
      <ol class="top3">${pot.rows.filter(known(c)).slice(0, 3).map((r) => `<li>${rk(r.rank)}${av(c, r.key)}<span class="grow ell">${esc(nm(c, r.key))}</span><b class="num">${euro(r.totaal)}</b></li>`).join('')}</ol>` }),
    panel({ href: 'kratjes', title: 'Kratjes', more: 'Volgorde', body: order.length ? `
      <p class="m0 small muted">Aan de beurt</p><div class="who big">${av(c, order[0].key, '')}<b class="ell">${esc(nm(c, order[0].key))}</b></div>
      <p class="m0 small">Daarna: ${order.slice(1, 3).map((o) => esc(sn(c, o.key))).join(', ')}</p>` : '<p class="muted m0">Nog niemand.</p>' }),
    panel({ href: 'kratspin', title: 'Krat-spin', more: 'Trekken', body: c.D.kratspins[0]
      ? `<p class="m0 small muted">Laatste: ${esc(sn(c, c.D.kratspins[0].speler))}</p><b>${esc(c.D.kratspins[0].bijnaam)}</b>`
      : '<b class="toep-cta">Trek een biertje!</b>' }),
    panel({ href: 'toepen', title: 'Toepen', more: tp ? 'Verder spelen' : 'Starten', body: tp
      ? `<b>${tp.klaar ? (tp.winnaar ? `${esc(tp.winnaar)} won het potje` : 'Potje klaar') : 'Er loopt een potje'}</b><p class="m0 small muted">${plural(tp.spelers.length, 'speler', 'spelers')} · ${T.actief(tp).length} nog in</p>`
      : '<b class="toep-cta">Begin een potje!</b>' }),
    panel({ href: 'darts', title: 'Darts', more: c.darts.potje ? 'Verder spelen' : 'Starten', body: c.darts.potje ? '<b>Er loopt een potje</b>' : '<b class="toep-cta">Gooi een potje!</b>' }),
    panel({ href: 'boetepot', title: 'Laatste boetes', red: true, more: 'Stand', body: last.length ? `<div class="list flat">${last.map((b) => `<div class="row static">${av(c, b.speler)}<span class="grow"><span class="name">${esc(sn(c, b.speler))}</span><span class="muted small">${esc(b.naam)} · ${esc(dShort(b.datum))}</span></span><b class="num">${euro(b.bedrag)}</b></div>`).join('')}</div>` : '<p class="muted m0">Nog geen boetes.</p>' }),
  ];
  return page(c, { sec: 'kantine', active: 'kantine', title: 'Kantine', body: `<div class="panels">${p.join('')}</div>` });
}

// Boetepot (Rob 2026-12-07): de pot spaart het hele seizoen, geen open of betaald. Stand met het totaal erboven;
// tik op een speler voor zijn boetes en van wie hij ze kreeg. Spelercoach en coach delen uit en verwijderen.
const fineBtn = (c, key = '') => `<button class="btn primary sm" data-action="fine-new"${key ? ` data-key="${esc(key)}"` : ''}>${icon('plus')}Boete uitdelen</button>`;
function pageBoetepot(c, tab = '') {
  const pot = S.finePot(c.D);
  const head = tabs('boetepot', tab === 'lijst' ? 'lijst' : '', [['', 'Stand'], ['lijst', 'Boetelijst']]);
  let body;
  if (tab === '') {
    const fined = new Set(pot.rows.map((r) => r.key));
    const rows = [...pot.rows.filter(known(c)), ...kantineLeden(c).filter((m) => !fined.has(m.username)).map((m) => ({ key: m.username, totaal: 0, aantal: 0, rank: null }))];
    body = `<div class="card pot"><span class="kicker-dark">In de pot</span><b class="pot-total num">${euro(pot.totaal)}</b>
        <span class="muted small">${plural(pot.aantal, 'boete', 'boetes')} dit seizoen</span></div>
      ${editBar(c, fineBtn(c))}
      ${rows.length ? `<div class="list pot-list">${rows.map((r) => `<a class="row pot-row${r.rank && r.rank <= 3 && r.totaal ? ` p${r.rank}` : ''}${r.key === c.meKey ? ' hl' : ''}" href="#/boetepot/${esc(r.key)}">
        ${r.totaal ? rk(r.rank) : '<span class="rk">–</span>'}${av(c, r.key)}<span class="grow"><span class="name">${esc(nm(c, r.key))}</span><span class="muted small">${r.aantal ? plural(r.aantal, 'boete', 'boetes') : 'Nog geen boetes'}</span></span>
        <b class="num">${euro(r.totaal)}</b>${icon('chevron')}</a>`).join('')}</div>` : empty('Nog geen spelers.', 'euro')}
      <p class="muted small">Tik op een speler om te zien welke boetes hij kreeg en van wie. Spelers, spelercoaches en coaches krijgen boetes; trainers niet.</p>`;
  } else if (tab === 'lijst') {
    // Spelercoach/coach past de lijst aan (Rob 2026-12-07); al uitgedeelde boetes houden hun naam en bedrag.
    body = `${editBar(c, `<button class="btn primary sm" data-action="ft-edit">${icon('plus')}Boete toevoegen</button>`)}
      ${tbl([['Boete', 'wide'], ['Bedrag', 'n'], ...(c.canEdit ? [['<span class="sr-only">Wijzigen</span>', 'n']] : [])], c.D.boetelijst.map((b) => ({ cells: [
        [`${esc(b.naam)}${b.kaart ? ` <span class="kc ${b.kaart}" title="Automatisch bij een ${b.kaart === 'geel' ? 'gele' : 'rode'} kaart"></span>` : ''}`, 'wide'], [euro2(b.bedrag), 'n b'],
        ...(c.canEdit ? [[`<button class="btn ghost sm" data-action="ft-edit" data-id="${esc(b.id)}" aria-label="${esc(b.naam)} wijzigen">${icon('edit')}</button>`, 'n']] : [])] })))}
      <p class="muted small">Spelers, spelercoaches en coaches kunnen een boete krijgen; trainers en gastplekken niet. Boetes met een kaartje gaan automatisch bij een gele of rode kaart.${c.canEdit ? ' Een wijziging geldt voor nieuwe boetes; al uitgedeelde boetes houden hun bedrag.' : ''}</p>`;
  } else if (c.byKey.has(tab)) {
    const key = tab, row = pot.rows.find((r) => r.key === key);
    const list = c.D.boetes.filter((b) => b.speler === key).map((b) => S.fineOf(c.D, b)).reverse();
    const m = mem(c, key), isPlayer = m && FINE_ROLES.includes(m.role);
    body = `<div class="card hero">${av(c, key, 'lg')}<div><span class="kicker-dark">Boetes</span><b>${esc(nm(c, key))}</b>
        <span class="muted small">${row ? `${euro(row.totaal)} · ${plural(row.aantal, 'boete', 'boetes')} · plek ${row.rank} in de stand` : 'Nog geen boetes'}</span></div></div>
      ${isPlayer ? editBar(c, fineBtn(c, key)) : ''}
      ${list.length ? `<div class="list">${list.map((b) => { const t = c.canEdit && isPlayer && c.D.boetelijst.find((x) => x.id === b.type && !x.kaart); /* kaartboetes gaan alleen via een kaart */ return `<div class="row static">${icon('euro')}<span class="grow"><span class="name">${esc(b.naam)}</span>
        <span class="muted small">${esc(dShort(b.datum))} · van ${esc(sn(c, b.door))}${b.wedstrijd ? ` · kaart${(() => { const w = c.D.wedstrijden.find((x) => x.id === b.wedstrijd); return w ? ` tegen ${esc(teamShort(w.tegenstander))}` : ''; })()}` : ''}</span></span><b class="num">${euro2(b.bedrag)}</b>
        ${t ? `<button class="btn ghost sm fine-again" data-action="fine-again" data-key="${esc(key)}" data-type="${esc(t.id)}" aria-label="Nog een keer ${esc(t.naam)} (${esc(euro2(t.bedrag))}) voor ${esc(sn(c, key))}">${icon('plus')}<span class="lbl">${esc(euro2(t.bedrag))} erbij?</span></button>` : ''}
        ${c.canEdit ? `<button class="btn ghost sm" data-action="fine-del" data-id="${esc(String(b.id))}" aria-label="Boete ${esc(b.naam)} van ${esc(dShort(b.datum))} verwijderen">${icon('x')}</button>` : ''}</div>`; }).join('')}</div>` : empty('Geen boetes.', 'euro')}
      ${list.length && c.canEdit && isPlayer ? '<p class="muted small">Met + geef je dezelfde boete nog een keer: tik op + en daarna op het bedrag.</p>' : ''}`;
    return page(c, { sec: 'kantine', active: 'boetepot', title: 'Boetepot', back: 'boetepot', body });
  } else return null;
  return page(c, { sec: 'kantine', active: 'boetepot', title: 'Boetepot', back: 'kantine', body: `${head}${body}` });
}

function pageKratjes(c) {
  const order = S.crateOrder(c.D, kantineLeden(c).map((m) => m.username), (k) => nm(c, k));
  const first = order[0];
  const body = `${first ? `<div class="card hero">${av(c, first.key, 'lg')}<div><span class="kicker-dark">Aan de beurt</span><b>${esc(nm(c, first.key))}</b>
      <span class="muted small">${plural(first.n, 'kratje', 'kratjes')} gehaald · ${first.laatst ? `laatst ${esc(dShort(first.laatst))}` : 'nog nooit'}</span></div></div>` : ''}
    ${h2('Volgorde')}${tbl([['#', 'n'], ['Speler', 'wide'], ['Kratjes', 'n'], c.canEdit ? ['<span class="sr-only">Wijzigen</span>', 'n'] : ['Laatst', 'n']],
      order.filter(known(c)).map((o, i) => ({ hl: o.key === c.meKey, cells: [[i + 1, 'n'], [who(c, o.key), 'wide'], [o.n, 'n b'],
        ...(c.canEdit ? [] : [[o.laatst ? esc(dShort(o.laatst)) : '–', 'n nowrap']]),
        ...(c.canEdit ? [[`<span class="stepper"><button class="btn ghost sm" data-action="crate" data-key="${esc(o.key)}" data-d="-1" aria-label="Kratje eraf bij ${esc(nm(c, o.key))}"${o.n ? '' : ' disabled'}>−</button><button class="btn ghost sm" data-action="crate" data-key="${esc(o.key)}" data-d="1" aria-label="Kratje erbij bij ${esc(nm(c, o.key))}">+</button></span>`, 'n']] : [])] })))}
    ${h2('Logboek')}<div class="list">${c.D.kratjes.slice().reverse().filter((k) => c.byKey.has(k.speler)).map((k) => `<div class="row static">${icon('beer')}<span class="grow"><span class="name">${esc(nm(c, k.speler))}</span><span class="muted small">${esc(dShort(k.datum))} · geregistreerd door ${esc(sn(c, k.door))}</span></span><b class="num">+1</b></div>`).join('')}</div>
    <p class="muted small">Wie het minst heeft gehaald is aan de beurt; bij gelijk aantal wie het langst geleden haalde, daarna op naam. Coaches en gastplekken doen niet mee.</p>
    ${c.canEdit ? '<p class="muted small">+ registreert een gehaald kratje (vandaag), − haalt het laatste kratje van die speler weg.</p>' : ''}`;
  return page(c, { sec: 'kantine', active: 'kratjes', title: 'Kratjes', back: 'kantine', body });
}

// ═════════ ODCORITO (Rob 2026-12-15): voorspelspel op de wedstrijden van ODC; iedereen met een account doet mee ═════════
// Per wedstrijd: einduitslag en ruststand, tot de aftrap. Per seizoenshelft: drie topscorers; de 2e helft begint bij de
// eerste wedstrijd tegen een tegenstander die ODC al trof (S.odcHelftStart). Kiezen tot de eerste aftrap van de helft; wie
// dan nog niets koos, mag later nog (telt vanaf de eerstvolgende aftrap); daarna ligt de keuze vast. Voor de aftrap (of de
// start van de helft) ziet iedereen alleen de eigen keuzes (database); daarna die van iedereen.
const odcMijn = (c, w) => w.voorspellingen?.[c.meKey] ?? null;
const odcAftrap = (w) => (w.tijd ? w.start : null); // aftrap bekend: tijdstip in ms
// Komende wedstrijden die nog niet begonnen zijn (met of zonder aftraptijd), niet afgelast en zonder uitslag.
const odcKomend = (c) => c.D.wedstrijden.filter((w) => !w.afgelast && w.status !== 'gespeeld' && (odcAftrap(w) ?? Infinity) > Date.now() && w.datum >= c.today);
const odcStand = (c) => S.odcoritoStand(c.D, c.lu.team);
const odcPunten = (c, k, w) => S.odcoritoPunten(w, w.voorspellingen?.[k] ?? null, c.lu.team[w.id]?.periodes, S.odcTopVoor(c.D, k, w));
function nogTijd(ms) {
  const m = Math.max(0, Math.floor(ms / 6e4)), d = Math.floor(m / 1440), h = Math.floor((m % 1440) / 60);
  return d ? `nog ${plural(d, 'dag', 'dagen')}${h ? `, ${h} uur` : ''}` : h ? `nog ${h} uur${m % 60 ? `, ${m % 60} min` : ''}` : `nog ${m % 60} min`;
}
const odcScore = (v) => `${v.voor}-${v.tegen}`;
const odcNamen = (c, top) => top.map((k) => esc(k && c.byKey.has(k) ? sn(c, k) : 'onbekend')).join(', ');
const ODC_HELFT = { 1: '1e seizoenshelft', 2: '2e seizoenshelft' }, ODC_VAST = { 1: 'tot de 2e seizoenshelft', 2: 'tot het einde van het seizoen' };
// Topscorers van nu: voor welke helft je kiest, je keuze, de start van die helft en of je nog kunt kiezen.
function odcTopNu(c) {
  const h = S.odcHelftNu(c.D, Date.now());
  if (!h) return null;
  const t = c.D.odcTop?.[c.meKey]?.[h] ?? null, start = S.odcHelftStart(c.D, h), begonnen = start <= Date.now();
  return { h, t, start, begonnen, kan: !(t && begonnen) };
}
// Wat de kantinebalk en de widgets nodig hebben: jouw stand, de volgende wedstrijd en je topscorers.
function odcStatus(c) {
  const st = odcStand(c), mij = st.find((r) => r.key === c.meKey) ?? null, tn = odcTopNu(c);
  const volgende = odcKomend(c).find((w) => odcAftrap(w)) ?? null, vs = volgende && odcMijn(c, volgende);
  const laatste = S.played(c.D).filter((w) => odcPunten(c, c.meKey, w)).at(-1) ?? null;
  const wedOpen = !!volgende && !vs, topOpen = !!tn && !tn.t;
  const krap = (wedOpen && odcAftrap(volgende) - Date.now() < 864e5) || (topOpen && !tn.begonnen && tn.start - Date.now() < 864e5);
  return { st, mij, tn, volgende, vs, wedOpen, topOpen, open: wedOpen || topOpen, krap, laatste, lp: laatste && odcPunten(c, c.meKey, laatste) };
}
// Kantinebalk: jouw plek, jouw punten en wat er nog te doen is.
function odcBalk(c) {
  const s = odcStatus(c), w = s.volgende;
  const derde = s.wedOpen ? ['Invullen', `${teamShort(w.tegenstander)} · ${nogTijd(odcAftrap(w) - Date.now())}`, 'red']
    : s.topOpen ? ['Kiezen', 'jouw topscorers', 'red']
      : s.vs ? [odcScore(s.vs), `jouw voorspelling · ${teamShort(w.tegenstander)}`, 'blue']
        : s.lp ? [`+${s.lp.totaal}`, `tegen ${teamShort(s.laatste.tegenstander)}`] : ['–', 'geen wedstrijd'];
  return panel({ href: s.open ? 'odcorito' : 'odcorito/stand', title: 'ODCorito', wide: true, red: s.krap,
    more: s.open ? 'Voorspellen' : 'Stand', body: kpis([[s.mij ? `${s.mij.rank}e` : '–', 'Jouw plek'], [s.mij?.n ?? 0, 'Punten'], derde], 3) });
}
const ODC_DELEN = [['', 'Voorspellen'], ['stand', 'Stand'], ['wedstrijden', 'Wedstrijden']];
function pageOdcorito(c, deel = '') {
  if (!ODC_DELEN.some(([k]) => k === deel)) return null;
  let body;
  if (deel === '') {
    // vandaag al begonnen en nog geen uitslag: vergrendeld erbij, zodat duidelijk is waar het formulier bleef
    const bezig = c.D.wedstrijden.filter((w) => !w.afgelast && w.status !== 'gespeeld' && w.datum === c.today && odcAftrap(w) && odcAftrap(w) <= Date.now());
    const lijst = [...bezig, ...odcKomend(c)];
    body = `${odcTopKaart(c)}${lijst.length ? lijst.map((w) => odcKaart(c, w)).join('') : empty('Er is geen komende wedstrijd om te voorspellen.', 'target')}
      <p class="muted small">De uitslag en de ruststand voorspel je per wedstrijd, tot de aftrap. Je drie topscorers kies je per seizoenshelft; de 2e helft begint bij de eerste wedstrijd tegen een tegenstander die we dit seizoen al troffen.
        Tot de aftrap (of de start van de helft) ziet niemand jouw keuzes; daarna zie je bij Wedstrijden die van iedereen.</p>`;
  } else if (deel === 'stand') {
    const st = odcStand(c);
    body = `${st.length ? tbl([['#', 'n'], ['Deelnemer', 'wide'], ['Punten', 'n'], ['Exact', 'n']],
      st.filter(known(c)).map((r) => ({ hl: r.key === c.meKey, cells: [[r.rank, 'n'], [who(c, r.key), 'wide'], [r.n, 'n b'], [r.perfect, 'n']] }))) : empty('Nog niemand doet mee.', 'target')}
      <p class="muted small">Exact = aantal keer de einduitslag precies goed. Einduitslag: exact 20, juiste winnaar 10, juist gelijkspel 12. Ruststand: exact 10, juiste winnaar 5, juist gelijkspel 6.
        Topscorers (drie per seizoenshelft): elk doelpunt van een gekozen speler telt, naar de linie in die wisselbeurt: aanvaller 4, middenvelder 7, verdediger 12, keeper 16. Een afgelaste wedstrijd telt niet mee.</p>`;
  } else {
    const ws = c.D.wedstrijden.filter((w) => !w.afgelast && (w.status === 'gespeeld' || (odcAftrap(w) && odcAftrap(w) <= Date.now()))).reverse();
    body = ws.length ? ws.map((w) => odcUitslag(c, w)).join('') : empty('Na de aftrap van de eerste wedstrijd zie je hier wat iedereen voorspelde.', 'target');
  }
  return page(c, { sec: 'kantine', active: 'odcorito', title: 'ODCorito', back: 'kantine', body: `${tabs('odcorito', deel, ODC_DELEN)}${body}` });
}
// Drie keuzelijsten; een speler maar één keer: wie in een andere lijst gekozen is, staat hier uit (app.js houdt dat bij).
const odcTopLijsten = (c, pre) => `<div class="odc-top">${[0, 1, 2].map((i) => `<label>Topscorer ${i + 1} <select name="top"><option value="">Kies…</option>
  ${players(c).map((m) => `<option value="${esc(m.username)}"${pre[i] === m.username ? ' selected' : pre.includes(m.username) ? ' disabled' : ''}>${esc(fullName(m))}</option>`).join('')}</select></label>`).join('')}</div>`;
// Jouw topscorers voor de huidige seizoenshelft: kiezen of wijzigen zolang het kan, anders vast.
function odcTopKaart(c) {
  const tn = odcTopNu(c);
  if (!tn) return '';
  const { h, t, start, begonnen } = tn;
  const kop = `<div class="between"><b>Jouw topscorers · ${ODC_HELFT[h]}</b>${t ? badge('blue', 'Gekozen') : badge('red', 'Nog niet gekozen')}</div>`;
  if (!tn.kan) {
    const laat = Date.parse(t.wanneer) > start ? ` Gekozen op ${esc(new Date(t.wanneer).toLocaleDateString('nl-NL', { weekday: 'short', day: 'numeric', month: 'short' }))}: telt vanaf de eerste aftrap daarna.` : '';
    return `<div class="card">${kop}<p class="m0">${odcNamen(c, t.top)}</p><p class="muted small m0">Liggen vast ${ODC_VAST[h]}.${laat}</p></div>`;
  }
  const vorige = !t && h === 2 ? c.D.odcTop?.[c.meKey]?.[1] : null, pre = (t ?? vorige)?.top ?? [];
  const uitleg = begonnen ? `Deze helft is al begonnen: je keuze telt vanaf de eerstvolgende aftrap en ligt daarna meteen vast ${ODC_VAST[h]}.`
    : `<span class="${start - Date.now() < 864e5 ? 'red' : ''}">Kan tot de eerste aftrap van deze helft: ${nogTijd(start - Date.now())}.</span> Daarna ligt je keuze vast ${ODC_VAST[h]}.`;
  return `<form class="card odc-form" data-form="odc-top"${begonnen ? ' data-begonnen="1"' : ''} novalidate>${kop}
    ${vorige ? '<p class="muted small m0">Ingevuld met je keuze uit de 1e seizoenshelft; sla op om die te houden, of kies opnieuw.</p>' : ''}
    ${odcTopLijsten(c, pre)}<p class="small m0 muted">${uitleg}</p>
    <p class="error" data-error hidden></p>
    <div class="btn-row start"><button class="btn primary sm" type="submit">${t ? 'Wijzigen' : 'Opslaan'}</button></div></form>`;
}
// Eén komende wedstrijd: het formulier (tot de aftrap) of een melding.
function odcKaart(c, w) {
  const v = odcMijn(c, w), a = odcAftrap(w), tegen = esc(teamShort(w.tegenstander));
  const kop = `<div class="between"><div><b>${w.odcThuis ? 'Thuis' : 'Uit'} tegen ${tegen}</b><div class="muted small">${esc(dLong(w.datum))}${w.tijd ? `, aftrap ${esc(w.tijd)}` : ''}</div></div>
    ${v ? badge('blue', 'Voorspeld') : a ? badge('red', 'Nog niet voorspeld') : ''}</div>`;
  if (!a) return `<div class="card">${kop}<p class="muted small m0">Voorspellen kan zodra de aftraptijd bekend is.</p></div>`;
  if (a <= Date.now()) return `<div class="card">${kop}<p class="muted small m0">De aftrap is geweest: voorspellen kan niet meer. Bij <a href="#/odcorito/wedstrijden">Wedstrijden</a> zie je nu wat iedereen voorspelde.</p></div>`;
  const num = (name, val) => `<input type="number" name="${name}" inputmode="numeric" min="0" max="30" value="${val ?? ''}" aria-label="${name.includes('rust') ? 'Ruststand' : 'Einduitslag'} ${name.endsWith('voor') ? 'ODC' : tegen}">`;
  return `<form class="card odc-form" data-form="odc" data-id="${esc(w.id)}" novalidate>${kop}
    <div class="odc-rij"><span>Einduitslag</span><span class="odc-score">ODC ${num('voor', v?.voor)} – ${num('tegen', v?.tegen)} ${tegen}</span></div>
    <div class="odc-rij"><span>Ruststand</span><span class="odc-score">ODC ${num('rust_voor', v?.rustVoor)} – ${num('rust_tegen', v?.rustTegen)} ${tegen}</span></div>
    <p class="small m0"><span class="${a - Date.now() < 864e5 ? 'red' : 'muted'}">Kan tot de aftrap: ${nogTijd(a - Date.now())}.</span></p>
    <p class="error" data-error hidden></p>
    <div class="btn-row start"><button class="btn primary sm" type="submit">${v ? 'Wijzigen' : 'Opslaan'}</button>
      ${v ? `<button type="button" class="btn ghost sm" data-action="odc-clear" data-id="${esc(w.id)}">Verwijderen</button>` : ''}</div></form>`;
}
// Na de aftrap: wat iedereen voorspelde en welke topscorers telden, en na de uitslag de punten.
function odcUitslag(c, w) {
  const gespeeld = w.status === 'gespeeld', per = c.lu.team[w.id]?.periodes, tegen = esc(teamShort(w.tegenstander)), h2 = S.odcHelftStart(c.D, 2);
  const keys = new Set([...Object.keys(w.voorspellingen ?? {}), ...Object.keys(c.D.odcTop ?? {}).filter((k) => S.odcTopVoor(c.D, k, w, h2))]);
  const rows = [...keys].filter((k) => c.byKey.has(k)).map((k) => { const v = w.voorspellingen?.[k] ?? null, top = S.odcTopVoor(c.D, k, w, h2); return { k, v, top, p: S.odcoritoPunten(w, v, per, top) }; })
    .sort((a, b) => (b.p?.totaal ?? 0) - (a.p?.totaal ?? 0) || nm(c, a.k).localeCompare(nm(c, b.k)));
  return `<div class="card"><div class="between"><div><b>${w.odcThuis ? 'Thuis' : 'Uit'} tegen ${tegen}</b><div class="muted small">${esc(dShort(w.datum))} · ${ODC_HELFT[S.odcHelftVan(c.D, w, h2)]}</div></div>
      <b class="num">${gespeeld ? `ODC ${w.voor}-${w.tegen}${w.rust ? ` <span class="muted small">(rust ${w.rust.voor}-${w.rust.tegen})</span>` : ''}` : '<span class="muted small">nog geen uitslag</span>'}</b></div>
    ${gespeeld && !w.rust ? '<p class="muted small m0">De ruststand is niet bekend; dat onderdeel geeft 0 punten.</p>' : ''}
    ${rows.length ? `<div class="list flat odc-lijst">${rows.map(({ k, v, top, p }) => `<div class="row static${k === c.meKey ? ' hl' : ''}">${av(c, k)}<span class="grow"><span class="name">${esc(sn(c, k))}</span>
        <span class="muted small">${v ? `${odcScore(v)} (rust ${v.rustVoor}-${v.rustTegen})` : 'geen uitslag voorspeld'} · ${top ? odcNamen(c, top) : 'geen topscorers'}</span>${p ? `<span class="muted small">uitslag ${p.eind} · rust ${p.rust} · topscorers ${p.top}</span>` : ''}</span>
        ${p ? `<b class="num">${p.totaal}</b>` : ''}</div>`).join('')}</div>` : '<p class="muted small m0">Niemand deed mee aan deze wedstrijd.</p>'}</div>`;
}

// ═════════ KRAT-SPIN ═════════
// Script Rob 2026-12-09: tik op het krat; het krat zakt weg, een flesje komt naar het midden en de bijnamen flitsen
// in het label voorbij tot de getrokken naam blijft staan. Elk krat: 24 flesjes (23 willekeurig + 1 Gerstenatje),
// de database trekt. Gerstenatje = bak trekken: 5 minuten met "Bak getrokken" of "Adtje geweigerd" (boete in de pot).
// Fases (c.spin.fase): draait → uitslag. De flits-reeks en de klok lopen in app.js (zonder de pagina opnieuw te tekenen).
export const KS_BAK = 'Gerstenatje';
export const ksPct = (n) => `${(Math.round((n / 24) * 1000) / 10).toLocaleString('nl-NL')}%`;
export const ksKlok = (ms) => { const s = Math.max(0, Math.ceil(ms / 1000)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };
// Bierkrat (getekend, geen tekst): vakken met flessenhalzen, handgreep, zijwand voor diepte en het ODC-logo op de voorkant.
const KS_KRAT = `<svg class="ks-krat-svg" viewBox="0 0 260 190" aria-hidden="true">
  <defs><linearGradient id="ksVoor" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#1D4A9C"/><stop offset="1" stop-color="#102C63"/></linearGradient>
    <linearGradient id="ksZij" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0C2350"/><stop offset="1" stop-color="#14387C"/></linearGradient>
    <linearGradient id="ksHals" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#14532D"/><stop offset=".45" stop-color="#2E9E5B"/><stop offset="1" stop-color="#14532D"/></linearGradient></defs>
  <ellipse cx="130" cy="182" rx="118" ry="7" fill="#18283B" opacity=".18"/>
  <path d="M14 48 L34 30 H246 L226 48 Z" fill="#0F2B5E"/>
  ${[0, 1, 2, 3, 4, 5].map((i) => `<rect x="${48 + i * 31}" y="12" width="13" height="26" rx="4" fill="url(#ksHals)"/><rect x="${47 + i * 31}" y="9" width="15" height="6" rx="2" fill="#C9CED6"/>`).join('')}
  <path d="M14 48 L34 30 H246 L226 48 Z" fill="none" stroke="#2A5BB5" stroke-width="2"/>
  ${[1, 2, 3, 4, 5].map((i) => `<path d="M${30 + i * 32} 48 L${48 + i * 32} 30" stroke="#2A5BB5" stroke-width="2"/>`).join('')}
  <path d="M226 48 L246 30 V160 L226 178 Z" fill="url(#ksZij)"/>
  <path d="M234 70 h6 M234 120 h6" stroke="#0A1C40" stroke-width="3" stroke-linecap="round"/>
  <rect x="14" y="48" width="212" height="130" rx="6" fill="url(#ksVoor)"/>
  <rect x="14" y="48" width="212" height="130" rx="6" fill="none" stroke="#0A1C40" stroke-width="2"/>
  <rect x="24" y="58" width="192" height="12" rx="6" fill="#0A1C40" opacity=".55"/>
  <rect x="88" y="60" width="64" height="8" rx="4" fill="#061530"/>
  ${[0, 1, 2, 3].map((i) => `<path d="M22 ${86 + i * 24} H34 M206 ${86 + i * 24} H218" stroke="#2A5BB5" stroke-width="2" stroke-linecap="round" opacity=".7"/>`).join('')}
  <path d="M30 172 Q60 168 80 172 M150 172 Q180 169 210 172" stroke="#0A1C40" stroke-width="1.5" fill="none" opacity=".6"/>
  <rect x="78" y="80" width="84" height="84" rx="14" fill="#FFFFFF"/>
  <image href="icons/wapen.png" x="86" y="86" width="68" height="72" preserveAspectRatio="xMidYMid meet"/>
</svg>`;
// Groen bierflesje met dop, glansrand en een label waarin de bijnamen verschijnen.
const KS_FLES = `<svg class="ks-fles-svg" viewBox="0 0 120 300" aria-hidden="true">
  <defs><linearGradient id="ksGlas" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#0F4A26"/><stop offset=".35" stop-color="#2A9A55"/><stop offset=".6" stop-color="#1E7E43"/><stop offset="1" stop-color="#0D3F20"/></linearGradient></defs>
  <rect x="44" y="4" width="32" height="12" rx="3" fill="#C9CED6"/><path d="M44 10 h32" stroke="#9AA2AE" stroke-width="2"/>
  <path d="M47 16 H73 V70 C73 92 104 104 104 130 V282 C104 291 97 296 88 296 H32 C23 296 16 291 16 282 V130 C16 104 47 92 47 70 Z" fill="url(#ksGlas)"/>
  <path d="M27 140 V275" stroke="#FFFFFF" stroke-width="5" stroke-linecap="round" opacity=".22"/>
  <path d="M53 24 V66" stroke="#FFFFFF" stroke-width="3" stroke-linecap="round" opacity=".25"/>
  <rect x="16" y="150" width="88" height="96" fill="#FFFFFF"/><rect x="16" y="150" width="88" height="7" fill="#14387C"/><rect x="16" y="239" width="88" height="7" fill="#E00410"/>
</svg>`;
function pageKratspin(c) {
  const sp = c.spin, mag = FINE_ROLES.includes(c.me.role), bak = sp?.bijnaam === KS_BAK;
  const fase = sp ? (sp.fase === 'uitslag' ? (bak ? 'bak' : 'veilig') : (sp.opgekomen ? 'rolt' : 'draait')) : 'start';
  const stage = `<div class="ks-stage" data-fase="${fase}">
      <div class="ks-fles"><div class="ks-fles-in">${KS_FLES}<span class="ks-label" aria-live="off">${fase === 'start' ? '' : esc(sp.fase === 'uitslag' ? sp.bijnaam : sp.label ?? '')}</span></div></div>
      ${mag ? `<button class="ks-krat" data-action="kratspin" aria-label="Tik op het krat om een biertje te trekken"${sp ? ' disabled' : ''}>${KS_KRAT}</button>`
        : `<div class="ks-krat">${KS_KRAT}</div>`}
    </div>`;
  let onder = '';
  if (fase === 'start') onder = mag ? '<p class="ks-hint">Tik op het krat en trek een biertje.</p>'
    : '<p class="ks-hint muted">Trainers doen niet mee aan de kantinezaken.</p>';
  else if (fase === 'veilig' || fase === 'bak') {
    const kans = `<p class="m0 small">In dit krat zaten <b>${sp.aantal}× Gerstenatje</b> van de 24 flesjes: je had <b>${ksPct(sp.aantal)}</b> kans op een Gerstenatje.</p>`;
    onder = bak
      ? `<div class="card ks-uitslag bak" role="status"><b class="ks-kop">Gerstenatje: trek een bak!</b>${kans}
          <p class="ks-timer">Je hebt nog: <b class="ks-klok num">${ksKlok(sp.einde - Date.now())}</b></p>
          <div class="btn-row"><button class="btn primary" data-action="ks-afloop" data-v="getrokken">Bak getrokken</button>
            <button class="btn ghost ks-weiger" data-action="ks-afloop" data-v="geweigerd">Adtje geweigerd</button></div></div>`
      : `<div class="card ks-uitslag" role="status"><b class="ks-kop">${esc(sp.bijnaam)}: veilig!</b><p class="m0 small">Je hoeft geen bak te trekken.</p>${kans}
          <button class="btn primary block" data-action="ks-opnieuw">Terug naar het krat</button></div>`;
  }
  return page(c, { sec: 'kantine', active: 'kratspin', title: 'Krat-spin', back: 'kantine', body: stage + onder });
}

// ═════════ TOEPEN ═════════
// ═════════ DARTS ═════════
// DartCounter v1 (Rob 2026-12-08): 2 tot 8 spelers, alleen op dit toestel (c.darts, localStorage). Voor iedereen sinds 2026-12-08.
const dartLeden = (c) => c.members.filter((m) => m.role !== 'gast');
export const dartsNamen = (c, s) => s.spelers.map((k, i) => (k === '__gast' ? (s.gasten[i].trim() || `Gast ${i + 1}`) : k ? nm(c, k) : ''));
function dartsSetup(c) {
  const s = c.darts.setup, namen = dartsNamen(c, s);
  const keuze = (k, v, opts) => `<div class="chips">${opts.map(([w, l]) => `<button aria-pressed="${v === w}" data-action="darts-set" data-k="${k}" data-v="${w}">${esc(l)}</button>`).join('')}</div>`;
  const n = s.spelers.length;
  const speler = (i) => `<div class="dt-sp"><span class="dt-sph"><label class="small b" for="dt-sp${i}">Speler ${i + 1}</label>${n > 2 ? `<button class="btn link dt-del" data-action="darts-del" data-i="${i}" aria-label="Speler ${i + 1} weghalen">${icon('x')}</button>` : ''}</span>
      <select id="dt-sp${i}" data-change="darts-speler" data-i="${i}"><option value="">Kies…</option>
        ${dartLeden(c).map((m) => `<option value="${esc(m.username)}"${s.spelers[i] === m.username ? ' selected' : ''}>${esc(fullName(m))}</option>`).join('')}
        <option value="__gast"${s.spelers[i] === '__gast' ? ' selected' : ''}>Gastspeler…</option></select>
      ${s.spelers[i] === '__gast' ? `<input type="text" maxlength="20" placeholder="Naam gastspeler" value="${esc(s.gasten[i])}" data-change="darts-gast" data-i="${i}" aria-label="Naam gastspeler ${i + 1}" autocomplete="off">` : ''}</div>`;
  return `<div class="card dt-setup">
      <div class="dt-row"><span class="dt-l">Spel</span>${keuze('start', s.start, DT.STARTS.map((n) => [n, n]))}</div>
      <div class="dt-row"><span class="dt-l">Uit</span>${keuze('uit', s.uit, [['dubbel', 'Double out'], ['enkel', 'Straight out']])}</div>
      <div class="dt-row"><span class="dt-l">First to</span><span class="stepper"><button class="btn ghost sm" data-action="darts-legs" data-d="-1" aria-label="1 leg minder"${s.legs > 1 ? '' : ' disabled'}>−</button>
        <b class="num dt-legs">${s.legs}</b><button class="btn ghost sm" data-action="darts-legs" data-d="1" aria-label="1 leg meer"${s.legs < DT.LEGS_MAX ? '' : ' disabled'}>+</button></span>
        <span class="muted small">${s.legs === 1 ? 'leg' : 'legs'} · best of ${2 * s.legs - 1}</span></div></div>
    <div class="card dt-setup"><div class="dt-sps">${s.spelers.map((_, i) => speler(i)).join('')}</div>
      ${n < DT.MAX_SPELERS ? `<button class="btn ghost toep-join" data-action="darts-add">${icon('plus')}Speler toevoegen</button>` : ''}
      <div class="dt-row"><span class="dt-l">Begint</span>${keuze('begint', s.begint, s.spelers.map((_, i) => [i, namen[i] || `Speler ${i + 1}`]))}</div>
      <label class="check"><input type="checkbox" data-change="darts-opt" name="geluid"${s.geluid ? ' checked' : ''}>Geluid bij 180, bust en leg</label>
      <label class="check"><input type="checkbox" data-change="darts-opt" name="pijlen"${s.pijlen ? ' checked' : ''}>Bij uitgooien vragen hoeveel pijlen</label></div>
    <button class="btn primary block toep-start" data-action="darts-start">Start potje</button>
    <p class="muted small m0">Het potje staat alleen op dit toestel. Er worden geen standen bijgehouden.</p>`;
}
function dartsBoard(c) {
  const d = c.darts, p = d.potje, st = DT.stand(p), aan = st.spelers[st.aan], route = DT.uitgooi(aan.rest, p.uit);
  const card = (s, i) => `<div class="dt-card${i === st.aan ? ' aan' : ''}"${i === st.aan ? ' aria-current="true"' : ''}>
      <div class="dt-naam"><b class="ell">${esc(s.naam)}</b><span class="dt-dots" aria-label="${plural(s.legs, 'leg', 'legs')} gewonnen">${'<i class="on"></i>'.repeat(s.legs)}${'<i></i>'.repeat(p.legs - s.legs)}</span></div>
      <div class="dt-rest num">${s.rest}</div>
      <div class="dt-mini"><span><b class="num">${DT.gemiddelde(s).toFixed(1)}</b>gem.</span><span><b class="num">${s.hoog}</b>hoog</span><span><b class="num">${esc(s.laatst ?? '–')}</b>laatst</span></div></div>`;
  return `<div class="toep-top">
      <button class="btn ghost sm" data-action="darts-end">${icon('back')}Stop</button>
      <div class="toep-mid"><b>Leg ${st.leg} · first to ${p.legs}</b><span class="muted small">${p.start} · ${p.uit === 'dubbel' ? 'double out' : 'straight out'}</span></div>
      <button class="btn ghost sm icon-only" data-action="darts-undo" aria-label="Laatste beurt ongedaan maken"${p.beurten.length ? '' : ' disabled'}>${icon('undo')}</button>
      <button class="btn ghost sm icon-only" data-action="darts-geluid" aria-label="Geluid ${d.setup.geluid ? 'uit' : 'aan'}zetten">${icon(d.setup.geluid ? 'sound' : 'mute')}</button></div>
    <div class="dt-cards k${st.spelers.length <= 4 ? st.spelers.length : Math.ceil(st.spelers.length / 2)}${st.spelers.length > 2 ? ' klein' : ''}">${st.spelers.map(card).join('')}</div>
    <div class="dt-uit">${route ? `<span class="small muted">Uitgooien</span>${route.map((l) => `<b class="dt-seg">${l}</b>`).join('')}` : `<span class="small muted">${esc(aan.naam)} kan nog niet uit</span>`}</div>
    <div class="dt-inv"><span class="small muted ell">${esc(aan.naam)} gooit</span>${d.fout ? `<span class="dt-fout small" role="alert">${esc(d.fout)}</span>` : ''}<b class="num">${d.invoer || '0'}</b></div>
    <div class="dt-quick">${[26, 41, 45, 60, 100, 140, 180].map((n) => `<button class="btn ghost" data-action="darts-snel" data-v="${n}">${n}</button>`).join('')}<button class="btn ghost dt-bust" data-action="darts-bust">Bust</button></div>
    <div class="dt-pad">${[1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `<button class="btn ghost" data-action="darts-key" data-v="${n}">${n}</button>`).join('')}
      <button class="btn ghost dt-wis" data-action="darts-wis" aria-label="Laatste cijfer wissen"${d.invoer ? '' : ' disabled'}>Wis</button><button class="btn ghost" data-action="darts-key" data-v="0">0</button><button class="btn primary" data-action="darts-ok">Goed</button></div>`;
}
function dartsEinde(c) {
  const p = c.darts.potje, st = DT.stand(p), sp = st.spelers, [a, b] = sp, twee = sp.length === 2;
  const rij = (l, f) => `<tr><td class="num b">${f(a)}</td><th scope="row">${l}</th><td class="num b r">${f(b)}</td></tr>`;
  const tabel = twee ? `<table class="dt-stats"><thead><tr><th scope="col">${esc(a.naam)}</th><th></th><th scope="col" class="r">${esc(b.naam)}</th></tr></thead><tbody>
      ${rij('3-darts gemiddelde', (s) => DT.gemiddelde(s).toFixed(1))}${rij('Hoogste worp', (s) => s.hoog)}${rij('Hoogste finish', (s) => s.finish || '–')}
      ${rij('100+ worpen', (s) => s.tons)}${rij('Laatste worp', (s) => esc(s.laatst ?? '–'))}${rij('Pijlen', (s) => s.pijlen)}</tbody></table>`
    // Meer spelers: een rij per speler, op legs en dan gemiddelde.
    : `<table class="dt-stats dt-veel"><thead><tr><th scope="col">Speler</th><th scope="col">Legs</th><th scope="col">Gem.</th><th scope="col">Hoog</th><th scope="col">Finish</th><th scope="col">100+</th></tr></thead><tbody>
      ${[...sp].sort((x, y) => y.legs - x.legs || DT.gemiddelde(y) - DT.gemiddelde(x)).map((s) => `<tr><th scope="row" class="ell">${esc(s.naam)}</th><td class="num b">${s.legs}</td><td class="num">${DT.gemiddelde(s).toFixed(1)}</td><td class="num">${s.hoog}</td><td class="num">${s.finish || '–'}</td><td class="num">${s.tons}</td></tr>`).join('')}</tbody></table>`;
  return `<div class="card dt-win"><span class="kicker-dark">Winnaar</span><b class="dt-wnaam">${esc(sp[st.winnaar].naam)}</b>
      ${twee ? `<span class="num dt-score">${a.legs} – ${b.legs}</span>` : ''}<span class="muted small">${p.start} · ${p.uit === 'dubbel' ? 'double out' : 'straight out'} · first to ${p.legs}</span></div>
    <div class="card">${tabel}</div>
    <div class="btn-row"><button class="btn primary" data-action="darts-again">Nieuw potje</button><button class="btn ghost" data-action="darts-end">Andere spelers</button></div>
    <button class="btn link block" data-action="darts-undo">Verkeerd ingevoerd? Laatste beurt ongedaan maken</button>`;
}
function pageDarts(c) {
  const p = c.darts.potje, klaar = p && DT.stand(p).winnaar != null;
  return page(c, { sec: 'kantine', active: 'darts', title: 'Darts', back: 'kantine', bare: !!p && !klaar,
    body: !p ? dartsSetup(c) : klaar ? dartsEinde(c) : dartsBoard(c) });
}
export const dartsUitSheet = (naam, score, min) => `<div class="sheet-body"><div class="sheet-head"><div class="grow"><h2>Uitgegooid!</h2>
    <div class="muted small">${esc(naam)} gooit ${score} uit. Met hoeveel pijlen?</div></div></div>
  <div class="dt-pijlen">${[1, 2, 3].map((n) => `<button class="btn ${n === 3 ? 'primary' : 'ghost'}" data-action="darts-uit" data-v="${score}" data-n="${n}"${n < min ? ' disabled' : ''}>${n} ${n === 1 ? 'pijl' : 'pijlen'}</button>`).join('')}</div>
  <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;

// Scorebord aan de kaarttafel (specificatie Rob 2026-12-07); staat alleen op dit toestel (c.toep, localStorage).
const LIMIET_LABEL = (n) => (n ? String(n) : 'Geen');
const turven = (n) => (n ? `<span class="turf" aria-hidden="true">${'<s>||||</s> '.repeat(Math.floor(n / 5))}${'|'.repeat(n % 5)}</span>` : '');
function toepSetup(c) {
  const t = c.toep, namen = t.setup.namen;
  const recent = [...new Set(kantineLeden(c).map((m) => m.first_name))]
    .filter((n) => !namen.some((x) => x.toLowerCase() === n.toLowerCase())).slice(0, 16);
  return `<div class="card">${h2(`Spelers (${namen.length}/${T.MAX_SPELERS})`)}
      ${namen.length ? `<ol class="list toep-seats">${namen.map((n, i) => `<li class="row static"><span class="pos num">${i + 1}</span><span class="grow name">${esc(n)}</span>
        <button class="btn ghost sm" data-action="toep-move" data-i="${i}" data-d="-1" aria-label="${esc(n)} eerder aan tafel"${i ? '' : ' disabled'}>${icon('up')}</button>
        <button class="btn ghost sm" data-action="toep-move" data-i="${i}" data-d="1" aria-label="${esc(n)} later aan tafel"${i < namen.length - 1 ? '' : ' disabled'}>${icon('down')}</button>
        <button class="btn ghost sm" data-action="toep-del" data-i="${i}" aria-label="${esc(n)} weghalen">${icon('x')}</button></li>`).join('')}</ol>`
        : '<p class="muted small m0">Voeg minstens 2 spelers toe, in de volgorde waarin jullie aan tafel zitten.</p>'}
      <form data-form="toep-add" class="toep-add" novalidate><label class="sr-only" for="toep-naam">Naam</label>
        <input id="toep-naam" type="text" name="naam" maxlength="20" placeholder="Naam" autocomplete="off" enterkeyhint="done" list="spelers">
        <button class="btn primary" type="submit"${namen.length >= T.MAX_SPELERS ? ' disabled' : ''}>Toevoegen</button></form>
      ${recent.length ? `<p class="muted small m0">Het team: tik om toe te voegen</p><div class="chips">${recent.map((n) => `<button data-action="toep-add" data-naam="${esc(n)}"${namen.length >= T.MAX_SPELERS ? ' disabled' : ''}>${esc(n)}</button>`).join('')}</div>` : ''}
    </div>
    ${toepOptions(t.setup)}
    <button class="btn primary block toep-start" data-action="toep-start"${namen.length < 2 ? ' disabled' : ''}>Start potje</button>`;
}
function toepOptions(o) {
  return `<div class="card">${h2('Instellingen')}
    <p class="muted small m0">Strafpuntenlimiet</p>
    <div class="chips">${T.LIMIETEN.map((n) => `<button aria-pressed="${o.limiet === n}" data-action="toep-limiet" data-v="${n}">${LIMIET_LABEL(n)}</button>`).join('')}</div>
    <label class="check"><input type="checkbox" data-change="toep-opt" name="armoede"${o.armoede ? ' checked' : ''}${o.limiet ? '' : ' disabled'}>Armoede tonen (1 punt onder de limiet)</label>
    <label class="check"><input type="checkbox" data-change="toep-opt" name="trillen"${o.trillen ? ' checked' : ''}>Trillen bij een tik</label>
    <label class="check"><input type="checkbox" data-change="toep-opt" name="streepjes"${o.streepjes ? ' checked' : ''}>Streepjes (turven) tonen</label></div>`;
}
function toepBoard(c) {
  const t = c.toep, p = t.potje, fx = p.spelers[t.fx];
  // Eén rij per speler: naam | strafpunten met − en + | kleine spelersklassement met − en +.
  const row = (sp, i) => {
    const af = T.isAf(p, sp), arm = !af && T.isArmoede(p, sp), stop = af || p.klaar, kl = sp.klein ?? 0, n = esc(sp.naam);
    return `<div class="tk${arm ? ' arm' : ''}${arm && t.fx === i ? ' arm-new' : ''}${af ? ' af' : ''}${p.winnaar === sp.naam ? ' win' : ''}">
      <div class="tk-name"><b class="ell">${n}</b>${af ? badge('grey', 'Eruit') : arm ? badge('red', 'Armoede') : p.winnaar === sp.naam ? badge('blue', 'Winnaar') : ''}${t.setup.streepjes && sp.punten ? `<span class="small">${turven(sp.punten)}</span>` : ''}</div>
      <div class="tk-cnt"><button class="btn ghost tk-min" data-action="toep-min" data-i="${i}" aria-label="1 strafpunt eraf bij ${n}"${sp.punten ? '' : ' disabled'}>−</button>
        <b class="tk-pts num" aria-live="polite">${sp.punten}</b>
        <button class="btn primary tk-plus" data-action="toep-plus" data-i="${i}" aria-label="1 strafpunt erbij voor ${n}"${stop ? ' disabled' : ''}>+</button></div>
      <div class="tk-cnt klein"><button class="btn ghost tk-min" data-action="toep-klein" data-i="${i}" data-d="-1" aria-label="1 punt eraf in het kleine spelersklassement bij ${n}"${kl && !stop ? '' : ' disabled'}>−</button>
        <b class="tk-pts num">${kl}</b>
        <button class="btn ghost tk-plus" data-action="toep-klein" data-i="${i}" data-d="1" aria-label="1 punt erbij in het kleine spelersklassement voor ${n}"${stop ? ' disabled' : ''}>+</button></div></div>`;
  };
  return `<div class="toep-top">
      <button class="btn ghost sm" data-action="toep-end">${icon('back')}Afsluiten</button>
      <div class="toep-mid"><b>Limiet ${LIMIET_LABEL(p.limiet)}</b>${p.armoede ? `<span class="muted small">armoede bij ${p.limiet - 1}</span>` : ''}</div>
      <button class="btn ghost sm icon-only" data-action="toep-undo" aria-label="Ongedaan maken"${p.log.length ? '' : ' disabled'}>${icon('undo')}</button>
      <button class="btn ghost sm icon-only" data-action="toep-settings" aria-label="Instellingen">${icon('gear')}</button>
    </div>
    ${p.klaar ? `<div class="card toep-done"><b>${p.winnaar ? `${esc(p.winnaar)} wint het potje!` : 'Potje klaar'}</b>
        <span class="muted small">${esc(p.spelers.filter((s) => T.isAf(p, s)).map((s) => s.naam).join(', '))} ${p.spelers.filter((s) => T.isAf(p, s)).length === 1 ? 'ligt' : 'liggen'} eruit. Verkeerd getikt? Ongedaan maken kan nog.</span>
        <div class="btn-row"><button class="btn primary" data-action="toep-again">Opnieuw spelen</button><button class="btn ghost" data-action="toep-end">Nieuw potje</button></div></div>`
      : ''}
    ${fx && T.isArmoede(p, fx) ? `<div class="toep-fx" role="status"><span>Armoede!</span><b>${esc(fx.naam)}</b></div>` : ''}
    <div class="toep-rows"><div class="tk-kop small muted"><span>Speler</span><span>Strafpunten</span><span>Kleine spelers&shy;klassement</span></div>${p.spelers.map(row).join('')}
      ${!p.klaar && p.spelers.length < T.MAX_SPELERS ? `<button class="btn ghost toep-join" data-action="toep-join-open">${icon('plus')}Speler toevoegen</button>` : ''}</div>
    <p class="muted small toep-uitleg">Het kleine spelersklassement staat los van de strafpunten (die bepalen wie het potje wint). Het telt het hele potje door, na 999 weer 0. Wat 5 punten betekenen, regelen jullie aan tafel.</p>
    ${p.klaar ? '' : `<div class="toep-bar">
      <button class="btn toep-toep" data-action="toep-toep">TOEP!</button>
      <button class="btn ghost" data-action="toep-end">Potje klaar</button>
    </div>`}`;
}
function pageToepen(c, tab = '') {
  if (tab !== '') return null;
  return page(c, { sec: 'kantine', active: 'toepen', title: 'Toepen', back: 'kantine', bare: !!c.toep.potje, body: c.toep.potje ? toepBoard(c) : toepSetup(c) });
}
// Speler toevoegen tijdens een potje: begint op 0 strafpunten en 0 in het kleine spelersklassement.
export function toepJoinSheet(c) {
  const p = c.toep.potje, team = [...new Set(kantineLeden(c).map((m) => m.first_name))].filter((n) => !p.spelers.some((s) => s.naam.toLowerCase() === n.toLowerCase())).slice(0, 16);
  return `<div class="sheet-body"><div class="sheet-head"><div class="grow"><h2>Speler toevoegen</h2><div class="muted small">Doet mee vanaf nu en begint op 0.</div></div></div>
    <form data-form="toep-join" class="toep-add" novalidate><label class="sr-only" for="toep-join-naam">Naam</label>
      <input id="toep-join-naam" type="text" name="naam" maxlength="20" placeholder="Naam" autocomplete="off" enterkeyhint="done" list="spelers">
      <button class="btn primary" type="submit">Toevoegen</button></form>
    ${team.length ? `<p class="muted small m0">Het team: tik om toe te voegen</p><div class="chips">${team.map((n) => `<button data-action="toep-join" data-naam="${esc(n)}">${esc(n)}</button>`).join('')}</div>` : ''}
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
}
export const toepSettings = (c) => `<div class="sheet-body" data-toep-settings><div class="sheet-head"><div class="grow"><h2>Instellingen</h2><div class="muted small">Gelden direct, ook voor dit potje.</div></div></div>
  ${toepOptions(c.toep.setup)}<button class="btn link" data-action="sheet-close">Sluiten</button></div>`;

// ═════════ NIEUWS ═════════
// Echte polls hebben een deadline (ms); voorbeeldpolls sluiten aan het eind van de voorbeelddag.
const pollOpen = (c, p) => (p.deadline ? Date.now() < p.deadline : p.sluit >= c.D.vandaag);
const openPolls = (c) => c.D.polls.filter((p) => pollOpen(c, p));
const pollDeadline = (p) => `${dShort(p.sluit)}${p.tijd ? ` ${p.tijd}` : ''}`;
function pollOption(c, p, o) {
  if (typeof o === 'string') return esc(o);
  const w = c.D.wedstrijden.find((x) => x.id === o.wedstrijd);
  return `${esc(nm(c, o.speler))} <span class="muted small">${o.min}' tegen ${esc(teamShort(w?.tegenstander ?? ''))}</span>`;
}

function pagePolls(c) {
  const card = (p) => {
    const open = pollOpen(c, p), mine = p.stemmen[c.meKey];
    const tally = p.tellingen ?? p.opties.map((_, i) => Object.values(p.stemmen).filter((v) => v === i).length);
    const tot = tally.reduce((a, b) => a + b, 0), max = Math.max(1, ...tally);
    const showResult = !open || mine !== undefined;
    // Open poll: elk antwoord is een knop, ook na je stem (wijzigen kan tot de deadline).
    const opt = (o, i) => {
      const inner = `<span class="grow">${pollOption(c, p, o)}${mine === i ? ` ${badge('blue', 'Jouw stem')}` : ''}</span>${showResult ? `<b class="num">${tally[i]}</b>
        <progress class="bar${tally[i] === max ? '' : ' grey'}" max="${max}" value="${tally[i]}"></progress>
        ${!p.anoniem ? `<span class="muted small voters">${Object.entries(p.stemmen).filter(([, v]) => v === i).map(([k]) => esc(sn(c, k))).join(', ')}</span>` : ''}` : ''}`;
      return open ? `<button class="opt btn-opt${mine === i ? ' mine' : ''}" data-action="poll-vote" data-id="${esc(p.id)}" data-i="${i}" aria-pressed="${mine === i}">${inner}</button>`
        : `<div class="opt${mine === i ? ' mine' : ''}">${inner}</div>`;
    };
    return `<article class="card poll"><div class="between"><h2>${esc(p.vraag)}</h2>${open ? badge('blue', 'Open') : badge('grey', 'Gesloten')}</div>
      <p class="muted small m0">${open ? `Stemmen kan tot ${esc(pollDeadline(p))}` : `Gesloten ${esc(pollDeadline(p))}`} · ${p.anoniem ? 'anoniem' : 'stemmen zichtbaar'} · ${plural(tot, 'stem', 'stemmen')}</p>
      <div class="opts">${p.opties.map(opt).join('')}</div>
      ${open ? `<p class="muted small m0">${mine === undefined ? 'Tik op een antwoord. De uitslag zie je na je stem of na het sluiten.' : 'Je kunt je stem wijzigen tot de deadline.'}</p>` : ''}
      ${c.canEdit && p.deadline ? `<div class="btn-row start"><button class="btn ghost sm" data-action="poll-del" data-id="${esc(p.id)}">${icon('x')}Poll verwijderen</button></div>` : ''}</article>`;
  };
  const closed = c.D.polls.filter((p) => !pollOpen(c, p));
  const body = `${editBar(c, `<button class="btn primary sm" data-action="poll-new">${icon('plus')}Poll maken</button>`)}
    ${openPolls(c).map(card).join('') || empty('Geen open polls.', 'poll')}
    ${h2('Gesloten')}${closed.map(card).join('') || empty('Nog geen gesloten polls.', 'poll')}`;
  return page(c, { sec: 'polls', active: 'polls', title: 'Polls', body });
}

// ═════════ MELDINGEN ═════════
const needsPositions = (c) => (c.me.role === 'speler' || c.me.role === 'spelercoach') && !c.me.pos1;
export function notifications(c) {
  const out = [];
  if (needsPositions(c)) out.push({ id: 'posities', ic: 'field', t: 'Kies je 1e en 2e positie in je profiel', href: 'profiel', d: c.today });
  const next = S.nextMatch(c.D), now = Date.now(), soon = (a) => !a.afgelast && a.start > now && a.start - now <= 864e5;
  // Rijden: vanaf 24 uur voor de aftrap tot na de wedstrijd (uitslag ingevuld of 3 uur na de aftrap). Het hele schema staat bij Rijschema.
  for (const w of c.D.wedstrijden.filter((x) => x.status !== 'gespeeld' && !x.afgelast && x.rijders.includes(c.meKey) && now >= x.start - 864e5 && now < x.start + 3 * 36e5))
    out.push({ id: `rit-${w.id}`, ic: 'car', t: `Je moet rijden naar ${teamShort(w.tegenstander)}: ${dShort(w.datum)}${w.tijd ? `, aftrap ${w.tijd}` : ''}`, href: `wedstrijd/${w.id}`, d: w.datum });
  // 24 uur van tevoren: de wedstrijd komt eraan, en per activiteit (ook wedstrijden) je aanwezigheid als je nog niet reageerde.
  for (const w of c.D.wedstrijden.filter((x) => x.status !== 'gespeeld' && soon(x)))
    out.push({ id: `wed-${w.id}`, ic: 'ball', t: `De wedstrijd ${w.odcThuis ? 'thuis' : 'uit'} tegen ${teamShort(w.tegenstander)} komt eraan${w.tijd ? `: aftrap ${w.tijd}` : ''}`, href: `wedstrijd/${w.id}`, d: w.datum });
  for (const a of S.agenda(c.D).filter((x) => soon(x) && !myReaction(c, x)))
    out.push({ id: `aanw-${a.id}`, ic: 'calendar', t: `Geef je aanwezigheid door: ${a.soort === 'wedstrijd' ? `wedstrijd tegen ${teamShort(a.wedstrijd.tegenstander)}` : a.titel} (${dShort(a.datum)}${a.tijd ? ` ${a.tijd}` : ''})`, href: actHref(a), d: a.datum });
  if (next?.gepubliceerd) out.push({ id: `ops-${next.id}`, ic: 'field', t: `De opstelling tegen ${teamShort(next.tegenstander)} is gepubliceerd`, href: 'wedstrijden', d: c.D.vandaag });
  for (const p of openPolls(c).filter((x) => x.deadline && x.stemmen[c.meKey] === undefined)) out.push({ id: `poll-${p.id}`, ic: 'poll', t: `Nieuwe poll, vul hem in: ${p.vraag}`, href: 'polls', d: c.today });
  for (const w of S.played(c.D).filter((x) => x.motm.sluit > Date.now() && !x.motm.keuze)) out.push({ id: `motm-stem-${w.id}`, ic: 'star', t: `Stem voor de Man of the Match tegen ${teamShort(w.tegenstander)}`, href: `wedstrijd/${w.id}/stemming`, d: w.datum });
  const mw = S.played(c.D).filter((x) => x.motm.winnaars.length).at(-1);
  if (mw) out.push({ id: `motm-${mw.id}`, ic: 'star', t: `Man of the Match tegen ${teamShort(mw.tegenstander)}: ${mw.motm.winnaars.map((k) => nm(c, k)).join(' en ')}`, href: `wedstrijd/${mw.id}/stemming`, d: mw.motm.sluitDatum });
  const fine = c.D.boetes.filter((b) => b.speler === c.meKey).at(-1);
  if (fine) out.push({ id: `boete-${fine.id}`, ic: 'euro', t: `Je hebt een boete gekregen: ${S.fineOf(c.D, fine).naam}`, href: `boetepot/${c.meKey}`, d: fine.datum });
  if (c.isAdmin) {
    const week = new Date(Date.now() - 7 * 864e5).toISOString();
    const nieuw = c.realMembers.filter((m) => m.role !== 'gast' && !m.is_hidden && m.created_at >= week && m.id !== c.me.id);
    if (nieuw.length) out.push({ id: `nieuw-${nieuw.length}`, ic: 'user', t: `${plural(nieuw.length, 'nieuwe aanmelding', 'nieuwe aanmeldingen')} deze week`, href: 'team', d: c.D.vandaag, admin: true });
  }
  return out.map((n) => ({ ...n, read: c.read.has(n.id) }));
}
function pageMeldingen(c) {
  const list = notifications(c);
  const body = `${list.length ? `<div class="list">${list.map((n) => `<a class="row${n.read ? '' : ' unread'}" href="#/${n.href}" data-action="note-read" data-id="${esc(n.id)}">${icon(n.ic)}
      <span class="grow"><span class="name wrap">${esc(n.t)}</span><span class="muted small">${esc(dShort(n.d))}${n.admin ? ' · alleen voor admins' : ''}</span></span>${n.read ? '' : '<span class="dot" aria-label="nieuw"></span>'}</a>`).join('')}</div>
    <button class="btn ghost block" data-action="notes-read">Alles gelezen</button>` : empty('Geen meldingen.', 'bell')}
    <p class="muted small">Meldingen staan alleen in de app; er komen geen pushmeldingen (besluit §16).</p>`;
  return page(c, { sec: null, title: 'Meldingen', kicker: 'ODC O23-3', back: 'meer', body });
}

// ═════════ PORTAAL (homepage) ═════════
export const SLOTS = ['groot', 'hoog', 'hoog', 'klein', 'klein', 'klein', 'klein'];
export const SLOT_LABEL = ['Groot vak', 'Hoog vak links', 'Hoog vak rechts', 'Klein vak 1', 'Klein vak 2', 'Klein vak 3', 'Klein vak 4'];
export const DEFAULT_HOME = ['wedstrijd_volgende', 'competitie', 'topscorers', 'training', 'boetepot', 'kratjes', 'motm'];

const mini = (label, value, sub = '') => ({ klein: true, label, value, sub });
const listRows = (rows) => `<ol class="wl">${rows.join('')}</ol>`;
const rankLi = (c, r, val) => `<li>${rk(r.rank)}<span class="grow ell">${esc(sn(c, r.key))}</span><b class="num">${val ?? r.n}</b></li>`;

// Elk onderwerp: titel, hub, in welke vakken het past, korte uitleg en de inhoud per vakgrootte.
export const WIDGETS = {
  wedstrijd_volgende: { title: 'Volgende wedstrijd', hub: 'wedstrijden', sizes: ['groot', 'klein'], desc: 'Tegenstander, datum, tijd, locatie en jouw aanwezigheid',
    render: (c, size) => { const w = S.nextMatch(c.D); if (!w) return null;
      if (size === 'klein') return mini('Volgende', esc(dShort(w.datum)), esc(teamShort(w.tegenstander)));
      return `<div class="score"><span class="team${w.odcThuis ? ' odc' : ''}">${esc(teamShort(w.thuis))}</span><span class="vs">${esc(w.tijd ?? '–')}</span><span class="team${w.odcThuis ? '' : ' odc'}">${esc(teamShort(w.uit))}</span></div>
        <p class="center m0 small"><b>${esc(dLong(w.datum))}</b></p><p class="center m0 small muted">${w.locatie.naam ? `${esc(w.locatie.naam)} · ` : ''}jij: ${statusBadge(myReaction(c, w))}</p>`; } },
  wedstrijd_laatste: { title: 'Laatste wedstrijd', hub: 'wedstrijden', sizes: ['groot', 'klein'], desc: 'Uitslag, doelpuntenmakers en Man of the Match',
    render: (c, size) => { const w = S.lastMatch(c.D); if (!w) return null;
      const score = `${w.odcThuis ? w.voor : w.tegen}-${w.odcThuis ? w.tegen : w.voor}`;
      if (size === 'klein') return mini(teamShort(w.tegenstander), `<span class="num">${score}</span>`, formChips([S.result(w)]));
      return `<div class="score"><span class="team${w.odcThuis ? ' odc' : ''}">${esc(teamShort(w.thuis))}</span><span class="res num">${score}</span><span class="team${w.odcThuis ? '' : ' odc'}">${esc(teamShort(w.uit))}</span></div>
        <p class="center m0 small">${esc(scorers(c, w))}</p>
        ${w.motm.winnaars.length ? `<p class="center m0 small muted">MotM: ${esc(w.motm.winnaars.map((k) => sn(c, k)).join(', '))}</p>` : ''}`; } },
  uitslagen: { title: 'Uitslagen', hub: 'wedstrijden', sizes: ['hoog'], desc: 'De laatste uitslagen met winst, gelijk of verlies',
    render: (c) => listRows(S.played(c.D).slice(-8).reverse().map((w) => `<li><span class="grow ell">${esc(teamShort(w.tegenstander))}</span><b class="num">${w.odcThuis ? w.voor : w.tegen}-${w.odcThuis ? w.tegen : w.voor}</b>${formChips([S.result(w)])}</li>`)) },
  vorm: { title: 'Vorm', hub: 'wedstrijden', sizes: ['klein'], desc: 'De laatste vijf uitslagen (W, G, V)',
    render: (c) => mini('Vorm', `<span class="vorm">${S.record(c.D).vorm.slice(-5).map((x) => `<i class="${x}">${x}</i>`).join('')}</span>`) },
  // Twee onderwerpen onder het pijltje (Rob 2026-12-08): de definitieve opstelling van de coaches, of je eigen opgeslagen opstelling.
  opstelling: { title: 'Opstelling wedstrijd', hub: 'wedstrijden', sizes: ['groot', 'hoog'], desc: 'De definitieve opstelling van de coaches voor de volgende wedstrijd',
    href: (c) => { const w = S.nextMatch(c.D); return w ? `wedstrijd/${w.id}/opstelling` : 'wedstrijden'; },
    render: (c, size) => {
      const w = S.nextMatch(c.D);
      return w?.gepubliceerd ? `<p class="m0 small muted">Tegen ${esc(teamShort(w.tegenstander))} · ${esc(dShort(w.datum))}</p>${pitch(c, w.basis, { ...(size === 'hoog' ? { tiny: true } : { small: true }), gn: c.lu.team[w.id]?.gasten ?? {} })}`
        : `<span class="w-empty">${w ? 'De coaches hebben de opstelling nog niet definitief gemaakt.' : 'Geen volgende wedstrijd.'}</span>`;
    } },
  opstelling_eigen: { title: 'Eigen opstelling', hub: 'wedstrijden', href: 'opstelling', sizes: ['groot', 'hoog'], desc: 'Je eigen opgeslagen opstelling',
    render: (c, size) => (c.lu.mine ? pitch(c, S.periodAt(c.lu.mine, 0), { ...(size === 'hoog' ? { tiny: true } : { small: true }), gn: c.lu.mineGasten ?? {} })
      : '<span class="w-empty">Je hebt nog geen eigen opstelling opgeslagen.</span>') },
  competitie: { title: 'Competitiestand', hub: 'statistieken', sizes: ['groot', 'hoog', 'klein'], desc: 'De stand; ODC gemarkeerd',
    render: (c, size) => { const st = S.standings(c.D), odc = st.find((t) => t.team === c.D.odc), bij = S.standDate(c.D);
      if (size === 'klein') return mini('Stand', `${odc.pos}e`, `${odc.p} punten`);
      if (size === 'groot') return compactStand(c);
      return `${listRows(st.map((t) => `<li class="${t.team === c.D.odc ? 'hl' : ''}"><span class="pos num">${t.pos}</span><span class="grow ell">${esc(teamShort(t.team))}</span><b class="num">${t.p}</b></li>`))}${bij ? `<p class="m0 small muted">t/m ${esc(dShort(bij))}</p>` : ''}`; } },
  topscorers: { title: 'Topscorers', hub: 'statistieken', red: true, sizes: ['hoog', 'klein'], desc: 'Top 8 doelpuntenmakers',
    render: (c, size) => { const r = S.ranking(S.goalCounts(c.D)).filter(known(c)); if (!r.length) return null;
      if (size === 'klein') return mini('Topscorer', esc(sn(c, r[0].key)), `${r[0].n} goals`);
      return listRows(r.slice(0, 8).map((x) => rankLi(c, x))); } },
  assists: { title: 'Assists', hub: 'statistieken', sizes: ['hoog', 'klein'], desc: 'Top 8 aangevers',
    render: (c, size) => { const r = S.ranking(S.assistCounts(c.D)).filter(known(c)); if (!r.length) return null;
      if (size === 'klein') return mini('Assists', esc(sn(c, r[0].key)), `${r[0].n} assists`);
      return listRows(r.slice(0, 8).map((x) => rankLi(c, x))); } },
  motm: { title: 'Man of the Match', hub: 'statistieken', red: true, sizes: ['hoog', 'klein'], desc: 'Laatste winnaar en de seizoensstand',
    render: (c, size) => { const w = S.played(c.D).filter((x) => x.motm.winnaars.length).at(-1); if (!w) return null;
      if (size === 'klein') return mini('MotM', esc(sn(c, w.motm.winnaars[0])), w.motm.winnaars.length > 1 ? `+${w.motm.winnaars.length - 1} gedeeld` : esc(dShort(w.datum).replace(/^\S+\s/, '')));
      return `<p class="m0 small"><b>Laatste:</b> ${esc(w.motm.winnaars.map((k) => sn(c, k)).join(', '))}</p>${listRows(S.ranking(S.motmCounts(c.D)).filter(known(c)).slice(0, 6).map((x) => rankLi(c, x, `${x.n}×`)))}`; } },
  seizoen: { title: 'Seizoen', hub: 'statistieken', sizes: ['hoog', 'klein'], desc: 'Gespeeld, winst, gelijk, verlies en doelsaldo',
    render: (c, size) => { const r = S.record(c.D);
      if (size === 'klein') return mini('Seizoen', `<span class="num">${r.w}-${r.gl}-${r.v}</span>`, 'W-G-V');
      return `${kpis([[r.g, 'Gespeeld'], [r.p, 'Punten'], [r.w, 'Winst', 'blue'], [r.v, 'Verlies', 'red']], 2)}<p class="m0 small center">Doelsaldo <b class="num">${r.dv}-${r.dt}</b></p>${formChips(r.vorm.slice(-5))}`; } },
  jouw_seizoen: { title: 'Jouw seizoen', hub: 'statistieken', sizes: ['hoog'], desc: 'Jouw wedstrijden, goals, assists en MotM',
    render: (c) => { const s = S.playerStats(c.D, c.meKey);
      return `${kpis([[s.selecties, 'Wedstr.'], [s.minuten, 'Minuten'], [s.goals, ev(s.goals, 'Goal', 'Goals'), 'red'], [s.assists, ev(s.assists, 'Assist', 'Assists'), 'blue']], 2)}<p class="m0 small center">MotM <b>${s.motm}×</b> · trainingen <b>${pct(s.training.ja, s.training.totaal)}%</b></p>`; } },
  aanwezigheid: { title: 'Aanwezigheid', hub: 'agenda', sizes: ['hoog', 'klein'], desc: 'Komende activiteiten met jouw reactie',
    render: (c, size) => { const up = upcoming(c), open = up.filter((a) => !myReaction(c, a)).length;
      if (size === 'klein') return mini('Nog reageren', `<span class="${open ? 'red' : 'blue'}">${open}</span>`, open === 1 ? 'activiteit' : 'activiteiten');
      return listRows(up.slice(0, 6).map((a) => `<li><span class="grow"><span class="ell b">${esc(a.titel)}</span><span class="muted small">${esc(dShort(a.datum))}</span></span>${statusBadge(myReaction(c, a)).replace('Geen reactie', '?').replace('Aanwezig', '✓').replace('Afwezig', '✗')}</li>`)); } },
  training: { title: 'Volgende training', hub: 'agenda', sizes: ['groot', 'klein'], desc: 'Datum, locatie en wie er komt',
    render: (c, size) => { const t = upcoming(c).find((a) => a.soort === 'training'); if (!t) return null;
      if (size === 'klein') return mini('Training', esc(dShort(t.datum).replace(/^\S+\s/, '')), esc(dLong(t.datum).split(' ')[0]));
      const n = counts(c, t);
      return `<div class="between"><div><b>${esc(dLong(t.datum))}</b><div class="muted small">${esc(t.locatie ?? 'locatie volgt')}</div></div>${statusBadge(myReaction(c, t))}</div><p class="m0 small">${countLine(n)}</p>`; } },
  rijschema: { title: 'Rijschema', hub: 'agenda', sizes: ['hoog', 'klein'], desc: 'Komende ritten; jouw rit gemarkeerd ("Mijn rit" in een klein vak)',
    render: (c, size) => { const up = c.D.wedstrijden.filter((w) => !w.odcThuis && w.status !== 'gespeeld');
      if (size === 'klein') { const mine = up.find((w) => w.rijders.includes(c.meKey)); return mini('Mijn rit', mine ? esc(dShort(mine.datum).replace(/^\S+\s/, '')) : '–', mine ? 'jij rijdt' : 'geen rit gepland'); }
      return up.length ? listRows(up.map((w) => `<li class="${w.rijders.includes(c.meKey) ? 'hl' : ''}"><span class="grow"><span class="b ell">${esc(dShort(w.datum))} · ${esc(teamShort(w.tegenstander))}</span><span class="muted small">${w.rijders.map((k) => esc(sn(c, k))).join(', ')}</span></span></li>`)) : null; } },
  selectie: { title: 'Selectie', hub: 'team', sizes: ['hoog', 'klein'], desc: 'Het aantal spelers en wie erin staan',
    render: (c, size) => { const sel = players(c);
      if (size === 'klein') return mini('Selectie', sel.length, 'spelers');
      return `<p class="m0 small"><b>${sel.length}</b> spelers</p><div class="avatars">${sel.slice(0, 12).map((m) => c.avatar(m, 'sm')).join('')}</div>`; } },
  boetepot: { title: 'Boetepot', hub: 'kantine', red: true, sizes: ['hoog', 'klein'], desc: 'Wat er in de pot zit en de stand',
    render: (c, size) => { const pot = S.finePot(c.D);
      if (size === 'klein') return mini('Boetepot', `<span class="red">${euro(pot.totaal)}</span>`, 'in de pot');
      return `<p class="m0 small">In de pot: <b class="red">${euro(pot.totaal)}</b></p>${listRows(pot.rows.filter(known(c)).slice(0, 7).map((r) => rankLi(c, r, euro(r.totaal))))}`; } },
  kratjes: { title: 'Kratjes', hub: 'kantine', sizes: ['hoog', 'klein'], desc: 'Wie aan de beurt is en daarna',
    render: (c, size) => { const o = S.crateOrder(c.D, kantineLeden(c).map((m) => m.username), (k) => nm(c, k)); if (!o.length) return null;
      if (size === 'klein') return mini('Kratje', esc(sn(c, o[0].key)), 'aan de beurt');
      return listRows(o.slice(0, 8).map((x, i) => `<li class="${i === 0 ? 'hl' : ''}"><span class="pos num">${i + 1}</span><span class="grow ell">${esc(sn(c, x.key))}</span><b class="num">${x.n}</b></li>`)); } },
  kratspin: { title: 'Krat-spin', hub: 'kantine', href: 'kratspin', sizes: ['klein'], desc: 'Laatst getrokken bijnaam; tik om zelf een biertje te trekken',
    render: (c) => { const r = c.D.kratspins.find((x) => c.byKey.has(x.speler));
      return r ? mini('Krat-spin', `<span class="k-naam${r.bijnaam === KS_BAK ? ' red' : ''}">${esc(r.bijnaam)}</span>`, `${esc(sn(c, r.speler))} · ${ksPct(r.aantal)} kans`) : mini('Krat-spin', 'Trek', 'een biertje'); } },
  toepen: { title: 'Toepen', hub: 'kantine', href: 'toepen', sizes: ['klein'], desc: 'Meteen naar het toepscherm: het lopende potje of een nieuw potje',
    render: (c) => { const p = c.toep.potje;
      if (!p) return mini('Toepen', 'Start', 'nieuw potje');
      if (p.klaar) return mini('Toepen', 'Klaar', p.winnaar ? `${esc(p.winnaar)} wint` : 'potje klaar');
      return mini('Toepen', `<span class="num">${T.actief(p).length}</span>`, 'spelers nog in'); } },
  // Darts in een klein vak (Rob 2026-12-13): wie aan de beurt is en hoeveel die nog moet, of meteen een nieuw potje.
  darts: { title: 'Darts', hub: 'kantine', href: 'darts', sizes: ['klein'], desc: 'Meteen naar de dartcounter: wie gooit en hoeveel nog, of een nieuw potje',
    render: (c) => { const p = c.darts.potje;
      if (!p) return mini('Darts', 'Start', 'nieuw potje');
      const st = DT.stand(p);
      if (st.winnaar != null) return mini('Darts', 'Klaar', `${esc(st.spelers[st.winnaar].naam)} wint`);
      const s = st.spelers[st.aan];
      return mini('Darts', `<span class="num">${s.rest}</span>`, `${esc(s.naam)} gooit`); } },
  // ODCorito (Rob 2026-12-15): de stand, en jouw eigen voorspelling (wat het hele team voorspelde staat na de aftrap op de pagina).
  odcorito_stand: { title: 'ODCorito stand', hub: 'kantine', href: 'odcorito/stand', sizes: ['hoog', 'klein'], desc: 'Het klassement; jouw plek gemarkeerd',
    render: (c, size) => { const st = odcStand(c).filter(known(c)), mij = st.find((r) => r.key === c.meKey); if (!st.length) return null;
      if (size === 'klein') return mini('ODCorito', mij ? `${mij.rank}e` : '–', mij ? plural(mij.n, 'punt', 'punten') : 'doe mee');
      return `${listRows(st.slice(0, 6).map((r) => `<li class="${r.key === c.meKey ? 'hl' : ''}">${rk(r.rank)}<span class="grow ell">${esc(sn(c, r.key))}</span><b class="num">${r.n}</b></li>`))}
        ${mij && mij.rank > 6 ? `<p class="m0 small"><b>Jij: ${mij.rank}e, ${plural(mij.n, 'punt', 'punten')}</b></p>` : ''}`; } },
  odcorito_voorspelling: { title: 'ODCorito voorspelling', hub: 'kantine', href: 'odcorito', sizes: ['hoog', 'klein'], desc: 'Jouw voorspelling voor de volgende wedstrijd en je topscorers',
    render: (c, size) => { const s = odcStatus(c), w = s.volgende;
      if (size === 'klein') return s.wedOpen ? mini('ODCorito', '<span class="red">Invullen</span>', esc(nogTijd(odcAftrap(w) - Date.now())))
        : s.topOpen ? mini('ODCorito', '<span class="red">Kiezen</span>', 'jouw topscorers')
          : s.vs ? mini('Voorspelling', `<span class="num">${odcScore(s.vs)}</span>`, `tegen ${esc(teamShort(w.tegenstander))}`)
            : s.lp ? mini('ODCorito', `<span class="num">+${s.lp.totaal}</span>`, `tegen ${esc(teamShort(s.laatste.tegenstander))}`) : null;
      const top = s.tn ? (s.tn.t ? `<p class="m0 small">Topscorers: ${odcNamen(c, s.tn.t.top)}</p>` : '<p class="m0 small"><b class="red">Topscorers nog niet gekozen</b></p>') : '';
      if (w) return `<p class="m0 small"><b>Tegen ${esc(teamShort(w.tegenstander))}</b></p><p class="m0 small muted">${esc(dShort(w.datum))}, aftrap ${esc(w.tijd)}</p>
        ${s.vs ? `<p class="m0">Uitslag <b class="num">${odcScore(s.vs)}</b> · rust <b class="num">${s.vs.rustVoor}-${s.vs.rustTegen}</b></p>`
          : `<p class="m0"><b class="red">Nog niet voorspeld</b></p><p class="m0 small muted">Kan tot de aftrap: ${esc(nogTijd(odcAftrap(w) - Date.now()))}</p>`}${top}`;
      if (s.lp) return `<p class="m0 small muted">Laatste wedstrijd tegen ${esc(teamShort(s.laatste.tegenstander))}</p><p class="m0"><b class="num">+${s.lp.totaal}</b> punten</p>
        <p class="m0 small muted">Uitslag ${s.lp.eind} · rust ${s.lp.rust} · topscorers ${s.lp.top}</p>${top}`;
      return top || null; } },
  polls: { title: 'Polls', hub: 'polls', sizes: ['hoog', 'klein'], desc: 'Open polls en of jij al stemde',
    render: (c, size) => { const op = openPolls(c);
      if (size === 'klein') return mini('Polls', op.length, op.length === 1 ? 'open poll' : 'open polls');
      return op.length ? op.map((p) => `<b>${esc(p.vraag)}</b><p class="m0 small muted">sluit ${esc(pollDeadline(p))}</p><p class="m0 small">${p.stemmen[c.meKey] !== undefined ? 'Jij hebt gestemd' : '<b class="red">Nog niet gestemd</b>'}</p>`).join('') : null; } },
  coachtaken: { title: 'Coachtaken', hub: null, sizes: ['hoog'], editOnly: true, desc: 'Wat er nog moet gebeuren (alleen voor de coach)',
    render: (c) => { const next = S.nextMatch(c.D), tr = upcoming(c).find((a) => a.soort === 'training');
      const items = [];
      if (next) items.push(['wedstrijden', `${counts(c, next).geen.length} zonder reactie voor ${teamShort(next.tegenstander)}`]);
      if (tr) items.push(['agenda', `${counts(c, tr).geen.length} zonder reactie voor de training`]);
      // Geen eigen hub: elk punt linkt naar de hub waar het geregeld wordt.
      return items.length ? listRows(items.map(([hub, t]) => `<li><a class="grow" href="#/${hub}">${esc(t)}</a>${icon('chevron')}</li>`)) : null; } },
};
const HUB_ORDER = ['wedstrijden', 'statistieken', 'agenda', 'team', 'kantine', 'polls'];

// Geldige indeling: elk vak een onderwerp dat in dat vak past. hetzelfde onderwerp mag vaker (Rob 2026-12-13);
// alleen een vak dat nog leeg of ongeldig is, krijgt een onderwerp dat er nog niet staat.
export function resolveHome(c, saved) {
  const ok = (k, size) => WIDGETS[k]?.sizes.includes(size) && (!WIDGETS[k].editOnly || c.canEdit);
  const out = [];
  SLOTS.forEach((size, i) => {
    const want = saved?.[i];
    if (want && ok(want, size)) return out.push(want);
    const fallback = [DEFAULT_HOME[i], ...Object.keys(WIDGETS)].find((k) => ok(k, size) && !out.includes(k) && !saved?.slice(i + 1).includes(k));
    out.push(fallback);
  });
  return out;
}

function widget(c, key, i, home) {
  const w = WIDGETS[key], size = SLOTS[i];
  const r = w.render(c, size);
  const inner = r === null ? `<span class="w-empty">${size === 'klein' ? 'Nog leeg' : 'Nog niets ingevuld'}</span>`
    : r?.klein ? `<span class="k-label">${esc(r.label)}</span><span class="k-value">${r.value}</span><span class="k-sub">${r.sub}</span>`
      : r;
  const head = size === 'klein' ? '' : `<span class="w-h">${esc(w.title)}</span>`;
  const href = typeof w.href === 'function' ? w.href(c) : w.href ?? w.hub;
  const pick = widgetMenu(i);
  return `<div class="w w-${size}${w.red ? ' red' : ''}">
    ${w.hub ? `<a class="w-link" href="#/${href}">` : '<div class="w-link">'}${head}<div class="w-b">${inner}</div>${w.hub ? '</a>' : '</div>'}${pick}</div>`;
}

// begroeting; de tweede regel komt een fractie later (CSS, alleen bij het openen van de pagina)
function begroeting(c) {
  const h = new Date().getHours(), g = h < 12 ? 'Goedemorgen' : h < 18 ? 'Goedemiddag' : 'Goedenavond', n = upcoming(c)[0];
  return `<div class="greet"><h1 class="line">${g}, ${esc(c.me.first_name)}</h1>${n ? `<p class="line muted m0">${esc(n.titel)} · ${esc(dShort(n.datum))}${n.tijd ? `, ${esc(String(n.tijd).slice(0, 5))}` : ''}</p>` : ''}</div>`;
}

export function portaal(c) {
  const home = resolveHome(c, c.home);
  return `${begroeting(c)}
    ${needsPositions(c) ? `<a class="pinned" href="#/profiel">${icon('field')}<span class="grow"><b>Kies je posities</b><span class="small">Geef in je profiel je 1e en 2e positie op; daarmee begint de opstelling.</span></span></a>` : ''}
    <div class="portal">${home.map((k, i) => widget(c, k, i, home)).join('')}</div>`;
}

// eigen keuzelijst per vak (Rob 2026-12-13, i.p.v. de kiezer van de telefoon): het pijltje opent een lijst
// in de stijl van de app met alleen de onderwerpen die in dít vak passen, gegroepeerd per hub; het gekozen onderwerp is rood.
const widgetMenu = (slot) => `<button type="button" class="w-menu" data-action="w-pick" data-slot="${slot}" aria-haspopup="listbox" aria-expanded="false"
    aria-label="Kies de inhoud van ${esc(SLOT_LABEL[slot].toLowerCase())}">${icon('down')}</button>`;
export function widgetChoices(c, slot) {
  const size = SLOTS[slot], cur = resolveHome(c, c.home)[slot];
  const opts = Object.entries(WIDGETS).filter(([, w]) => w.sizes.includes(size) && (!w.editOnly || c.canEdit));
  const groups = [...HUB_ORDER, null].map((h) => [h ? SECTIONS[h].title : 'Overig', opts.filter(([, w]) => w.hub === h)]).filter(([, l]) => l.length);
  return `<div class="wpop-h">${esc(SLOT_LABEL[slot])}</div>${groups.map(([t, l]) => `<div role="group" aria-label="${esc(t)}"><div class="wpop-g" aria-hidden="true">${esc(t)}</div>
    ${l.map(([k, w]) => `<button type="button" role="option" class="wpop-o" aria-selected="${k === cur}" data-action="w-choose" data-slot="${slot}" data-k="${k}">
      <span class="grow"><b>${esc(w.title)}</b><span class="small">${esc(w.desc)}</span></span>${k === cur ? icon('check') : ''}</button>`).join('')}</div>`).join('')}`;
}

// ═════════ MEER (alle secties, zoals het zijmenu van FM) ═════════
export function meer(c, extra) {
  const secs = Object.entries(SECTIONS).map(([k, s]) => `<a class="row secrow" href="#/${k}">${icon(s.icon)}<span class="grow"><b>${esc(s.title)}</b><span class="muted small">${esc(s.desc)}</span></span>${icon('chevron')}</a>`).join('');
  return `<header class="sec"><div class="sec-row"><span class="sec-ic">${icon('menu')}</span><div class="grow"><span class="kicker">ODC O23-3</span><h1>Meer</h1></div></div></header>
    <div class="pg">${h2('Secties')}<div class="list">${secs}</div>${extra}</div>`;
}

// ═════════ Router voor de secties ═════════
export function sectionRoute(c, r) {
  const [a, b, x] = r;
  const one = (html) => (html ? { html, nav: SECTIONS[navSec(a)]?.nav ?? 'meer' } : null);
  switch (a) {
    case 'wedstrijden': return one(b === 'programma' ? listProgramma(c) : b ? null : hubWedstrijden(c));
    case 'wedstrijd': return one(matchCard(c, b, x ?? ''));
    case 'opstelling': return b ? { redirect: '#/opstelling' } : one(pageOpstelling(c)); // oude tab 'Volgende wedstrijd'
    case 'statistieken': return one(hubStatistieken(c));
    case 'competitie': return one(pageCompetitie(c, b ?? ''));
    case 'topscorers': case 'assists': return one(pageRanking(c, a));
    case 'kaarten': return one(pageKaarten(c));
    case 'motm': return one(pageMotm(c));
    case 'seizoen': return one(pageSeizoen(c, b ?? ''));
    case 'agenda': return one(b === 'lijst' ? listAgenda(c) : b ? null : hubAgenda(c));
    case 'activiteit': return one(pageActiviteit(c, b));
    case 'rijschema': return one(pageRijschema(c));
    case 'team': return one(hubTeam(c));
    case 'selectie': return one(listSelectie(c, b ?? ''));
    case 'speler': return one(pageSpeler(c, b));
    case 'kantine': return one(hubKantine(c));
    case 'boetepot': return one(pageBoetepot(c, b ?? ''));
    case 'kratjes': return one(pageKratjes(c));
    case 'kratspin': return one(pageKratspin(c));
    case 'toepen': return one(pageToepen(c, b ?? ''));
    case 'darts': return one(pageDarts(c));
    case 'odcorito': return one(pageOdcorito(c, b ?? ''));
    case 'nieuws': return { redirect: '#/polls' }; // oude links en bladwijzers
    case 'polls': return one(pagePolls(c));
    case 'meldingen': return { html: pageMeldingen(c), nav: 'meer' };
    default: return null;
  }
}
const NAV_OF = { wedstrijd: 'wedstrijden', opstelling: 'wedstrijden', competitie: 'statistieken', topscorers: 'statistieken', assists: 'statistieken', kaarten: 'statistieken', motm: 'statistieken', seizoen: 'statistieken',
  activiteit: 'agenda', rijschema: 'agenda', selectie: 'team', speler: 'team', boetepot: 'kantine', kratjes: 'kantine', kratspin: 'kantine', toepen: 'kantine', odcorito: 'kantine' };
const navSec = (a) => NAV_OF[a] ?? a;

// ═════════ OPSTELLING (eigen opstelling: iedereen; wedstrijdkaart: coaches maken hem definitief) ═════════
// Drie periodes (Wissel 3 vervalt, Rob 2026-12-15); de opgeslagen lijst heeft er 4, de laatste altijd leeg.
export const PERIODES = ['Begin', 'Wissel 1', 'Wissel 2'];
const PERIODE_LANG = ['Begin wedstrijd', 'Wisselbeurt 1', 'Wisselbeurt 2'];
// Gekozen periode in de editor (een oude keuze voor Wissel 3 valt terug op Wissel 2).
export const luPer = (c) => Math.min(Number(c.ui.per ?? 0), PERIODES.length - 1);
const POS_LABEL = Object.fromEntries(S.POSITIES);
const gasten = (c) => c.members.filter((m) => m.role === 'gast');
const keyOf = (m) => m.username ?? `gast:${m.first_name.match(/(\d+)$/)?.[1]}`;
// Naam in de opstelling: een gastplek met een ingevulde naam heet zo, verder de gewone naam.
const lsn = (c, k, gn) => gn?.[k] || sn(c, k);
const lnm = (c, k, gn) => gn?.[k] || nm(c, k);

// Start: het voorstel uit de voorkeursposities (op naam bij dezelfde keus). Bij een wedstrijd: wie Aanwezig zei, anders iedereen.
function startLineup(c, w) {
  const wie = players(c).filter((m) => !w || w.reacties[m.username] === 'ja').sort((a, b) => fullName(a).localeCompare(fullName(b), 'nl'));
  return [S.proposeLineup(c.D.formatie, wie.map((m) => ({ key: m.username, pos1: m.pos1, pos2: m.pos2 }))), null, null, null];
}
const matchOf = (c, key) => (key.startsWith('card:') ? c.D.wedstrijden.find((x) => x.id === key.slice(5)) : null);
// Wat de coach op de wedstrijdkaart als basis heeft: zijn eigen concept, anders de definitieve.
const cardSaved = (c, id) => c.lu.concepts[id]?.[c.meKey] ?? c.lu.team[id] ?? null;
export const freshLineup = (c, key) => startLineup(c, matchOf(c, key));
// Wat er op het scherm staat: niet-opgeslagen wijzigingen, anders het opgeslagen, anders het voorstel.
export function lineupDraft(c, key) {
  if (c.luDraft[key]) return c.luDraft[key];
  const saved = key === 'mine' ? c.lu.mine : cardSaved(c, key.slice(5))?.periodes;
  return saved ?? freshLineup(c, key);
}
export function lineupGasten(c, key) {
  if (c.luGast[key]) return c.luGast[key];
  return (key === 'mine' ? c.lu.mineGasten : cardSaved(c, key.slice(5))?.gasten) ?? {};
}

function subsList(c, periodes, gn) {
  const n = (k) => esc(lsn(c, k, gn));
  const rows = [];
  for (let i = 1; i < PERIODES.length; i++) {
    const d = S.subsBetween(S.periodAt(periodes, i - 1), S.periodAt(periodes, i), c.D.formatie);
    const items = [
      ...d.wissels.map((x) => `<div class="row static">${icon('swap')}<span class="grow"><span class="name"><span class="in">▲</span> ${n(x.in)} <span class="muted">voor</span> <span class="out">▼</span> ${n(x.uit)}</span><span class="muted small">${esc(x.plek)}</span></span></div>`),
      ...d.erin.map((x) => `<div class="row static">${icon('swap')}<span class="grow"><span class="name"><span class="in">▲</span> ${n(x.key)}</span><span class="muted small">erin op ${esc(x.plek)} (plek was leeg)</span></span></div>`),
      ...d.eruit.map((x) => `<div class="row static">${icon('swap')}<span class="grow"><span class="name"><span class="out">▼</span> ${n(x.key)}</span><span class="muted small">eruit, ${esc(x.plek)} blijft leeg</span></span></div>`),
      ...d.verschoven.map((x) => `<div class="row static">${icon('field')}<span class="grow"><span class="name">${n(x.key)}</span><span class="muted small">schuift van ${esc(x.van)} naar ${esc(x.naar)}</span></span></div>`),
    ];
    rows.push(`${h2(PERIODE_LANG[i])}${items.length ? `<div class="list">${items.join('')}</div>` : `<p class="muted small m0">${periodes[i] ? 'Geen wissels.' : 'Niet ingevuld: zelfde als de vorige.'}</p>`}`);
  }
  return rows.join('');
}

// Het veld: in de editor zijn de plekken knoppen (tikken of slepen), anders alleen weergave.
function luPitch(c, veld, edit, sel, gn) {
  return `<div class="pitch${edit ? ' edit' : ''}"${edit ? '' : ' role="img" aria-label="Opstelling"'}>
    <i class="pl-line"></i><i class="pl-circle"></i><i class="pl-box pl-top"></i><i class="pl-box pl-bot"></i>
    ${c.D.formatie.map((p) => {
      const k = veld[p], inner = k ? `${av(c, k, 'pl-av')}<span class="pl-n">${esc(lsn(c, k, gn))}</span>` : `<span class="pl-empty">${esc(p)}</span><span class="pl-n">leeg</span>`;
      return edit ? `<button type="button" class="pl p-${p}${sel?.slot === p ? ' sel' : ''}" data-pick data-slot="${p}" aria-label="${esc(p)}: ${esc(k ? lnm(c, k, gn) : 'leeg')}">${inner}</button>`
        : `<span class="pl p-${p}">${inner}</span>`;
    }).join('')}
  </div>`;
}

// De bank. Bij een wedstrijd ingedeeld naar aanwezigheid, bij de eigen opstelling gewoon alle spelers.
function luBench(c, veld, edit, sel, w, gn) {
  const op = new Set(Object.values(veld));
  const groups = w ? [['Aanwezig', 'ja'], ['Geen reactie', undefined], ['Afwezig', 'nee']].map(([t, r]) => [t, players(c).filter((m) => w.reacties[m.username] === r)])
    : [['Spelers', players(c)]];
  groups.push(['Gastplekken', gasten(c)]);
  const chip = (m) => {
    const k = keyOf(m), cls = w?.reacties[k] === 'nee' ? ' nee' : '';
    const inner = `${c.avatar(m, 'sm')}<span>${esc(gn?.[k] || shortName(m, c.members))}</span>${m.pos1 ? `<span class="pos">${esc(m.pos1)}/${esc(m.pos2)}</span>` : ''}`;
    return edit ? `<button type="button" class="bench${cls}${sel?.key === k && !sel.slot ? ' sel' : ''}" data-pick data-key="${esc(k)}" aria-label="${esc(gn?.[k] || fullName(m))}">${inner}</button>`
      : `<span class="bench${cls}">${inner}</span>`;
  };
  return groups.map(([t, l]) => { const rest = l.filter((m) => !op.has(keyOf(m))); return rest.length ? `${h2(t, ` <span class="muted">(${rest.length})</span>`)}<div class="benchrow">${rest.map(chip).join('')}</div>` : ''; }).join('');
}

// Editor of weergave van een opstelling met 3 periodes (Begin, Wissel 1, Wissel 2). gn: namen van de gastplekken.
export function lineupEditor(c, key, periodes, { edit, buttons = '', w = null, gn = {} }) {
  const per = luPer(c), veld = S.periodAt(periodes, per), sel = edit && c.luSel?.lu === key ? c.luSel : null;
  const zelfde = per > 0 && !periodes[per];
  const gastNamen = edit && gasten(c).length ? `<div class="card gast-namen">${h2('Namen gastspelers', ' <span class="muted small">optioneel</span>')}
      ${gasten(c).map((m) => { const k = keyOf(m); return `<label>${esc(fullName(m))}<input type="text" maxlength="30" data-change="lu-gast" data-key="${esc(k)}" value="${esc(gn[k] ?? '')}" placeholder="Naam"></label>`; }).join('')}
    </div>` : '';
  return `<div data-lu="${esc(key)}">
    ${chips('per', String(per), PERIODES.map((l, i) => [String(i), l]))}
    <p class="muted small m0">${esc(PERIODE_LANG[per])}${zelfde ? ' · zelfde als de vorige periode' : ''} · 4-3-3${edit ? ' · tik op twee spelers om te ruilen, of sleep' : ''}</p>
    ${luPitch(c, veld, edit, sel, gn)}
    ${edit && per > 0 ? (zelfde ? `<button class="btn ghost sm" data-action="lu-fill" data-per="${per}">Vastleggen zonder wissels</button>`
      : `<button class="btn ghost sm" data-action="lu-reset" data-per="${per}">Zelfde als ${esc(PERIODE_LANG[per - 1].toLowerCase())}</button>`) : ''}
    <div class="lu-bench"${edit ? ' data-pick data-bench' : ''}>${luBench(c, veld, edit, sel, w, gn)}</div>
    ${gastNamen}
    ${buttons}
    ${h2('Wissels')}${subsList(c, periodes, gn)}
  </div>`;
}

// Wedstrijden › Opstelling: ieders eigen opstelling om mee te schuiven, los van aanwezigheid.
function pageOpstelling(c) {
  const dirty = !!(c.luDraft.mine || c.luGast.mine);
  const body = `<p class="muted small">Jouw eigen opstelling om mee te schuiven: alle spelers en drie gastplekken. Alleen jij ziet hem; wissels zijn niet verplicht.</p>
    ${lineupEditor(c, 'mine', lineupDraft(c, 'mine'), { edit: true, gn: lineupGasten(c, 'mine'), buttons: `<div class="btn-row start">
      <button class="btn primary" data-action="lu-save" data-key="mine"${dirty ? '' : ' disabled'}>${dirty ? 'Opslaan' : 'Opgeslagen'}</button>
      <button class="btn ghost" data-action="lu-new" data-key="mine">Opnieuw beginnen</button></div>` })}`;
  return page(c, { sec: 'wedstrijden', active: 'opstelling', title: 'Opstelling', back: 'wedstrijden', body });
}

// Wedstrijdkaart › Opstelling. Spelers zien alleen de definitieve; coaches maken concepten en maken hem definitief.
function cardLineup(c, w) {
  const def = c.lu.team[w.id];
  const view = (t, k) => lineupEditor(c, k, t.periodes, { edit: false, w, gn: t.gasten });
  if (!c.canEdit || w.afgelast) {
    return def ? `<p class="muted small">Definitief gemaakt door de coach · 4-3-3</p>${view(def, `view:${w.id}`)}`
      : empty(w.afgelast ? 'Deze wedstrijd is afgelast.' : 'De coach heeft de opstelling nog niet definitief gemaakt.', 'field');
  }
  const key = `card:${w.id}`, periodes = lineupDraft(c, key), dirty = !!(c.luDraft[key] || c.luGast[key]);
  const mine = c.lu.concepts[w.id]?.[c.meKey];
  const mist = [1, 2].filter((i) => !periodes[i]);
  const others = Object.entries(c.lu.concepts[w.id] ?? {}).filter(([k]) => k !== c.meKey);
  const open = others.find(([k]) => k === c.ui[`cv_${w.id}`]);
  const tijd = (iso) => new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return `<div class="card between"><span class="small">${def ? 'Definitief: iedereen ziet deze opstelling.' : 'Nog niet definitief: spelers zien nog niets.'}${mine ? `<br><span class="muted">Jouw concept: ${esc(tijd(mine.updated_at))}</span>` : ''}</span>
      ${def ? badge('blue', 'Definitief') : badge('grey', 'Concept')}</div>
    ${lineupEditor(c, key, periodes, { edit: true, w, gn: lineupGasten(c, key), buttons: `${dirty ? '<p class="small m0"><b class="red">Niet opgeslagen wijzigingen</b></p>' : ''}
      <p class="muted small m0">${mist.length ? `Definitief maken kan als wisselbeurt 1 en 2 zijn ingevuld; nog niet ingevuld: ${mist.map((i) => `wisselbeurt ${i}`).join(' en ')}.` : 'Definitief maken: daarna ziet iedereen de opstelling en wisselbeurten.'}</p>
      <div class="btn-row start">
        <button class="btn ghost" data-action="lu-concept" data-key="${key}">Opslaan als concept</button>
        <button class="btn primary" data-action="lu-publish" data-key="${key}">${def ? 'Opnieuw definitief maken' : 'Definitief maken'}</button>
        <button class="btn ghost" data-action="lu-new" data-key="${key}">Opnieuw (voorstel)</button></div>` })}
    ${h2('Concepten van andere coaches')}
    ${others.length ? `<div class="list">${others.map(([k, t]) => `<div class="row static">${av(c, k)}<span class="grow"><span class="name">${esc(nm(c, k))}</span><span class="muted small">${esc(tijd(t.updated_at))}</span></span>
      <button class="btn ghost sm" data-action="ui" data-k="cv_${w.id}" data-v="${open?.[0] === k ? '' : esc(k)}">${open?.[0] === k ? 'Sluiten' : 'Bekijken'}</button></div>`).join('')}</div>` : '<p class="muted small">Nog geen concepten van andere coaches.</p>'}
    ${open ? `<div class="card">${h2(`Concept van ${nm(c, open[0])}`)}${view(open[1], `view:${w.id}:${open[0]}`)}
      <button class="btn ghost" data-action="lu-take" data-key="${key}" data-from="${esc(open[0])}">Overnemen in mijn opstelling</button></div>` : ''}`;
}
