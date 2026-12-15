// ODC Team App: inloggen/aanmelden, portaal (homepage), secties met hubs en eindpagina's (pages.js),
// profiel en beheer (rollen, admin, teamcode, archiveren, logboek).
// Alle rechten worden in de database afgedwongen; wat hier verborgen wordt is alleen presentatie.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/+esm';
import { SUPABASE_URL, SUPABASE_KEY, EMAIL_DOMAIN } from './config.js';
import { fullName, avatarLetters } from './names.js';
import { esc, icon, dShort, euro2 } from './html.js';
import { BASIS } from './basis.js';
import { KS_BAK, ksKlok, sectionRoute, portaal, meer, notifications, resolveHome, widgetChoices, WIDGETS, lineupDraft, lineupGasten, freshLineup, luPer, PERIODES, attendanceSheet, toepSettings, toepJoinSheet, dartsUitSheet, dartsNamen } from './pages.js';
import { periodAt, moveInLineup, POSITIES, standings, ruststand, liniesVanSpeler, spelActies, LINIE_NAAM } from './stats.js';
import * as T from './toep.js';
import * as DT from './darts.js';
import { planFor, contextFor, FINE_ROLES } from './doncarlo.js';
import * as FX from './fx.js'; // bewegings- en gevoelseffecten

const sb = SUPABASE_URL && SUPABASE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, flowType: 'pkce' } })
  : null;
// Zichtbaar welke database deze dev-versie gebruikt (eerste vier tekens van het projectadres).
document.getElementById('devbadge').textContent = `DEV · ${new URL(SUPABASE_URL).hostname.slice(0, 4)}`;
const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const USERNAME = /^[a-z0-9._-]{3,20}$/;
const MIN_PASSWORD = 8;
const ROLE_LABEL = { speler: 'Speler', spelercoach: 'Spelercoach', coach: 'Coach', trainer: 'Trainer', gast: 'Gast' };
const MEMBER_COLS = 'id,user_id,username,role,is_admin,first_name,infix,last_name,nickname,photo_path,must_change_password,archived_at,created_at,is_hidden,pos1,pos2';

const state = {
  session: null, me: null, team: null, members: [],
  photoUrls: new Map(),     // photo_path → signed URL
  authView: 'login',        // login | signup
  pendingPhoto: null,       // foto gekozen bij aanmelden, upload na eerste login
  adminFilter: 'alle', adminQuery: '',
  demo: structuredClone(BASIS), // teamgegevens; refresh() vult ze uit de database
  ui: {},                   // filters en tabbladen van de pagina's
  home: null,               // eigen indeling van de homepage (member_prefs), null = standaard
  read: new Set(),          // gelezen meldingen (per account, tabel notification_reads)
  lastRoute: null,
  navHint: null,            // soort schermwissel van de laatste tik ({ dir, t })
  oauthError: null,         // foutmelding na terugkomst van Google
  lu: { mine: null, mineGasten: {}, team: {}, concepts: {} }, // opgeslagen opstellingen (spelers als sleutel: gebruikersnaam of 'gast:N')
  luDraft: {},              // niet-opgeslagen opstellingen: 'mine' of 'card:<wedstrijd>' (concept van de coach)
  luGast: {},               // niet-opgeslagen gastnamen, zelfde sleutels
  luSel: null,              // gekozen plek of speler bij tikken
  toep: T.load(localStorage), // toep-scorebord: alleen op dit toestel
  darts: { ...DT.load(localStorage), invoer: '', fout: null }, // dartcounter: alleen op dit toestel
  spin: null,               // krat-spin: { id, krat, pak, bijnaam, aantal, fase, label, opgekomen, einde } van je lopende spin
  motmEdit: null,           // wedstrijd-id waarvan je je MotM-keuze aan het wijzigen bent
  dc: { tekst: '', melding: null, plan: null, done: null }, // Don Carlo: de zin, wat hij niet begreep, het voorstel, het laatste resultaat (met ongedaan maken)
};


// Onderbalk (concept 2026-12-07): Team, Kantine en Polls staan onder Meer en op de homepage.
const NAV = [
  ['home', '#/', 'Home', 'home'],
  ['wedstrijden', '#/wedstrijden', 'Wedstrijden', 'ball'],
  ['statistieken', '#/statistieken', 'Stats', 'chartbar'],
  ['agenda', '#/agenda', 'Agenda', 'calendar'],
  ['meer', '#/meer', 'Meer', 'menu'],
];

// ───────── Hulpjes ─────────
function toast(msg, isError = false) { FX.toast(document.getElementById('toast'), msg, isError); } // zachte in/uit, pauze bij hover
// Databasefouten zijn al Nederlands (raise exception …); netwerkfouten vertalen we.
function errText(e) {
  const m = e?.message ?? String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Geen verbinding. Probeer het opnieuw.';
  if (/JWT|session/i.test(m)) return 'Je sessie is verlopen. Log opnieuw in.';
  return m.charAt(0).toUpperCase() + m.slice(1);
}
// Voer een actie uit met de knop uitgeschakeld en een nette foutmelding.
async function busy(btn, fn, label = 'Bezig…') {
  const plain = btn && !btn.children.length ? btn.textContent : null; // knoptekst wisselt zacht naar 'Bezig…' (alleen knoppen zonder icoon)
  if (btn) btn.disabled = true;
  if (plain) FX.swapText(btn, label);
  try { return await fn(); } catch (e) { console.error(e); toast(errText(e), true); return undefined; }
  finally { if (btn?.isConnected) { btn.disabled = false; if (plain) FX.swapText(btn, plain); } }
}
const must = ({ data, error }) => { if (error) throw error; return data; };
const fmtDate = (iso) => new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const byName = (a, b) => a.first_name.localeCompare(b.first_name, 'nl') || (a.last_name ?? '').localeCompare(b.last_name ?? '', 'nl');
const memberById = (id) => state.members.find((m) => m.id === id);
const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

function avatar(m, cls = '') {
  const url = m?.photo_path && state.photoUrls.get(m.photo_path);
  return `<span class="avatar ${cls}">${url ? `<img src="${esc(url)}" alt="">` : esc(avatarLetters(m))}</span>`;
}
const roleBadge = (m) => `<span class="badge ${m.role === 'coach' || m.role === 'trainer' ? 'red' : m.role === 'gast' ? 'grey' : 'blue'}">${ROLE_LABEL[m.role]}</span>`;

// Profielfoto verkleinen in de browser (max 512 px, JPEG): klein opslaan en geen EXIF/locatie meesturen.
async function resizePhoto(file, max = 512) {
  if (!file.type.startsWith('image/')) throw new Error('Kies een afbeelding');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((ok, fail) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => fail(new Error('Deze foto kan niet worden geopend')); i.src = url; });
    const s = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement('canvas');
    c.width = Math.round(img.naturalWidth * s); c.height = Math.round(img.naturalHeight * s);
    c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
    return await new Promise((ok, fail) => c.toBlob((b) => (b ? ok(b) : fail(new Error('Foto verkleinen mislukt'))), 'image/jpeg', 0.85));
  } finally { URL.revokeObjectURL(url); }
}
async function uploadMyPhoto(file) {
  const blob = await resizePhoto(file);
  const path = `${state.session.user.id}/foto-${Date.now()}.jpg`;
  must(await sb.storage.from('avatars').upload(path, blob, { contentType: 'image/jpeg', upsert: false }));
  const old = state.me?.photo_path;
  must(await sb.rpc('set_my_photo', { p_path: path }));
  if (old) await sb.storage.from('avatars').remove([old]); // oude foto opruimen; mislukt = alleen wat opslag
}

// ───────── Opstarten ─────────
async function boot() {
  // DEV-ONLY: geen eigen service worker (die van de live app dekt dit pad al, netwerk-eerst)
  if (!sb) { app.innerHTML = authFrame('<p class="notice">De app is nog niet gekoppeld aan de database.</p>'); return; }
  state.session = (await sb.auth.getSession()).data.session; // wisselt ook een ?code= van Google in
  readOAuthReturn();
  // Alleen bij een andere gebruiker opnieuw laden (niet bij elke tokenverversing).
  // setTimeout: geen Supabase-aanroepen binnen deze callback (kan anders vastlopen).
  sb.auth.onAuthStateChange((_event, session) => {
    const changed = session?.user?.id !== state.session?.user?.id;
    state.session = session;
    if (changed) setTimeout(start, 0);
  });
  window.addEventListener('hashchange', render);
  document.addEventListener('click', onClick);
  document.addEventListener('submit', onSubmit);
  document.addEventListener('change', onChange);
  document.addEventListener('pointerdown', onPointerDown);
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', onPointerUp);
  document.addEventListener('pointercancel', onPointerCancel);
  document.addEventListener('input', onInput);
  // effecten
  document.addEventListener('focusout', onBlur);
  document.addEventListener('pointermove', FX.tilt);
  document.addEventListener('pointerout', FX.tiltEnd);
  document.addEventListener('click', (e) => {
    if (!e.target.closest('.fab-main, .fab-i')) closeFab();
    // Tab, subtab of terugknop: dat bepaalt hoe de volgende pagina binnenkomt (zie navDir)
    const a = e.target.closest?.('a[href^="#"]');
    const dir = !a ? null : a.closest('.nav, .subnav, .tabs') ? 'swap' : a.classList.contains('back') ? 'back' : null;
    state.navHint = dir ? { dir, t: Date.now() } : null;
  }, true);
  FX.sheetSwipe(sheet);
  tabSwipe();
  await start();
}

// Links/rechts vegen wisselt tussen de hoofdtabs (Home … Meer), zoals Instagram.
// Niet bij: open venster, invoer, horizontaal scrollbare delen, kaartjes/lijsten die zelf slepen, of een pagina met terugknop.
function tabSwipe() {
  let s = null;
  const blocked = (el) => {
    for (let n = el; n && n !== document.body; n = n.parentElement) {
      if (n.matches?.('input, textarea, select, video, [data-lu], .tabs, .subnav, dialog')) return true;
      if (n.scrollWidth > n.clientWidth + 2 && ['auto', 'scroll'].includes(getComputedStyle(n).overflowX)) return true;
    }
    return false;
  };
  document.addEventListener('touchstart', (e) => {
    s = e.touches.length === 1 && !sheet.open && !blocked(e.target) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, t: Date.now() } : null;
  }, { passive: true });
  document.addEventListener('touchcancel', () => { s = null; }, { passive: true });
  document.addEventListener('touchend', (e) => {
    if (!s) return;
    const t = e.changedTouches[0], dx = t.clientX - s.x, dy = t.clientY - s.y, ms = Date.now() - s.t; s = null;
    if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5 || ms > 600) return;
    if (document.querySelector('main .back')) return; // diepere pagina: geen tabwissel
    const cur = document.querySelector('.nav [aria-current]')?.getAttribute('href');
    const i = NAV.findIndex(([, href]) => href === cur);
    const next = NAV[i + (dx < 0 ? 1 : -1)];
    if (i < 0 || !next) return;
    state.navHint = { dir: 'swap', t: Date.now() };
    location.hash = next[1];
  }, { passive: true });
}

// Na Google: ?code=… of een fout (in query of hash) uit de adresbalk halen, zodat de router #/… houdt.
const GOOGLE_ERRORS = {
  signup_disabled: 'Dit Google-account hoort nog niet bij een teamaccount. Log in met je gebruikersnaam en koppel Google in je profiel.',
  identity_already_exists: 'Dit Google-account is al gekoppeld aan een ander teamaccount.',
  access_denied: 'Inloggen met Google is afgebroken.',
};
function readOAuthReturn() {
  const q = new URLSearchParams(location.search);
  const h = new URLSearchParams(location.hash.replace(/^#\/?/, ''));
  const code = q.get('error_code') || h.get('error_code') || q.get('error') || h.get('error');
  if (code) state.oauthError = GOOGLE_ERRORS[code] ?? (q.get('error_description') || h.get('error_description') || 'Inloggen met Google is mislukt.');
  if (location.search || code) history.replaceState(null, '', location.pathname + (code ? '#/' : location.hash));
}
const backHere = () => location.origin + location.pathname;

async function start() {
  if (!state.session) { state.me = null; return renderAuth(); }
  if (!state.me) app.innerHTML = FX.skeleton(); // skeleton tijdens laden
  try { await loadCore(); } catch (e) {
    console.error(e);
    app.innerHTML = authFrame(`<p class="notice">${esc(errText(e))}</p><button class="btn primary block" data-action="retry">Opnieuw proberen</button>`);
    return;
  }
  if (!state.me) return renderNoMember();
  if (!state.me.is_admin) { location.replace('../'); return; } // DEV-ONLY: alleen admins (de database blijft de echte slotbewaker)
  if (state.pendingPhoto) {
    const f = state.pendingPhoto; state.pendingPhoto = null;
    await busy(null, async () => { await uploadMyPhoto(f); await loadCore(); });
  }
  if (state.me.must_change_password) return renderForcePassword();
  render();
  moveOldReads();
  if (state.oauthError) { toast(state.oauthError, true); state.oauthError = null; }
}

async function loadCore() {
  const [team, members, prefs, attendance, activities, teamLineups, myLineup, crates, results, goals, corrections, reads, fineTypes, fines, cards, polls, pollVotes, pollCounts, matches, league, concepts, motmRounds, motmMine, drivers, spins, spelCorr, spelActs, odcRows, odcTops] = await Promise.all([
    sb.from('team').select('name').maybeSingle().then(must),
    sb.from('members').select(MEMBER_COLS).then(must),
    // Indeling is cosmetisch: lukt het laden niet, dan gewoon de standaardindeling.
    sb.from('member_prefs').select('home').maybeSingle().then(({ data, error }) => { if (error) console.warn(error); return data; }),
    sb.from('attendance').select('member_id,activiteit_id,status').then(must),
    sb.from('activities').select('id,soort,titel,datum,tijd,locatie,afgelast,reeks').order('datum').order('tijd').then(must),
    sb.from('team_lineups').select('wedstrijd_id,periodes,gasten').eq('definitief', true).then(must),
    sb.from('my_lineups').select('periodes,gasten').maybeSingle().then(must),
    sb.from('crates').select('member_id,datum,door').order('id').then(must),
    sb.from('match_results').select('wedstrijd_id,voor,tegen,tegen_h1').then(must),
    sb.from('match_goals').select('wedstrijd_id,nr,door,assist,helft,periode,assist_periode').order('nr').then(must),
    sb.from('stat_corrections').select('member_id,goals,assists,geel,rood').then(must),
    sb.from('notification_reads').select('note_id').then(must),
    sb.from('fine_types').select('id,naam,bedrag,kaart').order('volgorde').then(must),
    sb.from('fines').select('id,member_id,type_id,naam,bedrag,datum,door,wedstrijd_id').order('id').then(must),
    sb.from('match_cards').select('wedstrijd_id,nr,member_id,kleur,helft').order('nr').then(must),
    sb.from('polls').select('id,vraag,opties,sluit_datum,sluit_tijd,anoniem,door,created_at').order('created_at', { ascending: false }).then(must),
    sb.from('poll_votes').select('poll_id,member_id,optie').then(must),
    sb.rpc('poll_counts').then(must),
    sb.from('matches').select('id,datum,tijd,tegenstander,thuis,locatie,afgelast').order('datum').order('tijd').then(must),
    sb.from('league_matches').select('id,datum,tijd,thuis,uit,voor,tegen').order('datum').order('tijd').then(must),
    // alleen coaches krijgen rijen terug (RLS)
    sb.from('lineup_concepts').select('wedstrijd_id,member_id,periodes,gasten,updated_at').then(must),
    sb.rpc('motm_stand').then(must),
    sb.from('motm_votes').select('wedstrijd_id,keuze').then(must), // RLS: alleen je eigen stem
    sb.from('match_drivers').select('wedstrijd_id,member_id').then(must),
    sb.from('krat_spins').select('member_id,bijnaam,aantal').order('id', { ascending: false }).limit(8).then(must),
    sb.from('spel_correcties').select('wedstrijd_id,updated_by,updated_at').then(must),
    sb.from('spel_acties').select('wedstrijd_id,nr,soort,member_id,linie,helft,doel_nr,kleur').order('nr').then(must),
    // RLS: voor de aftrap (of de start van de seizoenshelft) alleen je eigen keuzes, daarna die van iedereen
    sb.from('odc_voorspellingen').select('member_id,wedstrijd_id,voor,tegen,rust_voor,rust_tegen,updated_at').then(must),
    sb.from('odc_topscorers').select('member_id,helft,top1,top2,top3,gekozen_op').then(must),
  ]);
  state.read = new Set(reads.map((r) => r.note_id));
  state.team = team;
  state.home = prefs?.home ?? null;
  state.members = members.sort(byName);
  state.me = members.find((m) => m.user_id === state.session.user.id && !m.archived_at) ?? null;
  state.demo.vandaag = localDate();
  state.demo.odc = team?.name ?? state.demo.odc;
  state.demo.wedstrijden = matches.map(toMatch);
  state.demo.overige = league.map((l) => ({ ...l, tijd: l.tijd?.slice(0, 5) ?? null }));
  state.demo.activiteiten = activities.map((a) => ({ ...a, tijd: a.tijd?.slice(0, 5) ?? null,
    start: new Date(`${a.datum}T${a.tijd ?? '23:59'}`).getTime(), reacties: {} }));
  applyAttendance(attendance);
  applyLineups(teamLineups, myLineup, concepts);
  applyCratesAndResults(crates, results, goals, corrections, cards);
  applySpel(spelCorr, spelActs);
  applyOdc(odcRows, odcTops);
  const mk = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  state.demo.kratspins = spins.map((r) => ({ ...r, speler: mk.get(r.member_id) })).filter((r) => r.speler);
  applyMotm(motmRounds, motmMine);
  applyDrivers(drivers);
  applyFines(fineTypes, fines);
  applyPolls(polls, pollVotes, pollCounts);
  await loadPhotos();
}

// shortcut: links zijn 24 uur geldig; laat de app langer open staan, dan helpt herladen. Later verversen bij verlopen.
async function loadPhotos() {
  const paths = state.members.map((m) => m.photo_path).filter((p) => p && !state.photoUrls.has(p));
  if (!paths.length) return;
  const { data } = await sb.storage.from('avatars').createSignedUrls(paths, 86400);
  for (const d of data ?? []) if (d.signedUrl) state.photoUrls.set(d.path, d.signedUrl);
}

// ───────── Inloggen en aanmelden ─────────
const authFrame = (inner) => `<div class="auth"><div class="auth-logo"><img src="icons/wapen.png" alt="ODC-logo"><h1>ODC O23-3</h1></div>${inner}</div>`;

function renderAuth() {
  const oauthError = state.oauthError; state.oauthError = null;
  if (state.authView === 'signup') {
    app.innerHTML = authFrame(`
      <form data-form="signup" data-step="1" novalidate>
        <h2 class="form-title">Account maken <span class="muted small" data-stephint>Stap 1 van 2</span></h2>
        <div class="steps">
        <div class="step step1">
        <label>Gebruikersnaam <span class="hint">3 tot 20 tekens: kleine letters, cijfers, punt, - of _</span>
          <input type="text" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="20" enterkeyhint="next"></label>
        <label>Wachtwoord <span class="hint">Minimaal ${MIN_PASSWORD} tekens</span>
          <input type="password" name="password" autocomplete="new-password" required enterkeyhint="next"></label>
        <label>Wachtwoord nog een keer <input type="password" name="password2" autocomplete="new-password" required enterkeyhint="next"></label>
        <label>Teamcode <span class="hint">Krijg je van de admin via WhatsApp</span>
          <input type="text" name="code" autocapitalize="characters" autocomplete="off" spellcheck="false" required maxlength="20" enterkeyhint="go"></label>
        </div>
        <div class="step step2" inert>
        <label>Voornaam <input type="text" name="first_name" autocomplete="given-name" required maxlength="40" enterkeyhint="next"></label>
        <div class="field-row">
          <label>Tussenvoegsel <input type="text" name="infix" autocomplete="off" maxlength="20" placeholder="van, de, …" enterkeyhint="next"></label>
          <label>Achternaam <input type="text" name="last_name" autocomplete="family-name" required maxlength="60" enterkeyhint="next"></label>
        </div>
        <label>Bijnaam <span class="hint">Optioneel</span><input type="text" name="nickname" autocomplete="off" maxlength="30" enterkeyhint="done"></label>
        <label>Profielfoto <span class="hint">Optioneel, kan ook later</span><input type="file" name="photo" accept="image/*"></label>
        </div>
        </div>
        <p class="error" data-error hidden></p>
        <div class="actions">
          <button class="btn primary block" type="button" data-action="signup-next" data-s1>Volgende</button>
          <button class="btn primary block" type="submit" data-s2>Account maken</button>
          <button class="btn ghost block" type="button" data-action="signup-back" data-s2>Terug</button>
          <button class="btn link" type="button" data-action="auth-view" data-view="login">Ik heb al een account</button>
        </div>
      </form>`);
  } else {
    app.innerHTML = authFrame(`
      <form data-form="login" novalidate>
        <label>Gebruikersnaam <input type="text" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required enterkeyhint="next"></label>
        <label>Wachtwoord <input type="password" name="password" autocomplete="current-password" required enterkeyhint="go"></label>
        <p class="error" data-error ${oauthError ? '' : 'hidden'}>${esc(oauthError)}</p>
        <div class="actions">
          <button class="btn primary block" type="submit">Inloggen</button>
          <button class="btn ghost block" type="button" data-action="google-login">Inloggen met Google</button>
          <button class="btn link" type="button" data-action="auth-view" data-view="signup">Account maken</button>
        </div>
        <p class="muted small center">Inloggen met Google kan pas als je Google hebt gekoppeld in je profiel.</p>
        <p class="muted small center">Wachtwoord vergeten? Vraag de admin om een tijdelijk wachtwoord.</p>
      </form>`);
  }
}

function renderNoMember() {
  app.innerHTML = authFrame(`
    <div class="card"><p><b>Je account hoort niet (meer) bij het team.</b></p>
    <p class="muted">Is dit een vergissing? Vraag de admin om je account terug te zetten.</p></div>
    <div class="actions"><button class="btn ghost block" data-action="logout">Uitloggen</button></div>`);
}

function renderForcePassword() {
  app.innerHTML = authFrame(`
    <form data-form="force-password" novalidate>
      <h2 class="form-title">Kies een nieuw wachtwoord</h2>
      <p class="muted m0">Je bent ingelogd met een tijdelijk wachtwoord van de admin.</p>
      ${passwordFields()}
      <p class="error" data-error hidden></p>
      <button class="btn primary block" type="submit">Opslaan</button>
    </form>`);
}
const passwordFields = () => `
  <label>Nieuw wachtwoord <span class="hint">Minimaal ${MIN_PASSWORD} tekens</span>
    <input type="password" name="password" autocomplete="new-password" required></label>
  <label>Nog een keer <input type="password" name="password2" autocomplete="new-password" required></label>`;

function formError(form, msg) {
  const p = form.querySelector('[data-error]');
  p.textContent = msg ?? ''; p.hidden = !msg;
  if (msg) { // veld schudt en kleurt rood bij een fout
    const login = form.dataset.form === 'login';
    const fields = login ? form.querySelectorAll('[name=username],[name=password]') : [];
    fields.forEach((f) => f.classList.add('invalid'));
    FX.shake(login ? form.querySelector('[name=password]') : p);
  }
}

async function changePassword(form) {
  const f = new FormData(form);
  const pw = String(f.get('password') ?? '');
  if (pw.length < MIN_PASSWORD) return formError(form, `Het wachtwoord moet minimaal ${MIN_PASSWORD} tekens hebben.`);
  if (pw !== f.get('password2')) return formError(form, 'De wachtwoorden zijn niet gelijk.');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => {
    must(await sb.auth.updateUser({ password: pw }));
    must(await sb.rpc('password_changed'));
    return true;
  });
  if (!ok) return;
  form.reset(); toast('Wachtwoord gewijzigd');
  if (state.me.must_change_password) { state.me.must_change_password = false; render(); }
}

// ───────── App-shell en router ─────────
const route = () => location.hash.replace(/^#\/?/, '').split('/').filter(Boolean);

function shell(content, tab, c) {
  const unread = notifications(c).filter((n) => !n.read).length;
  return `
    <header class="top">
      <a class="brand" href="#/"><img src="icons/wapen.png" alt="" width="34" height="31"><b>${esc(state.team?.name ?? 'ODC O23-3')}</b><span class="devtag">DEV</span></a>
      <a class="dc-btn" href="#/doncarlo"${tab === 'doncarlo' ? ' aria-current="page"' : ''}><img src="icons/doncarlo.png" alt="" width="44" height="44"><span>Vraag aan<br>Don Carlo</span></a>
      <a class="bell" href="#/meldingen" aria-label="Meldingen${unread ? `, ${unread} nieuw` : ''}">${icon('bell')}${unread ? `<span class="count num">${unread}</span>` : ''}</a>
      <a class="me" href="#/profiel" aria-label="Mijn profiel">${avatar(state.me, 'sm')}</a>
    </header>
    <main id="main">${content}</main>
    <nav class="nav" aria-label="Hoofdmenu">
      ${NAV.map(([key, href, label, ic]) => `<a href="${href}"${key === tab ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('')}
    </nav>
    ${c.canEdit && tab === 'home' ? quickAdd() : ''}
    <datalist id="spelers">${[...new Set(c.members.map((m) => m.first_name))].map((n) => `<option value="${esc(n)}">`).join('')}</datalist>`;
}
// snel toevoegen voor de staf: plus die vloeibaar openbarst (SVG-filter 'goo' staat in index.html); de iconen liggen op een eigen laag zonder filter
const quickAdd = () => `<div class="fab" data-fab>
    <div class="fab-goo" aria-hidden="true"><span class="dot d1"></span><span class="dot d2"></span><span class="dot d3"></span><span class="dot s1"></span><span class="dot s2"></span><span class="dot s3"></span><span class="dot dm"></span></div>
    <button class="fab-i i1" data-action="fine-new" tabindex="-1">${icon('euro')}<span class="fab-l">Boete uitdelen</span></button>
    <button class="fab-i i2" data-action="act-new" tabindex="-1">${icon('calendar')}<span class="fab-l">Activiteit</span></button>
    <button class="fab-i i3" data-action="fab-kantine" aria-expanded="false" tabindex="-1">${icon('beer')}<span class="fab-l">Kantine</span></button>
    <a class="fab-i fab-s s1" href="#/kratspin" tabindex="-1">${icon('crate')}<span class="fab-sl">Krat-spin</span></a>
    <a class="fab-i fab-s s2" href="#/toepen" tabindex="-1">${icon('cards')}<span class="fab-sl">Toepen</span></a>
    <a class="fab-i fab-s s3" href="#/darts" tabindex="-1">${icon('target')}<span class="fab-sl">Darts</span></a>
    <button class="fab-main" data-action="fab-toggle" aria-expanded="false" aria-label="Snel toevoegen">${icon('plus')}</button>
  </div>`;
const pageHead = (title, kicker = 'Instellingen', back = '#/meer') =>
  `<header class="sec solo"><div class="sec-row"><a class="back" href="${back}" aria-label="Terug">${icon('back')}</a>
    <div class="grow"><span class="kicker">${esc(kicker)}</span><h1>${esc(title)}</h1></div></div></header>`;

// Alles wat pages.js nodig heeft. Verborgen en gearchiveerde accounts doen niet mee; gastplekken heten 'gast:1'..'gast:3'.
function ctx() {
  const members = state.members.filter((m) => !m.archived_at && !m.is_hidden);
  const byKey = new Map(members.filter((m) => m.username).map((m) => [m.username, m]));
  for (const g of members) { const n = g.role === 'gast' && g.first_name.match(/(\d+)$/)?.[1]; if (n) byKey.set(`gast:${n}`, g); }
  return {
    D: state.demo, members, realMembers: state.members, byKey, me: state.me, meKey: state.me.username, avatar,
    canEdit: ['spelercoach', 'coach', 'trainer'].includes(state.me.role), isAdmin: state.me.is_admin,
    ui: state.ui, home: state.home, read: state.read, today: localDate(),
    lu: state.lu, luDraft: state.luDraft, luGast: state.luGast, luSel: state.luSel, toep: state.toep, darts: state.darts, spin: state.spin, motmEdit: state.motmEdit,
  };
}

let renderVer = 0;
function render() {
  if (!state.me || state.me.must_change_password) return;
  if (sheet.open) sheet.close();
  const r = route();
  const [a = '', b] = r;
  const c = ctx();
  let html; let tab = 'meer'; let after = null;
  if (a === '') { html = portaal(c); tab = 'home'; }
  else if (a === 'meer') html = viewMenu(c);
  else if (a === 'profiel') html = viewProfile();
  else if (a === 'uitleg') { html = viewUitleg(); after = loadUitleg; }
  else if (a === 'beheer' && state.me.is_admin && b === 'leden') html = viewAdminMembers();
  else if (a === 'beheer' && state.me.is_admin && b === 'teamcode') { html = viewTeamCode(); after = loadTeamCode; }
  else if (a === 'beheer' && state.me.is_admin && b === 'logboek') { html = viewLog(); after = loadLog; }
  else if (a === 'beheer' && state.me.is_admin && b === 'seizoen') html = viewNewSeason();
  else if (a === 'doncarlo') { html = viewDonCarlo(c); tab = 'doncarlo'; }
  else {
    const page = sectionRoute(c, r);
    if (page?.redirect) { location.replace(page.redirect); return; }
    if (!page) { location.replace('#/'); return; }
    ({ html } = page); tab = page.nav;
  }
  const key = r.join('/');
  const changed = key !== state.lastRoute, first = state.lastRoute == null;
  const dir = changed && !first ? navDir(state.lastRoute, key) : null; // soort schermwissel
  const ver = ++renderVer;
  const paint = () => {
    if (ver !== renderVer) return; // een overgang die is ingehaald door een nieuwere tekent niet meer (snel dubbel tikken)
    // een schuifbare tabbalk die blijft staan, behoudt zijn positie (anders schuift hij onder de overgang door)
    const was = new Map([...document.querySelectorAll('.subnav, .tabs')].map((b) => [b.getAttribute('aria-label'), b.scrollLeft]));
    app.innerHTML = shell(html, tab, c);
    app.classList.toggle('fx-in', first && changed); // gestaffeld inkomen alleen bij het openen van de app
    // subnavigatie per sectie een eigen naam voor de schermwissel (zelfde sectie: blijft staan, andere sectie: wisselt)
    const sn = app.querySelector('main > .subnav');
    if (sn) sn.style.viewTransitionName = `vt-sn-${(sn.getAttribute('aria-label') ?? '').toLowerCase().replace(/[^a-z]/g, '')}`;
    if (changed) window.scrollTo(0, 0);
    // Actief tabblad in een schuifbare balk alleen bijschuiven als het niet helemaal in beeld is (zonder de pagina te verschuiven).
    for (const cur of document.querySelectorAll('.subnav [aria-current], .tabs [aria-current]')) {
      const bar = cur.parentElement, keep = was.get(bar.getAttribute('aria-label'));
      if (keep !== undefined) bar.scrollLeft = keep;
      const x = cur.getBoundingClientRect().left - bar.getBoundingClientRect().left;
      if (x < 8 || x + cur.offsetWidth > bar.clientWidth - 8) bar.scrollLeft += x - (bar.clientWidth - cur.offsetWidth) / 2;
    }
    FX.afterRender(key, changed);
    after?.();
  };
  state.lastRoute = key;
  if (dir && FX.canVT()) FX.navigate(dir, paint); else paint();
}

// tab of subtab = wisselen op hetzelfde niveau (vervagen); dieper = van rechts, terug = van links.
// Zonder tik (terugknop van de telefoon) beslist de diepte van de route.
function navDir(prev, key) {
  const hint = state.navHint && Date.now() - state.navHint.t < 1000 ? state.navHint.dir : null;
  state.navHint = null;
  if (hint) return hint;
  const dp = prev.split('/').filter(Boolean).length, dk = key.split('/').filter(Boolean).length;
  return dk === dp ? 'swap' : dk > dp ? 'fwd' : 'back';
}

// ───────── Pagina's ─────────
function viewMenu(c) {
  const rowLink = (href, ic, label) => `<a class="row" href="${href}">${icon(ic)}<span class="grow">${label}</span>${icon('chevron')}</a>`;
  const admin = state.me.is_admin ? `
    <h2 class="list-title">Beheer</h2><div class="list">
      <a class="row" href="../">${icon('back')}<span class="grow">Terug naar de live app</span>${icon('chevron')}</a>
      ${rowLink('#/beheer/leden', 'shield', 'Teamleden en rollen')}
      ${rowLink('#/beheer/teamcode', 'key', 'Teamcode')}
      ${rowLink('#/beheer/logboek', 'log', 'Logboek')}
      ${rowLink('#/beheer/seizoen', 'refresh', 'Nieuw seizoen')}
    </div>` : '';
  return meer(c, `
    <h2 class="list-title">Uitleg</h2><div class="list">
      ${rowLink('#/uitleg', 'play', STAF_ROLES.includes(state.me.role) ? "Instructievideo's" : 'Instructievideo')}
    </div>
    <h2 class="list-title">Instellingen</h2><div class="list">
      ${rowLink('#/profiel', 'user', 'Profiel')}
      ${rowLink('#/meldingen', 'bell', 'Meldingen')}
      <button class="row" data-action="logout">${icon('logout')}<span class="grow">Uitloggen</span></button>
    </div>${admin}`);
}

// Instructievideo's (privé-bucket 'uitleg'): iedereen de spelervideo, spelercoach/coach/trainer ook de stafvideo.
// De database bepaalt wie welke video krijgt; de app vraagt per video een tijdelijke link op.
const STAF_ROLES = ['spelercoach', 'coach', 'trainer'];
const UITLEG = [['spelers.mp4', 'Uitleg voor spelers', 'Zo werkt de app: aanwezigheid, wedstrijden, stats en de kantine.'],
  ['staf.mp4', 'Uitleg voor de staf', 'Trainingen, opstelling, uitslagen, boetes, rijden en Don Carlo.']];
function viewUitleg() {
  const vids = UITLEG.filter(([f]) => f === 'spelers.mp4' || STAF_ROLES.includes(state.me.role));
  return `${pageHead('Uitleg', 'Meer')}
    ${vids.map(([f, titel, sub]) => `<div class="card uitleg"><h2 class="form-title">${esc(titel)}</h2><p class="muted small m0">${esc(sub)}</p>
      <video class="uitleg-video" data-uitleg="${f}" controls playsinline preload="metadata"></video></div>`).join('')}`;
}
async function loadUitleg() {
  const els = [...document.querySelectorAll('[data-uitleg]')];
  if (!els.length) return;
  const { data, error } = await sb.storage.from('uitleg').createSignedUrls(els.map((e) => e.dataset.uitleg), 3600);
  if (error) { // foutmelding met 'Opnieuw proberen' in plaats van alleen een toast
    els.forEach((e) => e.closest('.card')?.replaceChildren(Object.assign(document.createElement('div'), { className: 'errstate', innerHTML: `<b>Kon de video niet laden</b><p class="muted small m0">${esc(errText(error))}</p><button class="btn ghost" data-action="uitleg-retry">Opnieuw proberen</button>` })));
    return;
  }
  for (const e of els) {
    const u = data.find((d) => d.path === e.dataset.uitleg)?.signedUrl;
    if (!u || !e.isConnected) continue;
    // #t=1: de telefoon toont het titelbeeld i.p.v. zwart; bij de eerste keer afspelen toch vanaf het begin
    e.src = `${u}#t=1`;
    e.addEventListener('play', () => { if (e.currentTime < 1.5) e.currentTime = 0; }, { once: true });
  }
}

function viewProfile() {
  const m = state.me;
  return `${pageHead('Profiel')}
    <div class="card profile-card" data-tilt>
      ${avatar(m, 'lg')}
      <div><b>${esc(fullName(m))}</b><div class="muted small">@${esc(m.username)} · ${ROLE_LABEL[m.role]}${m.is_admin ? ' · Admin' : ''}</div></div>
      <div class="btn-row">
        <label class="btn ghost">Foto kiezen<input type="file" accept="image/*" data-change="photo" hidden></label>
        ${m.photo_path ? '<button class="btn ghost" data-action="photo-remove">Foto verwijderen</button>' : ''}
      </div>
    </div>
    <div class="card">
      <form data-form="profile" novalidate>
        <h2 class="form-title">Naam</h2>
        <label>Voornaam <input type="text" name="first_name" value="${esc(m.first_name)}" required maxlength="40" autocomplete="given-name"></label>
        <div class="field-row">
          <label>Tussenvoegsel <input type="text" name="infix" value="${esc(m.infix)}" maxlength="20" autocomplete="off"></label>
          <label>Achternaam <input type="text" name="last_name" value="${esc(m.last_name)}" required maxlength="60" autocomplete="family-name"></label>
        </div>
        <label>Bijnaam <span class="hint">Optioneel</span><input type="text" name="nickname" value="${esc(m.nickname)}" maxlength="30" autocomplete="off"></label>
        <p class="muted small m0">Zo zien anderen je: <b data-preview>${esc(fullName(m))}</b></p>
        <p class="error" data-error hidden></p>
        <button class="btn primary" type="submit">Opslaan</button>
      </form>
    </div>
    ${m.role === 'speler' || m.role === 'spelercoach' ? positionsCard(m) : ''}
    ${googleCard()}
    <div class="card">
      <form data-form="password" novalidate>
        <h2 class="form-title">Wachtwoord wijzigen</h2>
        ${passwordFields()}
        <p class="error" data-error hidden></p>
        <button class="btn primary" type="submit">Wachtwoord opslaan</button>
      </form>
    </div>
    <div class="actions"><button class="btn ghost block" data-action="logout">Uitloggen</button></div>`;
}

function positionsCard(m) {
  const sel = (name, cur) => `<select name="${name}" required><option value="">Kies…</option>${POSITIES.map(([v, l]) => `<option value="${v}"${cur === v ? ' selected' : ''}>${l}</option>`).join('')}</select>`;
  return `<div class="card">
    <form data-form="positions" novalidate>
      <h2 class="form-title">Voorkeursposities</h2>
      <p class="muted small m0">De opstelling begint met een voorstel: eerst op je 1e keus, is die plek bezet dan op je 2e keus. De coach kan je altijd ergens anders neerzetten.</p>
      <div class="field-row"><label>1e keus ${sel('pos1', m.pos1)}</label><label>2e keus ${sel('pos2', m.pos2)}</label></div>
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">Posities opslaan</button>
    </form></div>`;
}

// Alleen de gebruiker zelf ziet zijn Google-adres (uit de eigen sessie, niet uit de database-tabellen).
function googleCard() {
  const g = state.session.user.identities?.find((i) => i.provider === 'google');
  return `<div class="card">
    <h2 class="form-title">Inloggen met Google</h2>
    ${g ? `<p class="m0">Gekoppeld aan <b>${esc(g.identity_data?.email ?? 'je Google-account')}</b></p>
      <div class="btn-row"><button class="btn ghost" data-action="google-unlink">Ontkoppelen</button></div>`
      : `<p class="muted m0">Koppel je Google-account, dan kun je voortaan ook met Google inloggen. Je gebruikersnaam en wachtwoord blijven werken.</p>
      <div class="btn-row"><button class="btn ghost" data-action="google-link">Google koppelen</button></div>`}
  </div>`;
}

// ── Beheer ──
function viewAdminMembers() {
  const q = state.adminQuery.trim().toLowerCase();
  const f = state.adminFilter;
  const people = state.members.filter((m) => m.role !== 'gast')
    .filter((m) => (f === 'gearchiveerd' ? m.archived_at : !m.archived_at))
    .filter((m) => (f === 'alle' || f === 'gearchiveerd' ? true : f === 'admin' ? m.is_admin : m.role === f))
    .filter((m) => !q || `${fullName(m)} ${m.username}`.toLowerCase().includes(q));
  const chips = [['alle', 'Alle'], ['speler', 'Speler'], ['spelercoach', 'Spelercoach'], ['coach', 'Coach'], ['trainer', 'Trainer'], ['admin', 'Admin'], ['gearchiveerd', 'Gearchiveerd']]
    .map(([k, l]) => `<button aria-pressed="${f === k}" data-action="admin-filter" data-filter="${k}">${l}</button>`).join('');
  const rows = people.map((m) => `
    <button class="row" data-action="member-open" data-id="${m.id}">${avatar(m)}
      <span class="grow"><span class="name">${esc(fullName(m))}</span>
      <span class="muted small">@${esc(m.username)}</span></span>
      ${roleBadge(m)}${m.is_admin ? ' <span class="badge grey">Admin</span>' : ''}${m.is_hidden ? ' <span class="badge grey">Verborgen</span>' : ''}
    </button>`).join('');
  return `${pageHead('Teamleden en rollen', 'Beheer')}
    <label class="search"><span hidden>Zoeken</span><input type="search" placeholder="Zoek op naam of gebruikersnaam" value="${esc(state.adminQuery)}" data-input="admin-search" enterkeyhint="search" autocomplete="off"><button type="button" class="clear" data-action="search-clear" aria-label="Zoekveld leegmaken">${icon('x')}</button></label>
    <div class="chips">${chips}</div>
    ${people.length ? `<div class="list" data-member-list>${rows}</div>` : '<div class="card empty" data-member-list><p>Niemand gevonden.</p></div>'}
    <p class="muted small">Nieuwe accounts zijn altijd Speler. Gastplekken staan bij Selectie en staf.</p>`;
}

function openMemberSheet(id, tempPassword = null) {
  const m = memberById(id);
  if (!m) { sheet.close(); return; }
  const self = m.id === state.me.id;
  const roleOpts = ['speler', 'spelercoach', 'coach', 'trainer'].map((r) => `<option value="${r}"${m.role === r ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('');
  const pw = tempPassword ? `
    <div class="card highlight">
      <b>Tijdelijk wachtwoord</b>
      <div class="code code-sm">${esc(tempPassword)}</div>
      <p class="small m0">Stuur dit via WhatsApp. Bij het inloggen kiest ${esc(m.first_name)} meteen een nieuw wachtwoord. Je ziet dit maar één keer.</p>
      <button class="btn ghost" data-action="copy" data-text="${esc(tempPassword)}">Kopiëren</button>
    </div>` : '';
  const body = m.archived_at ? `
      <p class="notice m0">Gearchiveerd op ${esc(fmtDate(m.archived_at))}. Dit account kan niet inloggen in het team en staat niet meer in de selectie.</p>
      <button class="btn primary" data-action="member-unarchive" data-id="${m.id}">Terugzetten in het team</button>
      ${self ? '' : `<button class="btn danger" data-action="member-delete" data-id="${m.id}">Definitief verwijderen</button>`}`
    : `
      <label>Rol <select data-role-select>${roleOpts}</select></label>
      <button class="btn primary" data-action="member-role" data-id="${m.id}">Rol opslaan</button>
      <button class="btn ghost" data-action="member-admin" data-id="${m.id}">${m.is_admin ? 'Adminrecht afnemen' : 'Adminrecht geven'}</button>
      <button class="btn ghost" data-action="member-reset" data-id="${m.id}">Tijdelijk wachtwoord geven</button>
      ${m.nickname ? `<button class="btn ghost" data-action="member-clear" data-what="nickname" data-id="${m.id}">Bijnaam weghalen</button>` : ''}
      ${m.photo_path ? `<button class="btn ghost" data-action="member-clear" data-what="photo" data-id="${m.id}">Foto weghalen</button>` : ''}
      <button class="btn danger" data-action="member-archive" data-id="${m.id}">Archiveren</button>`;
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head">${avatar(m)}<div class="grow"><h2>${esc(fullName(m))}</h2>
      <div class="muted small">@${esc(m.username)} · ${ROLE_LABEL[m.role]}${m.is_admin ? ' · Admin' : ''}${self ? ' · jij' : ''}</div></div></div>
    ${pw}${body}
    <button class="btn link" data-action="sheet-close">Sluiten</button></div>`;
  if (!sheet.open) sheet.showModal();
}

function viewTeamCode() {
  return `${pageHead('Teamcode', 'Beheer')}
    <div class="card center">
      <p class="muted">Met deze code maakt een nieuw teamlid een account. Stuur hem alleen in de teamapp van WhatsApp.</p>
      <div class="code" data-code>········</div>
      <div class="actions">
        <button class="btn primary" data-action="code-copy" disabled>Kopiëren</button>
        <button class="btn ghost" data-action="code-new">Nieuwe code maken</button>
      </div>
      <p class="muted small">Een nieuwe code maakt de oude ongeldig. Bestaande accounts blijven gewoon werken.</p>
    </div>`;
}
async function loadTeamCode() {
  const code = await busy(null, async () => must(await sb.rpc('admin_get_team_code')));
  const el = document.querySelector('[data-code]');
  if (!el || !code) return;
  el.textContent = code;
  const btn = document.querySelector('[data-action="code-copy"]');
  btn.dataset.text = code; btn.disabled = false;
}

// Wedstrijd in het logboek: de tegenstander als we hem kennen, anders de id.
const DC_LABEL = { boete: 'boete', uitslag_overig: 'overige uitslag', wedstrijd_verplaatsen: 'wedstrijd verplaatsen', wedstrijd_afgelasten: 'wedstrijd afgelasten', uitslag_odc: 'uitslag ODC', ongedaan: 'ongedaan gemaakt' };
const wNaam = (id) => { const w = state.demo.wedstrijden.find((x) => x.id === id); return w ? `tegen ${w.tegenstander} (${w.datum})` : id; };
const LOG_TEXT = {
  aanmelding: (a, t) => `${t} heeft een account gemaakt`,
  nieuw_seizoen: (a) => `${a} startte een nieuw seizoen: alles naar 0`,
  rol: (a, t, d) => `${a} zette ${t} van ${ROLE_LABEL[d.van] ?? d.van} naar ${ROLE_LABEL[d.naar] ?? d.naar}`,
  admin_aan: (a, t) => `${a} gaf ${t} adminrecht`,
  admin_uit: (a, t) => `${a} nam ${t} het adminrecht af`,
  teamcode_vernieuwd: (a) => `${a} maakte een nieuwe teamcode`,
  gearchiveerd: (a, t) => `${a} archiveerde ${t}`,
  teruggezet: (a, t) => `${a} zette ${t} terug in het team`,
  profiel_opgeschoond: (a, t, d) => `${a} haalde ${[d.bijnaam && 'de bijnaam', d.foto && 'de foto'].filter(Boolean).join(' en ')} van ${t} weg`,
  wachtwoord_reset: (a, t) => `${a} gaf ${t} een tijdelijk wachtwoord`,
  activiteit_nieuw: (a, _t, d) => `${a} zette ${d.aantal > 1 ? `${d.aantal}× ` : ''}${d.titel} in de agenda (vanaf ${d.datum})`,
  activiteit_gewijzigd: (a, _t, d) => `${a} wijzigde ${d.titel} (${d.datum})`,
  activiteit_afgelast: (a, _t, d) => `${a} gelastte ${d.titel} van ${d.datum} af`,
  activiteit_terug: (a, _t, d) => `${a} liet ${d.titel} van ${d.datum} toch doorgaan`,
  kratje_plus: (a, t) => `${a} registreerde een kratje voor ${t}`,
  poll_nieuw: (a, t, d) => `${a} maakte de poll "${d.vraag}"`,
  poll_verwijderd: (a, t, d) => `${a} verwijderde de poll "${d.vraag}"`,
  boetelijst_nieuw: (a, t, d) => `${a} zette ${d.boete} (${euro2(Number(d.bedrag))}) op de boetelijst`,
  boetelijst_gewijzigd: (a, t, d) => `${a} wijzigde ${d.was} (${euro2(Number(d.was_bedrag))}) in ${d.boete} (${euro2(Number(d.bedrag))})`,
  boetelijst_weg: (a, t, d) => `${a} haalde ${d.boete} (${euro2(Number(d.bedrag))}) van de boetelijst`,
  boete_uitgedeeld: (a, t, d) => `${a} gaf ${t} een boete: ${d.boete} (${euro2(Number(d.bedrag))})`,
  boete_verwijderd: (a, t, d) => `${a} verwijderde de boete ${d.boete} (${euro2(Number(d.bedrag))}) van ${t}`,
  kratje_min: (a, t) => `${a} haalde een kratje van ${t} weg`,
  don_carlo: (a, _t, d) => `${a} via Don Carlo (${DC_LABEL[d.actie] ?? d.actie}): "${d.zin}"`,
  rijders: (a, _t, d) => `${a} koos ${d.aantal} rijder(s) voor de wedstrijd ${wNaam(d.wedstrijd)}`,
  uitslag_gewist: (a, _t, d) => `${a} wiste de uitslag van de wedstrijd ${wNaam(d.wedstrijd)}`,
  uitslag: (a, _t, d) => `${a} vulde de uitslag in van de wedstrijd ${wNaam(d.wedstrijd)}: ${d.voor}-${d.tegen} (ODC eerst)`,
  spel_correctie: (a, _t, d) => `${a} paste Fantasy en ODCorito aan voor de wedstrijd ${wNaam(d.wedstrijd)} (${d.regels} regels)`,
  spel_correctie_weg: (a, _t, d) => `${a} zette Fantasy en ODCorito voor de wedstrijd ${wNaam(d.wedstrijd)} terug naar de gewone registratie`,
  correctie: (a, t, d) => `${a} corrigeerde de ${{ goals: 'goals', assists: 'assists', geel: 'gele kaarten', rood: 'rode kaarten' }[d.soort] ?? d.soort} van ${t} met ${d.delta > 0 ? '+1' : '−1'}`,
  opstelling_definitief: (a, _t, d) => `${a} maakte de opstelling voor de wedstrijd ${wNaam(d.wedstrijd)} definitief`,
  opstelling_concept: (a, _t, d) => `${a} zette de opstelling voor de wedstrijd ${wNaam(d.wedstrijd)} terug naar concept`,
  verwijderd: (a, _t, d) => `${a} verwijderde het account van ${d.naam ?? 'iemand'} definitief`,
  wedstrijd_nieuw: (a, _t, d) => `${a} zette de wedstrijd tegen ${d.tegenstander} in het programma (${d.datum})`,
  wedstrijd_gewijzigd: (a, _t, d) => `${a} wijzigde de wedstrijd tegen ${d.tegenstander} (${d.datum})`,
  wedstrijd_verplaatst: (a, _t, d) => `${a} verplaatste de wedstrijd tegen ${d.tegenstander} van ${d.was} naar ${d.datum}`,
  wedstrijd_afgelast: (a, _t, d) => `${a} gelastte de wedstrijd tegen ${d.tegenstander} van ${d.datum} af`,
  wedstrijd_terug: (a, _t, d) => `${a} liet de wedstrijd tegen ${d.tegenstander} van ${d.datum} toch doorgaan`,
  wedstrijd_weg: (a, _t, d) => `${a} haalde de wedstrijd tegen ${d.tegenstander} (${d.datum}) weg uit het programma`,
  competitie_nieuw: (a, _t, d) => `${a} zette ${d.thuis} – ${d.uit} (${d.datum}) bij de overige resultaten${d.voor == null ? '' : `: ${d.voor}-${d.tegen}`}`,
  competitie_gewijzigd: (a, _t, d) => `${a} wijzigde ${d.thuis} – ${d.uit} (${d.datum})${d.voor == null ? '' : `: ${d.voor}-${d.tegen}`}`,
  competitie_weg: (a, _t, d) => `${a} haalde ${d.thuis} – ${d.uit} (${d.datum}) weg bij de overige resultaten`,
};
function viewLog() {
  return `${pageHead('Logboek', 'Beheer')}<div data-log><div class="card empty"><p>Laden…</p></div></div>`;
}
async function loadLog() {
  const rows = await busy(null, async () => must(await sb.from('audit_log').select('*').order('id', { ascending: false }).limit(200)));
  const el = document.querySelector('[data-log]');
  if (!el || !rows) return;
  const name = (id) => { const m = id && memberById(id); return m ? fullName(m) : 'onbekend'; };
  el.innerHTML = rows.length ? `<div class="list">${rows.map((r) => `
    <div class="row static"><span class="grow">${esc((LOG_TEXT[r.action] ?? (() => r.action))(name(r.actor_id), name(r.target_id), r.details ?? {}))}
      <span class="muted small sub">${esc(fmtDate(r.created_at))}</span></span></div>`).join('')}</div>`
    : '<div class="card empty"><p>Nog niets gelogd.</p></div>';
}

// Nieuw seizoen (Rob 2026-12-08): alles van het seizoen naar 0, geen export. Alleen admins; bevestigen door "nieuw seizoen" te typen.
function viewNewSeason() {
  const li = (l) => `<ul class="dc-list">${l.map((t) => `<li>${t}</li>`).join('')}</ul>`;
  return `${pageHead('Nieuw seizoen', 'Beheer')}
    <div class="card"><b class="red">Let op: dit kan niet ongedaan worden gemaakt</b>
      <p class="small">Alles van dit seizoen gaat definitief weg, voor het hele team:</p>
      ${li(['Uitslagen, doelpunten, assists, kaarten en handmatige correcties, ook de aanpassingen voor Fantasy en ODCorito (statistieken naar 0)', 'Alle boetes (de pot naar €0) en de kratjesstand',
        'Het programma: alle wedstrijden van ODC, de overige resultaten (stand) en de opstellingen van de wedstrijdkaart', 'De agenda (trainingen en activiteiten), aanwezigheid en polls',
        'ODCorito: alle voorspellingen, de gekozen topscorers en het klassement'])}
      <p class="small">Dit blijft staan:</p>
      ${li(['Alle accounts, rollen en admins, en de teamcode', 'De boetelijst', "Profielfoto's, posities, eigen opstellingen en ieders homepage", 'Het logboek (met een regel "nieuw seizoen")'])}
    </div>
    <form class="card" data-form="season" novalidate>
      <label>Typ <b>nieuw seizoen</b> om te bevestigen<input type="text" name="bevestig" autocomplete="off" autocapitalize="off" spellcheck="false"></label>
      <p class="error" data-error hidden></p>
      <button class="btn danger block" type="submit">${icon('refresh')}Alles naar 0 en nieuw seizoen starten</button>
    </form>`;
}
async function saveSeason(form) {
  const v = String(new FormData(form).get('bevestig') ?? '').trim();
  if (v.toLowerCase() !== 'nieuw seizoen') return formError(form, 'Typ precies: nieuw seizoen');
  if (!confirm('Laatste controle: alles van dit seizoen definitief weghalen?')) return;
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => { must(await sb.rpc('season_reset', { p_bevestig: v })); return true; });
  if (!ok) return;
  await busy(null, refresh);
  location.hash = '#/'; toast('Nieuw seizoen gestart: alles staat op 0');
}

// ───────── Acties ─────────
// Krat-spin: de 5-minutenklok bij Gerstenatje tikt zonder de pagina opnieuw te tekenen; op nul: geen boete, terug naar het krat.
let ksKlokId = 0;
function ksTik() {
  const sp = state.spin;
  if (!sp?.einde || sp.fase !== 'uitslag') return clearInterval(ksKlokId);
  const rest = sp.einde - Date.now();
  if (rest <= 0) { clearInterval(ksKlokId); state.spin = null; render(); toast('Tijd is om'); return; }
  const k = document.querySelector('.ks-klok');
  if (k) k.textContent = ksKlok(rest);
}
async function refresh() { await loadCore(); if (!state.me) return renderNoMember(); render(); }
async function adminAction(btn, id, question, fn, { keepOpen = true } = {}) {
  if (question && !confirm(question)) return;
  const res = await busy(btn, fn);
  if (res === undefined) return;
  await busy(null, refresh);
  if (keepOpen && memberById(id)) openMemberSheet(id, typeof res === 'string' ? res : null); else sheet.close();
  return res;
}

const ACTIONS = {
  'retry': () => start(),
  'auth-view': (el) => { state.authView = el.dataset.view; renderAuth(); },
  'google-login': (el) => busy(el, async () => must(await sb.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: backHere() } }))),
  'google-link': (el) => busy(el, async () => must(await sb.auth.linkIdentity({ provider: 'google', options: { redirectTo: backHere() + '#/profiel' } }))),
  'google-unlink': async (el) => {
    if (!confirm('Google ontkoppelen? Je logt dan weer alleen in met gebruikersnaam en wachtwoord.')) return;
    const ok = await busy(el, async () => {
      const g = must(await sb.auth.getUserIdentities()).identities.find((i) => i.provider === 'google');
      if (g) must(await sb.auth.unlinkIdentity(g));
      state.session = must(await sb.auth.refreshSession()).session;
      return true;
    });
    if (ok) { toast('Google ontkoppeld'); render(); }
  },
  'logout': async (el) => { await busy(el, async () => must(await sb.auth.signOut())); },
  // ── Pagina's ──
  'ui': (el) => { state.ui[el.dataset.k] = el.dataset.v; if (el.dataset.k === 'per') state.luSel = null; render(); },
  // ── Opstelling ──
  'lu-save': async (el) => {
    const periodes = lineupDraft(ctx(), 'mine'), gn = lineupGasten(ctx(), 'mine');
    const ok = await busy(el, async () => { must(await sb.rpc('save_my_lineup', { p_periodes: lineupIds(periodes), p_gasten: gastIds(gn) })); return true; });
    if (!ok) return;
    state.lu.mine = periodes; state.lu.mineGasten = gn;
    luClear('mine'); render(); toast('Opgeslagen');
  },
  'lu-concept': async (el) => {
    const key = el.dataset.key, id = key.slice(5), periodes = lineupDraft(ctx(), key), gn = lineupGasten(ctx(), key);
    const ok = await busy(el, async () => { must(await sb.rpc('save_lineup_concept', { p_wedstrijd: id, p_periodes: lineupIds(periodes), p_gasten: gastIds(gn) })); return true; });
    if (!ok) return;
    (state.lu.concepts[id] ??= {})[state.me.username] = { periodes, gasten: gn, updated_at: new Date().toISOString() };
    luClear(key); render(); toast('Opgeslagen als concept');
  },
  'lu-publish': async (el) => {
    const key = el.dataset.key, id = key.slice(5), periodes = lineupDraft(ctx(), key), gn = lineupGasten(ctx(), key);
    if (!periodes[1] || !periodes[2]) return toast('Vul eerst wisselbeurt 1 en 2 in', true);
    if (!confirm('Definitief maken? Dan ziet iedereen deze opstelling en de wisselbeurten op de wedstrijdkaart.')) return;
    const rect = el.getBoundingClientRect();
    const ok = await busy(el, async () => { must(await sb.rpc('publish_lineup', { p_wedstrijd: id, p_periodes: lineupIds(periodes), p_gasten: gastIds(gn) })); return true; });
    if (!ok) return;
    state.lu.team[id] = { periodes, gasten: gn };
    (state.lu.concepts[id] ??= {})[state.me.username] = { periodes, gasten: gn, updated_at: new Date().toISOString() };
    applyLineupToMatch(id); luClear(key); render(); toast('Definitief: iedereen ziet de opstelling'); FX.confetti(rect);
  },
  'lu-take': (el) => {
    const t = state.lu.concepts[el.dataset.key.slice(5)]?.[el.dataset.from];
    if (!t) return;
    state.luDraft[el.dataset.key] = structuredClone(t.periodes); state.luGast[el.dataset.key] = { ...t.gasten };
    state.luSel = null; render(); toast('Overgenomen; nog niet opgeslagen');
  },
  'lu-new': (el) => { state.luDraft[el.dataset.key] = freshLineup(ctx(), el.dataset.key); state.ui.per = '0'; state.luSel = null; render(); },
  'lu-reset': (el) => {
    const key = el.closest('[data-lu]').dataset.lu, d = structuredClone(lineupDraft(ctx(), key));
    d[Number(el.dataset.per)] = null; state.luDraft[key] = d; render();
  },
  // een wisselbeurt zonder wissels toch invullen (nodig om definitief te maken)
  'lu-fill': (el) => {
    const key = el.closest('[data-lu]').dataset.lu, d = structuredClone(lineupDraft(ctx(), key)), per = Number(el.dataset.per);
    d[per] = { ...periodAt(d, per) }; state.luDraft[key] = d; render();
  },
  'att-view': (el) => { const h = attendanceSheet(ctx(), el.dataset.id); if (!h) return; sheet.innerHTML = h; if (!sheet.open) sheet.showModal(); },
  'react': async (el) => {
    const a = findActivity(el.dataset.id), me = state.me.username, v = el.dataset.v;
    if (!a || a.reacties[me] === v) return;
    // meteen tonen, daarna opslaan; mislukt = terugdraaien (optimistic update)
    const prev = a.reacties[me];
    a.reacties[me] = v;
    FX.afterNextRender(() => FX.popIcon(document.querySelector(`[data-action="react"][data-id="${a.id}"][data-v="${v}"] svg`)));
    render();
    const ok = await busy(null, async () => { must(await sb.rpc('set_my_attendance', { p_activiteit: a.id, p_status: v })); return true; });
    if (!ok) { if (prev === undefined) delete a.reacties[me]; else a.reacties[me] = prev; render(); return; }
    toast(v === 'ja' ? 'Opgeslagen: aanwezig' : 'Opgeslagen: afwezig');
  },
  'poll-vote': async (el) => {
    const p = state.demo.polls.find((x) => x.id === el.dataset.id), i = Number(el.dataset.i);
    if (!p || p.stemmen[state.me.username] === i) return;
    const rect = el.getBoundingClientRect();
    const ok = await busy(el, async () => { must(await sb.rpc('poll_vote', { p_poll: p.id, p_optie: i })); return true; });
    if (ok) { await busy(null, refresh); FX.burst(rect); toast('Stem opgeslagen'); }
  },
  'motm-vote': async (el) => {
    const w = state.demo.wedstrijden.find((x) => x.id === el.dataset.id), m = memberById(el.dataset.m);
    if (!w || !m) return;
    const rect = el.getBoundingClientRect();
    const ok = await busy(el, async () => { must(await sb.rpc('motm_vote', { p_wedstrijd: w.id, p_keuze: m.id })); return true; });
    if (!ok) return;
    w.motm.keuze = keyOfMember(m); state.motmEdit = null; render(); FX.burst(rect, 14); toast('Keuze opgeslagen');
  },
  'motm-change': (el) => { state.motmEdit = el.dataset.id || null; render(); },
  'poll-new': () => openPollSheet(),
  'poll-opt-add': (el) => {
    const box = el.form.querySelector('[data-opts]'), n = box.querySelectorAll('input').length + 1;
    if (n > 8) return toast('Hoogstens 8 antwoorden');
    box.insertAdjacentHTML('beforeend', `<label>Antwoord ${n} <input type="text" name="optie" maxlength="80"></label>`);
    box.lastElementChild.querySelector('input').focus();
  },
  'poll-del': async (el) => {
    const p = state.demo.polls.find((x) => x.id === el.dataset.id);
    if (!p || !confirm(`Poll "${p.vraag}" verwijderen? De stemmen gaan ook weg.`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('poll_delete', { p_id: p.id })); return true; });
    if (ok) { await busy(null, refresh); toast('Poll verwijderd'); }
  },
  // ── Krat-spin: de database vult en schudt het krat en trekt; hier het flesje en de bijnamen die in het label flitsen ──
  'kratspin': async (el) => {
    const r = await busy(el, async () => must(await sb.rpc('krat_spin')));
    if (!r) return;
    clearInterval(ksKlokId);
    state.spin = { ...r, fase: 'draait', label: '' }; render();
    const rustig = matchMedia('(prefers-reduced-motion: reduce)').matches, nog = () => state.spin?.id === r.id;
    // de reeks loopt door het echte krat en eindigt op het getrokken flesje: eerst snel, dan steeds trager
    const stappen = rustig ? 1 : 36;
    let t = rustig ? 0 : 250;
    for (let i = 0; i < stappen; i++) {
      const naam = r.krat[(((r.pak - (stappen - 1 - i)) % 24) + 24) % 24];
      if (!rustig) t += 40 + 360 * (i / (stappen - 1)) ** 3;
      setTimeout(() => { if (!nog()) return; state.spin.label = naam; const l = document.querySelector('.ks-label'); if (l) l.textContent = naam; }, t);
    }
    // flesje staat: vanaf nu tekent een render het eindbeeld (geen nieuwe opkomst); intussen de teamdata bijwerken
    setTimeout(() => { if (!nog()) return; state.spin.opgekomen = true; document.querySelector('.ks-stage')?.setAttribute('data-fase', 'rolt'); busy(null, refresh); }, rustig ? 0 : 900);
    setTimeout(() => {
      if (!nog()) return;
      state.spin.fase = 'uitslag';
      if (r.bijnaam === KS_BAK) { state.spin.einde = Date.now() + 5 * 60000; ksKlokId = setInterval(ksTik, 1000); }
      render();
    }, t + (rustig ? 50 : 450));
  },
  'ks-afloop': async (el) => {
    const sp = state.spin, v = el.dataset.v;
    if (!sp) return;
    const ok = await busy(el, async () => { must(await sb.rpc('krat_afloop', { p_spin: sp.id, p_afloop: v })); return true; });
    if (!ok) return;
    clearInterval(ksKlokId); state.spin = null;
    toast(v === 'geweigerd' ? 'Adtje geweigerd: de boete staat in de boetepot' : 'Bak getrokken, proost!');
    await busy(null, refresh);
  },
  'ks-opnieuw': () => { state.spin = null; render(); },
  // ── Kratjes, uitslag, correcties (spelercoach en coach) ──
  'crate': async (el) => {
    const id = idOfKey(el.dataset.key), up = el.dataset.d === '1';
    const ok = await busy(el, async () => { must(await sb.rpc(up ? 'crate_add' : 'crate_remove', { p_member: id })); return true; });
    if (ok) { await busy(null, refresh); toast(up ? 'Kratje erbij' : 'Kratje eraf'); }
  },
  'stat-adj': async (el) => {
    const ok = await busy(el, async () => { must(await sb.rpc('adjust_stat', { p_member: idOfKey(el.dataset.key), p_kind: el.dataset.kind, p_delta: Number(el.dataset.d) })); return true; });
    if (ok) { await busy(null, refresh); toast('Gecorrigeerd'); }
  },
  'card-add': (el) => el.closest('.helft').querySelector('[data-cards]').insertAdjacentHTML('beforeend', cardRow(ctx())),
  'card-del': (el) => { const form = el.closest('form'); (el.closest('[data-los]') ?? el.closest('.card-row')).remove(); kiesKlaar(form); },
  helft: (el) => showHelft(el.closest('form'), Number(el.dataset.h)),
  'helft-zet': (el) => helftZet(el),
  'drivers-open': (el) => openDriversSheet(state.demo.wedstrijden.find((x) => x.id === el.dataset.id)),
  'result-open': (el) => openResultSheet(state.demo.wedstrijden.find((x) => x.id === el.dataset.id)),
  // ── Agenda (spelercoach en coach) ──
  'signup-next': (el) => signupNext(el.form),
  'signup-back': (el) => signupStep(el.form, 1),
  'fab-toggle': (el) => { const fab = el.closest('[data-fab]'), open = !fab.classList.contains('open'); setFab(fab, open); },
  'fab-kantine': (el) => { const fab = el.closest('[data-fab]'); setFab(fab, true, !fab.classList.contains('sub')); },
  'search-clear': (el) => { const i = el.parentElement.querySelector('input'); FX.dissolveClear(i); i.dispatchEvent(new Event('input', { bubbles: true })); i.focus(); },
  'uitleg-retry': () => render(),
  'act-new': () => openActivitySheet(null),
  // ── Boetepot (spelercoach en coach) ──
  'fine-new': (el) => openFineSheet(el.dataset.key ?? ''),
  // dezelfde boete nog een keer (Rob 2026-12-13). Eerste tik zet de knop klaar (rood, met bedrag), de tweede deelt uit,
  // zodat een per ongeluk aangetikte + geen echte boete wordt.
  'fine-again': async (el) => {
    clearTimeout(fineArm);
    if (!el.classList.contains('arm')) {
      document.querySelectorAll('.fine-again.arm').forEach((b) => b.classList.remove('arm'));
      el.classList.add('arm');
      fineArm = setTimeout(() => el.classList.remove('arm'), 3500);
      return;
    }
    el.classList.remove('arm');
    const { key, type } = el.dataset, t = state.demo.boetelijst.find((x) => x.id === type), m = state.members.find((x) => x.username === key);
    const ok = await busy(el, async () => { must(await sb.rpc('fine_add', { p_member: idOfKey(key), p_type: type })); return true; });
    if (ok) { await busy(null, refresh); toast(`Nog een keer ${t?.naam ?? 'dezelfde boete'} voor ${m?.first_name ?? key}`); }
  },
  // eigen keuzelijst voor een homevak
  'w-pick': (el) => openWidgetPicker(el),
  'w-choose': (el) => {
    wpop.hidePopover();
    const slot = Number(el.dataset.slot), home = resolveHome(ctx(), state.home);
    if (home[slot] === el.dataset.k) return;
    home[slot] = el.dataset.k;
    return saveHome(home, slot, `${WIDGETS[el.dataset.k].title} staat op je homepage`);
  },
  // ── Toepen ──
  'toep-add': (el) => toepAddName(el.dataset.naam),
  'toep-del': (el) => { state.toep.setup.namen.splice(Number(el.dataset.i), 1); toepCommit(); },
  'toep-move': (el) => {
    const n = state.toep.setup.namen, i = Number(el.dataset.i), j = i + Number(el.dataset.d);
    if (j < 0 || j >= n.length) return;
    [n[i], n[j]] = [n[j], n[i]]; toepCommit();
  },
  'toep-limiet': (el) => {
    const t = state.toep; t.setup.limiet = Number(el.dataset.v);
    if (t.potje) T.setRules(t.potje, t.setup.limiet, t.setup.armoede);
    toepCommit();
  },
  'toep-start': () => {
    const t = state.toep;
    if (t.setup.namen.length < 2) return toast('Voeg minstens 2 spelers toe');
    t.potje = T.newPotje(t.setup); toepCommit();
  },
  'toep-plus': (el) => {
    const p = state.toep.potje, i = Number(el.dataset.i);
    if (!T.addPoints(p, i)) return;
    const arm = T.isArmoede(p, p.spelers[i]); // net op armoede gekomen: extra effect
    buzz(p.klaar ? [60, 40, 60] : arm ? [120, 60, 120, 60, 240] : 15);
    toepCommit(arm ? i : undefined);
  },
  'toep-min': (el) => { if (T.minPoint(state.toep.potje, Number(el.dataset.i))) { buzz(15); toepCommit(); } },
  'toep-toep': () => { if (T.toep(state.toep.potje)) { buzz(80); toepCommit(); toast('TOEP! Tik zelf de punten aan.'); } },
  'toep-klein': (el) => { if (T.addKlein(state.toep.potje, Number(el.dataset.i), Number(el.dataset.d))) { buzz(15); toepCommit(); } },
  'toep-undo': () => {
    const l = T.undo(state.toep.potje);
    if (!l) return;
    toepCommit();
    toast(l.t === 'punt' ? 'Ongedaan: +1 weg' : l.t === 'min' ? 'Ongedaan: punt terug' : l.t === 'toep' ? 'Ongedaan: TOEP!' : l.t === 'klein' ? 'Ongedaan: punt kleine spelersklassement' : l.t === 'speler' ? 'Ongedaan: speler weer weg' : 'Ongedaan');
  },
  'toep-end': () => toepFinish(),
  'toep-again': () => { const t = state.toep; t.setup.namen = t.potje.spelers.map((s) => s.naam); t.potje = T.newPotje(t.setup); toepCommit(); toast('Nieuw potje, zelfde spelers'); },
  'toep-join-open': () => { sheet.innerHTML = toepJoinSheet(ctx()); if (!sheet.open) sheet.showModal(); document.getElementById('toep-join-naam')?.focus(); },
  'toep-join': (el) => toepJoin(el.dataset.naam),
  'darts-set': (el) => { const s = state.darts.setup, k = el.dataset.k; s[k] = k === 'uit' ? el.dataset.v : Number(el.dataset.v); dartsCommit(); },
  'darts-legs': (el) => { const s = state.darts.setup; s.legs = Math.min(DT.LEGS_MAX, Math.max(1, s.legs + Number(el.dataset.d))); dartsCommit(); },
  'darts-add': () => { const s = state.darts.setup; if (s.spelers.length < DT.MAX_SPELERS) { s.spelers.push(''); s.gasten.push(''); dartsCommit(); } },
  'darts-del': (el) => {
    const s = state.darts.setup, i = Number(el.dataset.i);
    if (s.spelers.length <= 2) return;
    s.spelers.splice(i, 1); s.gasten.splice(i, 1);
    if (s.begint >= s.spelers.length) s.begint = 0;
    dartsCommit();
  },
  'darts-start': () => {
    const d = state.darts, namen = dartsNamen(ctx(), d.setup);
    if (namen.some((n) => !n)) return toast('Kies voor elke plek een speler');
    if (new Set(namen.map((n) => n.toLowerCase())).size < namen.length) return toast('Elke speler mag maar één keer meedoen');
    if (d.setup.begint >= namen.length) d.setup.begint = 0;
    d.potje = DT.newPotje(d.setup, namen); dartsCommit();
  },
  'darts-key': (el) => {
    const d = state.darts, v = Number(d.invoer + el.dataset.v);
    if (v > 180) d.fout = 'Hoogstens 180 per beurt'; else { d.invoer = String(v); d.fout = null; }
    render();
  },
  'darts-wis': () => { const d = state.darts; d.invoer = d.invoer.slice(0, -1); d.fout = null; render(); },
  'darts-ok': () => dartsGooi(Number(state.darts.invoer || 0)),
  'darts-snel': (el) => dartsGooi(Number(el.dataset.v)),
  'darts-bust': () => { if (DT.bust(state.darts.potje)) { piep('bust'); dartsCommit(); } },
  'darts-uit': (el) => { sheet.close(); dartsBeurt(Number(el.dataset.v), Number(el.dataset.n)); },
  'darts-undo': () => { if (DT.undo(state.darts.potje)) { dartsCommit(); toast('Laatste beurt ongedaan gemaakt'); } },
  'darts-geluid': () => { const s = state.darts.setup; s.geluid = !s.geluid; dartsCommit(); toast(s.geluid ? 'Geluid aan' : 'Geluid uit'); },
  'darts-end': () => {
    const d = state.darts;
    if (DT.stand(d.potje).winnaar == null && d.potje.beurten.length && !confirm('Potje stoppen? De stand van dit potje gaat weg.')) return;
    d.potje = null; dartsCommit();
  },
  'darts-again': () => { const d = state.darts; d.potje = DT.newPotje(d.setup, d.potje.namen); dartsCommit(); toast('Nieuw potje, zelfde spelers'); },
  'toep-settings': () => { sheet.innerHTML = toepSettings(ctx()); if (!sheet.open) sheet.showModal(); },
  'ft-edit': (el) => openFineTypeSheet(el.dataset.id ?? null),
  'ft-del': async (el) => {
    const t = state.demo.boetelijst.find((x) => x.id === el.dataset.id);
    if (!t || !confirm(`"${t.naam}" uit de boetelijst halen? Al uitgedeelde boetes blijven in de pot staan.`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('fine_type_delete', { p_id: t.id })); return true; });
    if (ok) { sheet.close(); await busy(null, refresh); toast('Uit de lijst gehaald'); }
  },
  'fine-del': async (el) => {
    const b = state.demo.boetes.find((x) => String(x.id) === el.dataset.id);
    if (!b) return;
    const m = state.members.find((x) => x.username === b.speler);
    if (!confirm(`Boete "${b.naam}" (${euro2(b.bedrag)}) van ${dShort(b.datum)} bij ${m ? fullName(m) : b.speler} verwijderen? Het logboek bewaart dat hij is verwijderd.${b.wedstrijd ? ' Let op: deze boete komt van een kaart; sla je de uitslag van die wedstrijd opnieuw op, dan komt hij terug. Haal dan de kaart weg.' : ''}`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('fine_delete', { p_id: Number(b.id) })); return true; });
    if (ok) { await busy(null, refresh); toast('Boete verwijderd'); }
  },
  'act-edit': (el) => openActivitySheet(state.demo.activiteiten.find((a) => a.id === el.dataset.id)),
  'act-cancel': async (el) => {
    const a = state.demo.activiteiten.find((x) => x.id === el.dataset.id);
    const off = !a.afgelast;
    if (!confirm(off ? `${a.titel} van ${dShort(a.datum)} afgelasten? Iedereen ziet dat hij niet doorgaat.` : `${a.titel} van ${dShort(a.datum)} toch laten doorgaan?`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('activity_cancel', { p_id: a.id, p_afgelast: off })); return true; });
    if (ok) { await busy(null, refresh); toast(off ? 'Afgelast' : 'Gaat weer door'); }
  },
  // ── Wedstrijden en overige competitiewedstrijden (de coach) ──
  'match-new': () => openMatchSheet(null),
  'match-edit': (el) => openMatchSheet(state.demo.wedstrijden.find((w) => w.id === el.dataset.id)),
  'match-cancel': async (el) => {
    const w = state.demo.wedstrijden.find((x) => x.id === el.dataset.id);
    const off = !w.afgelast, wat = `De wedstrijd tegen ${w.tegenstander} van ${dShort(w.datum)}`;
    if (!confirm(off ? `${wat} afgelasten? Iedereen ziet dat hij niet doorgaat.` : `${wat} toch laten doorgaan?`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('match_cancel', { p_id: w.id, p_afgelast: off })); return true; });
    if (ok) { await busy(null, refresh); toast(off ? 'Afgelast' : 'Gaat weer door'); }
  },
  'league-new': () => openLeagueSheet(null),
  'league-edit': (el) => openLeagueSheet(state.demo.overige.find((l) => l.id === el.dataset.id)),
  'league-del': async (el) => {
    const l = state.demo.overige.find((x) => x.id === el.dataset.id);
    if (!confirm(`${l.thuis} – ${l.uit} van ${dShort(l.datum)} weghalen? Het logboek bewaart dat hij is weggehaald.`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('league_match_delete', { p_id: l.id })); return true; });
    if (ok) { sheet.close(); await busy(null, refresh); toast('Weggehaald'); }
  },
  'match-del': async (el) => {
    const w = state.demo.wedstrijden.find((x) => x.id === el.dataset.id);
    if (!confirm(`De wedstrijd tegen ${w.tegenstander} van ${dShort(w.datum)} weghalen? Aanmeldingen, opstelling en rijders gaan mee weg. Het logboek bewaart dat hij is weggehaald.`)) return;
    const ok = await busy(el, async () => { must(await sb.rpc('match_delete', { p_id: w.id })); return true; });
    if (ok) { sheet.close(); await busy(null, refresh); toast('Weggehaald'); }
  },
  // ── Don Carlo (spelercoach en coach) ──
  'dc-ask': async (el) => {
    const tekst = state.dc.tekst.trim();
    if (!tekst) return toast('Zeg of typ eerst wat Don Carlo moet doen.', true);
    dcMicStop();
    const think = document.createElement('p'); think.className = 'dc-think shimmer'; think.textContent = 'Don Carlo denkt na…';
    el.closest('.btn-row').after(think);
    const res = await busy(el, () => callFunction('don-carlo', { tekst, context: contextFor(state.demo, localDate()) }));
    think.remove();
    if (!res) return;
    const plan = planFor(res, { D: state.demo, members: ctx().members, keyOf: keyOfMember, today: localDate() });
    Object.assign(state.dc, { plan, done: null, melding: plan.kind === 'niet' ? plan.notes.join(' ') : null });
    if (plan.kind === 'niet') return render();
    openDcSheet(plan);
  },
  'dc-mic': (el) => dcMic(el),
  'dc-afgelasten': async (el) => {
    const w = state.demo.wedstrijden.find((x) => x.id === el.dataset.id);
    const ok = await busy(el, async () => { must(await sb.rpc('match_cancel', { p_id: w.id, p_afgelast: true })); return true; });
    if (!ok) return;
    await dcDone('wedstrijd_afgelasten', `Afgelast: tegen ${w.tegenstander}, ${dShort(w.datum)}`, async () => must(await sb.rpc('match_cancel', { p_id: w.id, p_afgelast: false })));
    sheet.close(); await busy(null, refresh); toast('Afgelast');
  },
  'dc-undo': async (el) => {
    const d = state.dc.done;
    if (!d || !confirm(`Ongedaan maken: ${d.samenvatting}?`)) return;
    const ok = await busy(el, async () => { await d.undo(); return true; });
    if (!ok) return;
    const { error } = await sb.rpc('don_carlo_log', { p_actie: 'ongedaan', p_zin: d.samenvatting });
    if (error) console.warn(error);
    state.dc.done = null; await busy(null, refresh); toast('Ongedaan gemaakt');
  },
  'concept': (el) => toast(`Concept: "${el.textContent.trim()}" wordt later gebouwd`),
  'note-read': (el) => { markRead([el.dataset.id]); location.hash = el.getAttribute('href'); },
  'notes-read': () => { markRead(notifications(ctx()).map((n) => n.id)); render(); },
  // ── Homepage-indeling ──
  'admin-filter': (el) => { state.adminFilter = el.dataset.filter; render(); },
  'member-open': (el) => openMemberSheet(el.dataset.id),
  'sheet-close': () => sheet.close(),
  'copy': (el) => copyText(el.dataset.text),
  'code-copy': (el) => copyText(el.dataset.text),
  'code-new': async (el) => {
    if (!confirm('Nieuwe teamcode maken? De oude code werkt dan niet meer voor nieuwe aanmeldingen.')) return;
    const code = await busy(el, async () => must(await sb.rpc('admin_new_team_code')));
    if (code) { toast('Nieuwe teamcode gemaakt'); render(); }
  },
  'photo-remove': async (el) => {
    if (!confirm('Je profielfoto verwijderen?')) return;
    const old = state.me.photo_path;
    const ok = await busy(el, async () => { must(await sb.rpc('set_my_photo', { p_path: null })); await sb.storage.from('avatars').remove([old]); return true; });
    if (ok) { await busy(null, refresh); toast('Foto verwijderd'); }
  },
  'member-role': (el) => {
    const m = memberById(el.dataset.id);
    const role = sheet.querySelector('[data-role-select]').value;
    if (role === m.role) return toast('Dat is al de rol');
    return adminAction(el, m.id, `${fullName(m)} wordt ${ROLE_LABEL[role]}. Doorgaan?`,
      async () => { must(await sb.rpc('admin_set_role', { p_member: m.id, p_role: role })); toast('Rol opgeslagen'); return true; });
  },
  'member-admin': (el) => {
    const m = memberById(el.dataset.id);
    const give = !m.is_admin;
    return adminAction(el, m.id, give ? `${fullName(m)} adminrecht geven? Een admin kan rollen wijzigen, de teamcode zien en accounts beheren.` : `${fullName(m)} het adminrecht afnemen?`,
      async () => { must(await sb.rpc('admin_set_admin', { p_member: m.id, p_value: give })); toast(give ? 'Adminrecht gegeven' : 'Adminrecht afgenomen'); return true; });
  },
  'member-reset': (el) => {
    const m = memberById(el.dataset.id);
    return adminAction(el, m.id, `${fullName(m)} een tijdelijk wachtwoord geven? Het huidige wachtwoord werkt dan niet meer.`,
      async () => (await callFunction('admin-user', { action: 'reset_password', member_id: m.id })).password);
  },
  'member-clear': (el) => {
    const m = memberById(el.dataset.id);
    const photo = el.dataset.what === 'photo';
    return adminAction(el, m.id, photo ? `De foto van ${fullName(m)} weghalen?` : `De bijnaam van ${fullName(m)} weghalen?`, async () => {
      if (photo && m.photo_path) await sb.storage.from('avatars').remove([m.photo_path]);
      must(await sb.rpc('admin_clear_profile', { p_member: m.id, p_nickname: !photo, p_photo: photo }));
      toast(photo ? 'Foto weggehaald' : 'Bijnaam weggehaald'); return true;
    });
  },
  'member-archive': (el) => {
    const m = memberById(el.dataset.id);
    const self = m.id === state.me.id;
    return adminAction(el, m.id, `${fullName(m)} archiveren? ${self ? 'Dit ben jij: je hebt daarna geen toegang meer tot het team. ' : ''}Het account verdwijnt uit de selectie, de historie blijft kloppen. Terugzetten kan altijd.`,
      async () => { must(await sb.rpc('admin_archive_member', { p_member: m.id, p_archived: true })); toast('Gearchiveerd'); return true; });
  },
  'member-unarchive': (el) => {
    const m = memberById(el.dataset.id);
    return adminAction(el, m.id, `${fullName(m)} terugzetten in het team?`,
      async () => { must(await sb.rpc('admin_archive_member', { p_member: m.id, p_archived: false })); toast('Teruggezet'); return true; });
  },
  'member-delete': (el) => {
    const m = memberById(el.dataset.id);
    return adminAction(el, m.id, `Het account van ${fullName(m)} DEFINITIEF verwijderen? Dit kan niet ongedaan worden gemaakt.`,
      async () => { await callFunction('admin-user', { action: 'delete', member_id: m.id }); toast('Account verwijderd'); return true; },
      { keepOpen: false });
  },
};

// Een wedstrijd uit de database in de vorm die de pagina's kennen. Uitslag, doelpunten en kaarten komen er in applyCratesAndResults bij.
// shortcut: wissels hebben nog geen tabel; die blijven leeg tot ze gebouwd worden. Rijders komen er in applyDrivers bij.
function toMatch(r) {
  const odc = state.demo.odc, tijd = r.tijd?.slice(0, 5) ?? null;
  return { id: r.id, datum: r.datum, tijd, start: new Date(`${r.datum}T${tijd ?? '23:59'}`).getTime(), tegenstander: r.tegenstander,
    odcThuis: r.thuis, thuis: r.thuis ? odc : r.tegenstander, uit: r.thuis ? r.tegenstander : odc, locatie: { naam: r.locatie ?? null }, afgelast: r.afgelast,
    status: 'gepland', ronde: null, nr: null, selectie: [], basis: {}, wissels: [], goals: [], kaarten: [], tegenH1: null, rust: null, spel: null, motm: { winnaars: [], stemmen: {} }, reacties: {}, rijders: [], gepubliceerd: false };
}

// ── Opstellingen: in de database staan member-id's, in de app gebruikersnamen ('gast:N' voor gastplekken) ──
const keyOfMember = (m) => m.username ?? (m.role === 'gast' ? `gast:${m.first_name.match(/(\d+)$/)?.[1]}` : null);
const idOfKey = (k) => state.members.find((m) => keyOfMember(m) === k && !m.archived_at)?.id ?? null;
function toKeys(periodes) {
  const key = new Map(state.members.filter((m) => !m.archived_at).map((m) => [m.id, keyOfMember(m)]));
  return periodes.map((p) => (p ? Object.fromEntries(Object.entries(p).map(([s, id]) => [s, key.get(id)]).filter(([, k]) => k)) : null));
}
const lineupIds = (periodes) => periodes.map((p) => (p ? Object.fromEntries(Object.entries(p).map(([s, k]) => [s, idOfKey(k)]).filter(([, id]) => id)) : null));
const gastIds = (gn) => Object.fromEntries(Object.entries(gn).map(([k, v]) => [idOfKey(k), v.trim().slice(0, 30)]).filter(([id, v]) => id && v));
function gastKeys(gn) {
  const key = new Map(state.members.filter((m) => !m.archived_at).map((m) => [m.id, keyOfMember(m)]));
  return Object.fromEntries(Object.entries(gn ?? {}).map(([id, v]) => [key.get(id), v]).filter(([k]) => k));
}
const luClear = (key) => { delete state.luDraft[key]; delete state.luGast[key]; state.luSel = null; };
// De definitieve opstelling is "gepubliceerd" voor de wedstrijdkaart, het hub-paneel en het homepage-vak.
function applyLineupToMatch(id) {
  const w = state.demo.wedstrijden.find((x) => x.id === id);
  if (!w) return;
  const t = state.lu.team[id];
  w.gepubliceerd = !!t; w.basis = t ? periodAt(t.periodes, 0) : {};
}
function applyLineups(teamRows, mine, concepts) {
  const keyOfId = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  const conc = {};
  for (const r of concepts) {
    const k = keyOfId.get(r.member_id);
    if (k) (conc[r.wedstrijd_id] ??= {})[k] = { periodes: toKeys(r.periodes), gasten: gastKeys(r.gasten), updated_at: r.updated_at };
  }
  state.lu = { mine: mine ? toKeys(mine.periodes) : null, mineGasten: gastKeys(mine?.gasten),
    team: Object.fromEntries(teamRows.map((r) => [r.wedstrijd_id, { periodes: toKeys(r.periodes), gasten: gastKeys(r.gasten) }])), concepts: conc };
  for (const w of state.demo.wedstrijden) applyLineupToMatch(w.id);
}

// Kratjes, uitslagen en correcties uit de database.
function applyCratesAndResults(crates, results, goals, corrections, cards) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  state.demo.kratjes = crates.map((r) => ({ datum: r.datum, speler: key.get(r.member_id), door: key.get(r.door) })).filter((r) => r.speler);
  state.demo.correcties = Object.fromEntries(corrections.map((r) => [key.get(r.member_id), { goals: r.goals, assists: r.assists, geel: r.geel, rood: r.rood }]).filter(([k]) => k));
  for (const r of results) {
    const w = state.demo.wedstrijden.find((x) => x.id === r.wedstrijd_id);
    if (!w) continue;
    w.voor = r.voor; w.tegen = r.tegen; w.tegenH1 = r.tegen_h1; w.status = 'gespeeld';
    w.goals = goals.filter((g) => g.wedstrijd_id === r.wedstrijd_id)
      .map((g) => ({ min: null, door: g.door ? key.get(g.door) ?? null : 'eigen', assist: g.assist ? key.get(g.assist) ?? null : null,
        helft: g.helft, periode: g.periode, assistPeriode: g.assist_periode }));
    w.kaarten = cards.filter((k) => k.wedstrijd_id === r.wedstrijd_id && key.has(k.member_id)).map((k) => ({ speler: key.get(k.member_id), kleur: k.kleur, helft: k.helft }));
    w.rust = ruststand(w);
    // In de wedstrijdselectie (telt als "Wed."): wie Aanwezig zei, plus wie scoorde of een assist gaf.
    w.selectie = [...new Set([...Object.keys(w.reacties).filter((k) => w.reacties[k] === 'ja'), ...w.goals.flatMap((g) => [g.door, g.assist]).filter((k) => k && k !== 'eigen')])];
  }
}

// Fantasy en ODCorito: de lijst die de staf apart opsloeg (anders null: dan geldt de afgeleide lijst, zie spelActies).
function applySpel(corr, acties) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  for (const r of corr) {
    const w = state.demo.wedstrijden.find((x) => x.id === r.wedstrijd_id);
    if (w) w.spel = { door: key.get(r.updated_by) ?? null, wanneer: r.updated_at, acties: acties.filter((a) => a.wedstrijd_id === r.wedstrijd_id)
      .map((a) => ({ soort: a.soort, speler: key.get(a.member_id) ?? null, linie: a.linie, helft: a.helft, doel: a.doel_nr, kleur: a.kleur })) };
  }
}

// ODCorito: voorspellingen per wedstrijd en topscorers per seizoenshelft, per deelnemer (sleutel = gebruikersnaam).
function applyOdc(rows, tops) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  for (const r of rows) {
    const w = state.demo.wedstrijden.find((x) => x.id === r.wedstrijd_id), k = key.get(r.member_id);
    if (w && k) (w.voorspellingen ??= {})[k] = { voor: r.voor, tegen: r.tegen, rustVoor: r.rust_voor, rustTegen: r.rust_tegen, wanneer: r.updated_at };
  }
  state.demo.odcTop = {};
  for (const r of tops) {
    const k = key.get(r.member_id);
    if (k) (state.demo.odcTop[k] ??= {})[r.helft] = { top: [r.top1, r.top2, r.top3].map((id) => key.get(id) ?? null), wanneer: r.gekozen_op };
  }
}

// Man of the Match: winnaars komen pas na de 48 uur mee; van de stemmen alleen je eigen keuze.
function applyMotm(rounds, mine) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  for (const r of rounds) {
    const w = state.demo.wedstrijden.find((x) => x.id === r.wedstrijd_id);
    if (!w) continue;
    const sluit = new Date(r.sluit), keuze = mine.find((v) => v.wedstrijd_id === r.wedstrijd_id)?.keuze;
    w.motm = { winnaars: (r.winnaars ?? []).map((id) => key.get(id)).filter(Boolean), vast: r.winnaars !== null, stemmen: {}, sluit: sluit.getTime(),
      sluitDatum: localDate(sluit), sluitTijd: sluit.toTimeString().slice(0, 5), keuze: keuze ? key.get(keuze) ?? null : null };
  }
}

// Rijschema: wie rijdt per uitwedstrijd.
function applyDrivers(rows) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  for (const r of rows) {
    const w = state.demo.wedstrijden.find((x) => x.id === r.wedstrijd_id), k = key.get(r.member_id);
    if (w && k) w.rijders.push(k);
  }
}

// Boetelijst en boetes uit de database (de pot begint bij 0).
function applyFines(types, fines) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  state.demo.boetelijst = types.map((t) => ({ id: t.id, naam: t.naam, bedrag: Number(t.bedrag), kaart: t.kaart ?? null }));
  state.demo.boetes = fines.map((f) => ({ id: f.id, datum: f.datum, speler: key.get(f.member_id), door: key.get(f.door), naam: f.naam, bedrag: Number(f.bedrag), wedstrijd: f.wedstrijd_id, type: f.type_id ?? null }))
    .filter((f) => f.speler);
}

// Polls uit de database. Bij een anonieme poll komt alleen je eigen stem mee;
// de aantallen komen voor elke poll uit poll_counts.
function applyPolls(polls, votes, counts) {
  const key = new Map(state.members.map((m) => [m.id, keyOfMember(m)]));
  state.demo.polls = polls.map((p) => ({
    id: p.id, vraag: p.vraag, opties: p.opties, sluit: p.sluit_datum, tijd: p.sluit_tijd?.slice(0, 5) ?? null,
    deadline: new Date(`${p.sluit_datum}T${p.sluit_tijd ?? '23:59'}`).getTime(), anoniem: p.anoniem, door: key.get(p.door),
    stemmen: Object.fromEntries(votes.filter((v) => v.poll_id === p.id && key.has(v.member_id)).map((v) => [key.get(v.member_id), v.optie])),
    tellingen: p.opties.map((_, i) => counts.find((x) => x.poll_id === p.id && x.optie === i)?.n ?? 0),
  }));
}

function openDriversSheet(w) {
  if (!w) return;
  const list = state.members.filter((m) => !m.archived_at && !m.is_hidden && m.role !== 'gast');
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>Rijders kiezen</h2><div class="muted small">${esc(dShort(w.datum))} naar ${esc(w.tegenstander)} · hoogstens 6. Wie rijdt krijgt een melding.</div></div></div>
    <form data-form="drivers" data-id="${esc(w.id)}" novalidate>
      ${list.map((m) => `<label class="check"><input type="checkbox" name="m" value="${m.id}"${w.rijders.includes(keyOfMember(m)) ? ' checked' : ''}>${esc(fullName(m))}</label>`).join('')}
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">Opslaan</button>
    </form>
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}

async function saveDrivers(form) {
  const ids = new FormData(form).getAll('m').map(String);
  if (ids.length > 6) return formError(form, 'Kies hoogstens 6 rijders.');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => {
    must(await sb.rpc('set_match_drivers', { p_wedstrijd: form.dataset.id, p_members: ids })); return true;
  });
  if (!ok) return;
  sheet.close(); await busy(null, refresh); toast('Rijders opgeslagen');
}

function openPollSheet() {
  const optRow = (n) => `<label>Antwoord ${n} <input type="text" name="optie" maxlength="80"${n <= 2 ? ' required' : ''}></label>`;
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>Poll maken</h2><div class="muted small">Iedereen kan stemmen en zijn stem wijzigen tot de deadline.</div></div></div>
    <form data-form="poll" novalidate>
      <label>Vraag <input type="text" name="vraag" maxlength="120" required></label>
      <div data-opts class="poll-opts">${[1, 2, 3].map(optRow).join('')}</div>
      <button type="button" class="btn ghost sm" data-action="poll-opt-add">${icon('plus')}Antwoord toevoegen</button>
      <div class="field-row">
        <label>Stemmen tot <input type="date" name="datum" min="${localDate()}" required></label>
        <label>Tijd <span class="hint">Optioneel</span><input type="time" name="tijd"></label>
      </div>
      <label class="check"><input type="checkbox" name="anoniem">Anoniem (niemand ziet wie wat stemde)</label>
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">Poll plaatsen</button>
    </form>
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}

async function savePoll(form) {
  const f = new FormData(form), v = (k) => String(f.get(k) ?? '').trim();
  const opties = f.getAll('optie').map((x) => String(x).trim()).filter(Boolean);
  if (!v('vraag')) return formError(form, 'Vul een vraag in.');
  if (opties.length < 2) return formError(form, 'Geef minstens 2 antwoorden.');
  if (new Set(opties.map((x) => x.toLowerCase())).size !== opties.length) return formError(form, 'Twee antwoorden zijn hetzelfde.');
  if (!v('datum')) return formError(form, 'Kies tot wanneer je kunt stemmen.');
  if (new Date(`${v('datum')}T${v('tijd') || '23:59'}`).getTime() <= Date.now()) return formError(form, 'De deadline is al voorbij.');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => {
    must(await sb.rpc('poll_add', { p_vraag: v('vraag'), p_opties: opties, p_sluit_datum: v('datum'), p_sluit_tijd: v('tijd') || null, p_anoniem: !!f.get('anoniem') })); return true;
  });
  if (!ok) return;
  sheet.close(); await busy(null, refresh); toast('Poll geplaatst');
}

// ───────── Toepen (scorebord op dit toestel) ─────────
// Bewaren na elke tik. fx = speler die net op armoede kwam: alleen deze ene weergave krijgt het effect.
function toepCommit(fx) {
  const t = state.toep;
  try { T.save(localStorage, t); } catch { toast('Opslaan op dit toestel lukt niet'); }
  const settings = sheet.open && sheet.querySelector('[data-toep-settings]');
  t.fx = fx; render(); delete t.fx;
  if (settings) { sheet.innerHTML = toepSettings(ctx()); sheet.showModal(); }
}
const buzz = (ms) => { if (state.toep.setup.trillen) navigator.vibrate?.(ms); };
function toepJoin(naam) {
  const p = state.toep.potje, n = T.addPlayer(p, naam);
  if (!n) { toast(p.spelers.length >= T.MAX_SPELERS ? `Hoogstens ${T.MAX_SPELERS} spelers` : 'Vul een (nieuwe) naam in'); return; }
  sheet.close(); toepCommit(); toast(`${n} doet mee`);
}
function toepAddName(naam) {
  const n = T.cleanName(state.toep.setup.namen, naam);
  if (!n) { toast(state.toep.setup.namen.length >= T.MAX_SPELERS ? `Hoogstens ${T.MAX_SPELERS} spelers` : 'Vul een (nieuwe) naam in'); return false; }
  state.toep.setup.namen.push(n); toepCommit(); return true;
}
function toepFinish() {
  const t = state.toep, p = t.potje;
  if (!p.klaar && p.log.length && !confirm('Potje stoppen? De stand van dit potje gaat weg.')) return;
  t.setup.namen = p.spelers.map((s) => s.naam);
  t.potje = null; toepCommit();
}

// ───────── Darts (scorebord op dit toestel) ─────────
function dartsCommit() {
  const d = state.darts;
  d.invoer = ''; d.fout = null;
  try { DT.save(localStorage, { setup: d.setup, potje: d.potje }); } catch { toast('Opslaan op dit toestel lukt niet'); }
  render();
}
// Worp invoeren; bij uitgooien eerst vragen met hoeveel pijlen (als dat aan staat en er keus is).
function dartsGooi(score) {
  const d = state.darts, r = DT.check(d.potje, score);
  if (r.fout) { d.fout = r.fout; d.invoer = ''; return render(); }
  if (r.uit && d.setup.pijlen && r.min < 3) {
    const st = DT.stand(d.potje);
    sheet.innerHTML = dartsUitSheet(st.spelers[st.aan].naam, score, r.min); sheet.showModal(); return;
  }
  dartsBeurt(score, 3);
}
function dartsBeurt(score, pijlen) {
  const p = state.darts.potje, wie = DT.stand(p).aan, r = DT.gooi(p, score, pijlen);
  if (r.fout) return;
  const st = DT.stand(p), naam = st.spelers[wie].naam;
  if (r.bust) piep('bust');
  else if (r.uit) { piep('leg'); toast(st.winnaar != null ? `${naam} wint het potje!` : `${naam} wint de leg`); }
  else if (score === 180) { piep('180'); toast('180!'); }
  dartsCommit();
}
// Korte toon zonder geluidsbestanden: 180, bust of leg.
let audio = null;
function piep(soort) {
  if (!state.darts.setup.geluid) return;
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    const tonen = { 180: [660, 880, 1046], bust: [220, 150], leg: [523, 659, 784] }[soort];
    o.type = soort === 'bust' ? 'sawtooth' : 'triangle';
    tonen.forEach((f, i) => o.frequency.setValueAtTime(f, t + i * 0.09));
    g.gain.setValueAtTime(0.12, t); g.gain.exponentialRampToValueAtTime(0.001, t + tonen.length * 0.09 + 0.12);
    o.connect(g).connect(audio.destination); o.start(t); o.stop(t + tonen.length * 0.09 + 0.12);
  } catch { /* geen geluid: niet erg */ }
}

// Boete uitdelen: speler en boete uit de boetelijst (naam en bedrag legt de database vast).
function openFineSheet(key, type = null) {
  const c = ctx();
  const spelers = c.members.filter((m) => FINE_ROLES.includes(m.role));
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>Boete uitdelen</h2><div class="muted small">Komt meteen in de pot en in het logboek.</div></div></div>
    <form data-form="fine" novalidate>
      <label>Speler <select name="speler" required><option value="">Kies een speler</option>
        ${spelers.map((m) => `<option value="${esc(m.username)}"${m.username === key ? ' selected' : ''}>${esc(fullName(m))}</option>`).join('')}</select></label>
      <label>Boete <select name="boete" required><option value="">Kies een boete</option>
        ${state.demo.boetelijst.map((b) => `<option value="${esc(b.id)}"${b.id === type ? ' selected' : ''}>${esc(b.naam)} (${esc(euro2(b.bedrag))})</option>`).join('')}</select></label>
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">Uitdelen</button>
    </form>
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}

// Boetelijst aanpassen: naam en bedrag wijzigen, toevoegen of weghalen (spelercoach/coach).
function openFineTypeSheet(id) {
  const t = id ? state.demo.boetelijst.find((x) => x.id === id) : null;
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>${t ? 'Boete wijzigen' : 'Boete toevoegen'}</h2>
      <div class="muted small">${t ? 'Geldt voor nieuwe boetes; al uitgedeelde boetes houden hun bedrag.' : 'Komt onderaan de boetelijst.'}</div></div></div>
    <form data-form="finetype" novalidate${t ? ` data-id="${esc(t.id)}"` : ''}>
      <label>Naam <input type="text" name="naam" maxlength="60" value="${esc(t?.naam ?? '')}" required></label>
      <label>Bedrag in euro <input type="text" name="bedrag" inputmode="decimal" value="${t ? Number(t.bedrag).toFixed(2).replace('.', ',') : ''}" required></label>
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">${t ? 'Opslaan' : 'Toevoegen'}</button>
    </form>
    ${t && !t.kaart ? `<button class="btn ghost" data-action="ft-del" data-id="${esc(t.id)}">${icon('x')}Uit de lijst halen</button>` : ''}
    ${t?.kaart ? '<p class="muted small">Deze boete gaat automatisch bij een kaart en kan niet uit de lijst; het bedrag kan wel anders.</p>' : ''}
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}
async function saveFineType(form) {
  const f = new FormData(form), naam = String(f.get('naam') ?? '').trim(), raw = String(f.get('bedrag') ?? '').trim().replace(/^€\s*/, '').replace(',', '.');
  const bedrag = Number(raw);
  if (!naam) return formError(form, 'Vul een naam in.');
  if (!/^\d+(\.\d{1,2})?$/.test(raw) || bedrag <= 0 || bedrag > 500) return formError(form, 'Vul een bedrag in, bijvoorbeeld 2,50 (hoogstens € 500).');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => { must(await sb.rpc('fine_type_save', { p_id: form.dataset.id ?? null, p_naam: naam, p_bedrag: bedrag })); return true; });
  if (!ok) return;
  sheet.close(); await busy(null, refresh); toast(form.dataset.id ? 'Boete gewijzigd' : 'Boete toegevoegd');
}

async function saveFine(form) {
  const f = new FormData(form), key = String(f.get('speler') ?? ''), type = String(f.get('boete') ?? '');
  if (!key) return formError(form, 'Kies een speler.');
  if (!type) return formError(form, 'Kies een boete.');
  formError(form);
  const fid = await busy(form.querySelector('[type=submit]'), async () => must(await sb.rpc('fine_add', { p_member: idOfKey(key), p_type: type })) ?? true);
  if (!fid) return;
  const m = state.members.find((x) => x.username === key);
  if (form.dataset.dc) await dcDone('boete', `Boete voor ${m ? fullName(m) : key}: ${state.demo.boetelijst.find((b) => b.id === type)?.naam ?? ''}`, async () => must(await sb.rpc('fine_delete', { p_id: fid })));
  sheet.close();
  await busy(null, refresh);
  toast(`Boete uitgedeeld aan ${m ? m.first_name : key}`);
}

// Uitslag invullen: eindstand en per doelpunt van ODC wie scoorde en de assist.
// Uitslag in twee helften (Rob 2026-12-15). Per helft: doelpunten van ODC en de tegenstander, de doelpuntrijen en de kaarten;
// de eindstand is de som. Op mobiel tabs, vanaf 700px naast elkaar. Doelpunten en kaarten zonder helft (een uitslag van vóór de
// helften, of van Don Carlo) staan in het blok "Helft nog kiezen"; opslaan kan pas als dat blok leeg is. Geen minuut per doelpunt.
const helftNaam = (h) => `${h}e helft`;
const tegenKort = (w) => w.tegenstander.replace(/\s+O23-\d+$/, '');
function openResultSheet(w, pre = null) {
  const c = ctx(), tegen = tegenKort(w), v = { ...w, ...pre }, voor = v.voor ?? 0, tg = v.tegen ?? 0;
  const goals = (v.goals ?? []).slice(0, voor);
  while (goals.length < voor) goals.push({}); // Don Carlo: meer doelpunten dan bekende scorers
  const kaarten = v.kaarten ?? [], heeftH = (x) => x.helft === 1 || x.helft === 2;
  // tegendoelpunten in de 1e helft: uit de opgeslagen uitslag (zolang de eindstand gelijk is), of 0 bij 0 tegen; anders onbekend
  const tegenH1 = !tg ? 0 : tg === w.tegen && w.tegenH1 != null ? w.tegenH1 : null;
  const los = goals.filter((g) => !heeftH(g)), kLos = kaarten.filter((k) => !heeftH(k));
  const panel = (h) => {
    const gs = goals.filter((g) => g.helft === h);
    return `<section class="helft" data-h="${h}" id="helft-${h}" role="tabpanel" aria-labelledby="tab-helft-${h}">
      <h3>${helftNaam(h)}</h3>
      <div class="field-row">
        <label>ODC <input type="number" name="voor_h" inputmode="numeric" min="0" max="30" value="${gs.length}"></label>
        <label>${esc(tegen)} <input type="number" name="tegen_h" inputmode="numeric" min="0" max="30" value="${tegenH1 == null ? '' : h === 1 ? tegenH1 : tg - tegenH1}" placeholder="?"></label>
      </div>
      <div data-goals>${goalRows(c, w, h, gs.length, gs)}</div>
      <div class="goal-row"><b>Kaarten</b><div data-cards>${kaarten.filter((k) => k.helft === h).map((k) => cardRow(c, k)).join('')}</div>
        <button type="button" class="btn ghost sm" data-action="card-add">${icon('plus')}Kaart toevoegen</button></div>
      ${h === 1 ? `<button type="button" class="btn ghost naar-h2" data-action="helft" data-h="2">Naar 2e helft${icon('chevron')}</button>` : ''}
    </section>`;
  };
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>${w.status === 'gespeeld' ? 'Uitslag wijzigen' : 'Uitslag invullen'}</h2>
      <div class="muted small">${esc(w.odcThuis ? 'Thuis' : 'Uit')} tegen ${esc(tegen)} · ${esc(dShort(w.datum))}</div></div></div>
    <form data-form="result" data-id="${esc(w.id)}" novalidate>
      <div class="helften" data-actief="1">
        <div class="tabs" role="tablist" aria-label="Helft">${[1, 2].map((h) => `<button type="button" role="tab" id="tab-helft-${h}" aria-controls="helft-${h}" aria-selected="${h === 1}" data-action="helft" data-h="${h}">${helftNaam(h)}</button>`).join('')}</div>
        ${los.length || kLos.length ? `<section class="helft-kies" data-kies><b>Helft nog kiezen</b>
          <p class="small m0">${pre ? 'Don Carlo weet niet in welke helft dit gebeurde.' : 'Deze uitslag is ingevuld voordat er per helft werd geregistreerd.'} Kies per regel de helft; opslaan kan als dit blok leeg is.</p>
          ${los.map((g) => goalRow(c, w, 0, 0, g)).join('')}${kLos.map((k) => cardRow(c, k, true)).join('')}</section>` : ''}
        ${panel(1)}${panel(2)}
      </div>
      <p class="eindstand" data-eind></p>
      ${w.status === 'gespeeld' && !w.rust ? `<p class="muted small m0">Nu opgeslagen: ODC ${w.voor} – ${w.tegen} ${esc(tegen)}.${w.tegenH1 == null && w.tegen ? ' Vul per helft in hoeveel doelpunten de tegenstander maakte.' : ''}</p>` : ''}
      <p class="muted small m0">Een kaart geeft automatisch de boete Geel of Rood in de boetepot.</p>
      <div class="spel-knop"><button type="button" class="btn ghost sm" data-action="spel-open" data-id="${esc(w.id)}"${w.status === 'gespeeld' ? '' : ' disabled'}>${icon('target')}Fantasy en ODCorito${w.spel ? ` ${AANGEPAST}` : ''}</button>
        <span class="muted small">${w.status === 'gespeeld' ? 'Gaat uit van de opgeslagen uitslag.' : 'Kan als de uitslag is opgeslagen.'}</span></div>
      ${w.spel ? '<p class="notice small m0">Fantasy en ODCorito zijn handmatig aangepast voor deze wedstrijd; controleer ze na het opslaan.</p>' : ''}
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">Opslaan</button>
    </form>
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  const form = sheet.querySelector('form');
  eindstand(form);
  if (!sheet.open) sheet.showModal();
}
// Eindstand = som van de helften (plus doelpunten die nog geen helft hebben); alleen weergave.
function eindstand(form) {
  const w = state.demo.wedstrijden.find((x) => x.id === form.dataset.id);
  const som = (n) => [...form.querySelectorAll(`[name=${n}]`)].reduce((s, i) => (s == null || i.value === '' ? null : s + (Number(i.value) || 0)), 0);
  const v = som('voor_h'), voor = v == null ? null : v + form.querySelectorAll('[data-kies] [data-los="goal"]').length, tegen = som('tegen_h');
  form.querySelector('[data-eind]').innerHTML = `Eindstand: <b class="num">ODC ${voor ?? '?'} – ${tegen ?? '?'}</b> ${esc(tegenKort(w))}`;
}
// Mobiel: tab wisselen. Breed: beide panelen staan er altijd.
function showHelft(form, h) {
  const box = form.querySelector('.helften');
  box.dataset.actief = h;
  box.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.h === String(h))));
  box.querySelector('.tabs').scrollIntoView({ block: 'nearest' });
}
// Automatisch door naar de 2e helft (alleen mobiel): zodra elk doelpunt van de 1e helft een scorer heeft, na 1,5 seconde.
// Een aanraking of focus in de 1e helft annuleert dat; er is nooit een sprong terug en hij springt hooguit één keer.
let sprong = null;
function armSprong(form) {
  if (form.dataset.sprong || !matchMedia('(max-width: 699px)').matches) return;
  const p1 = form.querySelector('.helft[data-h="1"]'), doors = [...p1.querySelectorAll('[data-goal] [name=door]')];
  if (!doors.length || doors.some((d) => !d.value)) return;
  const stop = () => { clearTimeout(sprong); p1.removeEventListener('pointerdown', stop); p1.removeEventListener('focusin', stop); };
  stop();
  sprong = setTimeout(() => {
    stop();
    if (!form.isConnected || form.dataset.sprong || form.querySelector('.helften').dataset.actief !== '1') return;
    form.dataset.sprong = 'klaar'; showHelft(form, 2);
  }, 1500);
  setTimeout(() => { p1.addEventListener('pointerdown', stop); p1.addEventListener('focusin', stop); }); // pas na deze keuze luisteren
}
// Doelpuntrijen van één helft; prev: wat er al stond (scorer, assist, wisselbeurten).
function goalRows(c, w, h, n, prev) {
  let html = '';
  for (let i = 0; i < Math.min(Math.max(n, 0), 30); i++) html += goalRow(c, w, h, i + 1, prev[i] ?? {});
  return html || '<p class="muted small m0">Geen doelpunten voor ODC in deze helft.</p>';
}
// h = 0: een doelpunt zonder helft (blok "Helft nog kiezen"); dan knoppen om de helft te kiezen in plaats van de wisselbeurt.
function goalRow(c, w, h, nr, g) {
  const ps = c.members.filter((m) => m.role === 'speler' || m.role === 'spelercoach'), gs = c.members.filter((m) => m.role === 'gast');
  const opts = (cur) => [...ps, ...gs].map((m) => { const k = keyOfMember(m); return `<option value="${esc(k)}"${cur === k ? ' selected' : ''}>${esc(fullName(m))}</option>`; }).join('');
  return `<div class="goal-row" ${h ? 'data-goal' : 'data-los="goal"'}><b>${h ? `Doelpunt ${nr}` : 'Doelpunt, helft onbekend'}</b><div class="field-row">
      <label>Gescoord door <select name="door"><option value="">Kies…</option>${opts(g.door)}<option value="eigen"${g.door === 'eigen' ? ' selected' : ''}>Eigen doelpunt tegenstander</option></select></label>
      <label>Assist <select name="assist"><option value="">Geen / onbekend</option>${opts(g.assist)}</select></label></div>
    ${h ? `<div data-keuze>${keuzeVelden(c, w, h, g)}</div>` : zetKnoppen}</div>`;
}
const zetKnoppen = `<div class="zet">${[1, 2].map((h) => `<button type="button" class="btn ghost sm" data-action="helft-zet" data-h="${h}">Naar ${helftNaam(h)}</button>`).join('')}</div>`;
// Wisselbeurt kiezen, alleen als de scorer of aangever in deze helft in twee linies stond (definitieve opstelling). Geen standaardkeuze.
function keuzeVelden(c, w, h, g) {
  const periodes = c.lu.team[w.id]?.periodes;
  const veld = (key, name, label, cur) => {
    const r = liniesVanSpeler(periodes, key === 'eigen' ? null : key, h);
    return r.keuze ? `<label>${label} <select name="${name}"><option value="">Kies…</option>${r.opties.map((o) => `<option value="${o.periode}"${cur === o.periode ? ' selected' : ''}>${PERIODES[o.periode]}, ${LINIE_NAAM[o.linie]}</option>`).join('')}</select>
      <small class="muted">Stond in deze helft in twee linies</small></label>` : '';
  };
  const html = veld(g.door, 'periode', 'Wisselbeurt scorer', g.periode) + veld(g.assist, 'assist_periode', 'Wisselbeurt assist', g.assistPeriode);
  return html ? `<div class="field-row">${html}</div>` : '';
}
// Wat er in een helft (of het hele formulier) staat; periode leeg = '' als er wel een keuzeveld is.
const optNum = (r, n) => { const s = r.querySelector(`[name=${n}]`); return s ? (s.value === '' ? '' : Number(s.value)) : null; };
const readGoal = (r) => ({ door: r.querySelector('[name=door]').value, assist: r.querySelector('[name=assist]').value, periode: optNum(r, 'periode'), assistPeriode: optNum(r, 'assist_periode') });
const readGoals = (box) => [...box.querySelectorAll('[data-goal]')].map(readGoal);
const readCards = (box) => [...box.querySelectorAll('[data-cards] .card-row')].map((r) => ({ speler: r.querySelector('[name=kaart_speler]').value, kleur: r.querySelector('[name=kaart_kleur]').value }));
// Eén kaart: speler (of gastplek) en geel of rood. los: kaart zonder helft (blok "Helft nog kiezen").
function cardRow(c, k = {}, los = false) {
  const ms = c.members.filter((m) => m.role === 'speler' || m.role === 'spelercoach' || m.role === 'gast');
  const row = `<div class="field-row card-row">
    <label>Speler <select name="kaart_speler"><option value="">Kies…</option>${ms.map((m) => { const key = keyOfMember(m); return `<option value="${esc(key)}"${k.speler === key ? ' selected' : ''}>${esc(fullName(m))}</option>`; }).join('')}</select></label>
    <label>Kaart <select name="kaart_kleur"><option value="geel">Geel</option><option value="rood"${k.kleur === 'rood' ? ' selected' : ''}>Rood</option></select></label>
    <button type="button" class="btn ghost sm" data-action="card-del" aria-label="Kaart weghalen">${icon('x')}</button></div>`;
  return los ? `<div class="goal-row" data-los="card"><b>Kaart, helft onbekend</b>${row}${zetKnoppen}</div>` : row;
}
// Regel uit "Helft nog kiezen" naar een helft.
function helftZet(el) {
  const row = el.closest('[data-los]'), form = el.closest('form'), h = Number(el.dataset.h), c = ctx();
  const panel = form.querySelector(`.helft[data-h="${h}"]`), w = state.demo.wedstrijden.find((x) => x.id === form.dataset.id);
  if (row.dataset.los === 'goal') {
    const prev = [...readGoals(panel), { door: row.querySelector('[name=door]').value, assist: row.querySelector('[name=assist]').value }];
    panel.querySelector('[name=voor_h]').value = prev.length;
    panel.querySelector('[data-goals]').innerHTML = goalRows(c, w, h, prev.length, prev);
  } else panel.querySelector('[data-cards]').insertAdjacentHTML('beforeend', cardRow(c, { speler: row.querySelector('[name=kaart_speler]').value, kleur: row.querySelector('[name=kaart_kleur]').value }));
  row.remove(); kiesKlaar(form);
  toast(`Naar de ${helftNaam(h)}`);
}
function kiesKlaar(form) {
  const kies = form.querySelector('[data-kies]');
  if (kies && !kies.querySelector('[data-los]')) kies.remove();
  eindstand(form);
}
async function saveResult(form) {
  const w = state.demo.wedstrijden.find((x) => x.id === form.dataset.id), tegenNaam = tegenKort(w);
  if (form.querySelector('[data-kies] [data-los]')) return formError(form, 'Kies eerst bij elk doelpunt en elke kaart onder "Helft nog kiezen" de helft.');
  const goals = [], kaarten = []; let voor = 0, tegen = 0, tegenH1 = 0;
  for (const h of [1, 2]) {
    const p = form.querySelector(`.helft[data-h="${h}"]`), vh = p.querySelector('[name=voor_h]').value, th = p.querySelector('[name=tegen_h]').value;
    const geldig = (x) => x !== '' && Number.isInteger(Number(x)) && Number(x) >= 0 && Number(x) <= 30;
    if (!geldig(vh)) return formError(form, `Vul in de ${helftNaam(h)} in hoeveel doelpunten ODC maakte.`);
    if (!geldig(th)) return formError(form, `Vul in de ${helftNaam(h)} in hoeveel doelpunten ${tegenNaam} maakte.`);
    voor += Number(vh); tegen += Number(th); if (h === 1) tegenH1 = Number(th);
    goals.push(...readGoals(p).map((g) => ({ ...g, helft: h })));
    kaarten.push(...readCards(p).map((k) => ({ ...k, helft: h })));
  }
  if (voor > 30 || tegen > 30) return formError(form, 'Vul een geldige eindstand in.');
  if (goals.length !== voor) return formError(form, 'Vul bij elk doelpunt in wie scoorde.');
  if (goals.some((g) => !g.door)) return formError(form, 'Kies bij elk doelpunt wie scoorde.');
  if (goals.some((g) => g.door === 'eigen' && g.assist)) return formError(form, 'Een eigen doelpunt van de tegenstander heeft geen assist.');
  if (goals.some((g) => g.assist && g.door === g.assist)) return formError(form, 'Scorer en assist kunnen niet dezelfde zijn.');
  if (goals.some((g) => g.periode === '' || g.assistPeriode === '')) return formError(form, 'Kies bij elk doelpunt de wisselbeurt waar dat gevraagd wordt: die speler stond in die helft in twee linies.');
  if (kaarten.some((k) => !k.speler)) return formError(form, 'Kies bij elke kaart de speler, of haal de kaart weg.');
  const per = (s, kleur) => kaarten.filter((k) => k.speler === s && k.kleur === kleur).length;
  if (kaarten.some((k) => per(k.speler, 'geel') > 2 || per(k.speler, 'rood') > 1)) return formError(form, 'Een speler kan per wedstrijd hoogstens 2 gele en 1 rode kaart krijgen.');
  formError(form);
  const goalOut = (g) => ({ door: g.door === 'eigen' ? null : idOfKey(g.door), assist: g.assist ? idOfKey(g.assist) : null, helft: g.helft ?? null, periode: g.periode ?? null, assist_periode: g.assistPeriode ?? null });
  const cardOut = (k) => ({ speler: idOfKey(k.speler), kleur: k.kleur, helft: k.helft ?? null });
  const p = { p_wedstrijd: w.id, p_voor: voor, p_tegen: tegen, p_goals: goals.map(goalOut), p_kaarten: kaarten.map(cardOut), p_tegen_h1: tegenH1 };
  // herstel voor Don Carlo: de uitslag zoals die was, met helften en wisselbeurten
  const prev = w.status === 'gespeeld' ? { p_wedstrijd: w.id, p_voor: w.voor, p_tegen: w.tegen, p_goals: w.goals.map(goalOut), p_kaarten: (w.kaarten ?? []).map(cardOut), p_tegen_h1: w.tegenH1 ?? null } : null;
  const btnRect = form.querySelector('[type=submit]').getBoundingClientRect();
  const ok = await busy(form.querySelector('[type=submit]'), async () => { must(await sb.rpc('set_match_result', p)); return true; });
  if (!ok) return;
  if (form.dataset.dc) await dcDone('uitslag_odc', `${w.thuis} – ${w.uit}: ODC ${voor}, tegenstander ${tegen}, ${goals.length} doelpunt${goals.length === 1 ? '' : 'en'}, ${kaarten.length} kaart${kaarten.length === 1 ? '' : 'en'}`,
    async () => must(await (prev ? sb.rpc('set_match_result', prev) : sb.rpc('clear_match_result', { p_wedstrijd: w.id }))));
  sheet.close(); await busy(null, refresh); toast('Uitslag opgeslagen');
  if (voor > tegen) FX.confetti(btnRect); // feest bij winst
}

// ── Fantasy en ODCorito (Rob 2026-12-15): één lijst met doelpunten, assists en kaarten, met speler, linie en helft ──
// Standaard afgeleid uit de uitslag en de definitieve opstelling (spelActies); slaat de staf iets op, dan geldt die lijst voor
// beide spellen. De gewone registratie blijft altijd ongemoeid. state.spel = { id, tab, rows, terug, dirty }; rid = vaste sleutel per regel.
const AANGEPAST = '<span class="badge red">aangepast</span>';
const lidNaam = (k) => { const m = state.members.find((x) => keyOfMember(x) === k); return m ? fullName(m) : k; };
const SOORT_NAAM = { doelpunt: 'Doelpunt', assist: 'Assist', kaart: 'Kaart' };
let spelRid = 0;
function spelRows(acties) {
  const rows = acties.map((a) => ({ rid: ++spelRid, soort: a.soort, speler: a.speler ?? '', linie: a.linie ?? null, helft: a.helft ?? null, doel: a.doel, kleur: a.kleur ?? null }));
  for (const r of rows) r.doel = r.soort !== 'assist' ? '' : r.doel ? rows[r.doel - 1]?.rid ?? '' : 'gast';
  return rows;
}
const spelBasis = (c, w) => spelActies({ ...w, spel: null }, c.lu.team[w.id]?.periodes);
function openSpelSheet(w, terug = null) {
  state.spel = { id: w.id, tab: 'fantasy', rows: spelRows(spelActies(w, ctx().lu.team[w.id]?.periodes)), terug, terugTop: sheet.scrollTop, dirty: false };
  renderSpel();
  sheet.scrollTop = 0;
  if (!sheet.open) sheet.showModal();
}
function renderSpel() {
  const c = ctx(), s = state.spel, w = c.D.wedstrijden.find((x) => x.id === s.id), top = sheet.scrollTop;
  // "aangepast": regels die niet in de afgeleide lijst staan (soort, speler, linie, helft, kleur)
  const sig = (r) => [r.soort, r.speler, r.linie ?? '', r.helft ?? '', r.kleur ?? ''].join('|');
  const pool = spelBasis(c, w).map(sig), anders = new Set();
  for (const r of s.rows) { const i = pool.indexOf(sig(r)); if (i < 0) anders.add(r.rid); else pool.splice(i, 1); }
  const gelijk = !anders.size && !pool.length;
  const ps = c.members.filter((m) => m.role === 'speler' || m.role === 'spelercoach');
  const opt = (v, t, cur) => `<option value="${esc(v)}"${String(cur ?? '') === String(v) ? ' selected' : ''}>${esc(t)}</option>`;
  const sel = (r, f, label, opts) => `<label>${label} <select data-spel="${f}" data-rid="${r.rid}">${opts}</select></label>`;
  const spelerSel = (r) => sel(r, 'speler', 'Speler', `${opt('', 'Kies…', r.speler)}${ps.map((m) => opt(keyOfMember(m), fullName(m), r.speler)).join('')}${r.speler && !ps.some((m) => keyOfMember(m) === r.speler) ? opt(r.speler, lidNaam(r.speler), r.speler) : ''}`);
  const linieSel = (r) => sel(r, 'linie', 'Linie', `${opt('', 'Linie ontbreekt', r.linie)}${Object.entries(LINIE_NAAM).map(([k, t]) => opt(k, t, r.linie)).join('')}`);
  const doelen = s.rows.filter((r) => r.soort === 'doelpunt');
  const nrVan = (r) => s.rows.filter((x) => x.soort === r.soort).indexOf(r) + 1;
  const rij = (r, odc) => {
    const mist = r.soort !== 'kaart' && !r.linie;
    const velden = odc ? spelerSel(r) + linieSel(r) : [sel(r, 'soort', 'Soort', Object.entries(SOORT_NAAM).map(([k, t]) => opt(k, t, r.soort)).join('')), spelerSel(r),
      r.soort === 'kaart' ? sel(r, 'kleur', 'Kaart', opt('geel', 'Geel', r.kleur) + opt('rood', 'Rood', r.kleur)) : linieSel(r),
      sel(r, 'helft', 'Helft', opt('', 'Onbekend', r.helft) + opt(1, '1e helft', r.helft) + opt(2, '2e helft', r.helft)),
      r.soort === 'assist' ? sel(r, 'doel', 'Bij doelpunt', `${opt('', 'Kies…', r.doel)}${doelen.map((d) => opt(d.rid, `Doelpunt ${nrVan(d)}${d.speler ? `: ${lidNaam(d.speler)}` : ''}`, r.doel)).join('')}${opt('gast', 'Doelpunt van een gastplek', r.doel)}`) : ''].join('');
    return `<div class="goal-row spel-row${mist ? ' mist' : ''}"><div class="between"><b>${SOORT_NAAM[r.soort]} ${nrVan(r)}</b>
        <span>${mist ? '<span class="mist-txt small">linie ontbreekt</span> ' : ''}${anders.has(r.rid) ? AANGEPAST : ''}
        ${odc ? '' : `<button type="button" class="btn ghost sm" data-action="spel-del" data-rid="${r.rid}" aria-label="Regel weghalen">${icon('x')}</button>`}</span></div>
      <div class="field-row">${velden}</div></div>`;
  };
  const odc = s.tab === 'odcorito', lijst = odc ? doelen : s.rows;
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head">${s.terug ? `<button type="button" class="btn ghost sm" data-action="spel-terug" aria-label="Terug naar de uitslag">${icon('back')}</button>` : ''}
      <div class="grow"><h2>Fantasy en ODCorito</h2><div class="muted small">${esc(w.odcThuis ? 'Thuis' : 'Uit')} tegen ${esc(tegenKort(w))} · ${esc(dShort(w.datum))}</div></div></div>
    <p class="small m0">${w.spel ? `${AANGEPAST} Handmatig aangepast${w.spel.door ? ` door ${esc(lidNaam(w.spel.door))}` : ''} op ${esc(fmtDate(w.spel.wanneer))}.${gelijk ? ' Gelijk aan de gewone registratie.' : ''}`
      : 'Gelijk aan de gewone registratie: afgeleid uit de uitslag en de definitieve opstelling. Er is niets apart opgeslagen.'}${s.dirty ? ' <b>Niet opgeslagen wijzigingen.</b>' : ''}</p>
    ${c.lu.team[w.id] ? '' : '<p class="notice small m0">Er is geen definitieve opstelling voor deze wedstrijd, dus de linies ontbreken. Vul ze hier in.</p>'}
    <div class="tabs" role="tablist" aria-label="Spel">${[['fantasy', 'Fantasy'], ['odcorito', 'ODCorito']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${s.tab === k}" data-action="spel-tab" data-tab="${k}">${t}</button>`).join('')}</div>
    <p class="muted small m0">${odc ? 'ODCorito kijkt per doelpunt naar de scorer en de linie in de wisselbeurt van dat doelpunt. Het is dezelfde lijst als bij Fantasy.'
      : 'Alles wat telt voor Fantasy. Pas hier aan als de wedstrijd anders liep dan de opstelling (gemiste wissel, eerder weg, blessure). Een regel zonder linie telt pas mee als de linie is ingevuld.'}</p>
    <form data-form="spel" novalidate>
      <div>${lijst.map((r) => rij(r, odc)).join('') || `<p class="muted small m0">${odc ? 'Geen doelpunten van spelers.' : 'Nog geen regels.'}</p>`}</div>
      ${odc ? '' : `<div class="zet">${Object.entries(SOORT_NAAM).map(([k, t]) => `<button type="button" class="btn ghost sm" data-action="spel-add" data-soort="${k}">${icon('plus')}${t}</button>`).join('')}</div>`}
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">Opslaan</button>
    </form>
    ${w.spel ? '<button class="btn ghost" data-action="spel-clear">Terug naar gewone registratie</button>' : ''}
    <button class="btn link" data-action="${s.terug ? 'spel-terug' : 'sheet-close'}">${s.terug ? 'Terug naar de uitslag' : 'Sluiten'}</button></div>`;
  sheet.scrollTop = top;
}
// Een veld in de lijst gewijzigd: de regel bijwerken en opnieuw tekenen.
function spelChange(el) {
  const s = state.spel, r = s.rows.find((x) => x.rid === Number(el.dataset.rid)), f = el.dataset.spel, v = el.value;
  if (!r) return;
  if (f === 'soort') {
    if (r.soort === 'doelpunt' && v !== 'doelpunt') for (const a of s.rows) if (a.doel === r.rid) a.doel = '';
    Object.assign(r, { soort: v, doel: '', kleur: v === 'kaart' ? 'geel' : null, linie: v === 'kaart' ? null : r.linie });
  } else if (f === 'helft') r.helft = v ? Number(v) : null;
  else if (f === 'doel') r.doel = v === '' || v === 'gast' ? v : Number(v);
  else r[f] = v || (f === 'speler' ? '' : null);
  s.dirty = true; renderSpel();
}
const SPEL_ACTIONS = {
  'spel-open': (el) => openSpelSheet(state.demo.wedstrijden.find((x) => x.id === el.dataset.id), el.closest('#sheet') ? [...sheet.childNodes] : null),
  'spel-tab': (el) => { state.spel.tab = el.dataset.tab; renderSpel(); },
  'spel-add': (el) => { const k = el.dataset.soort; state.spel.rows.push({ rid: ++spelRid, soort: k, speler: '', linie: null, helft: null, doel: '', kleur: k === 'kaart' ? 'geel' : null }); state.spel.dirty = true; renderSpel(); sheet.scrollTop = sheet.scrollHeight; },
  'spel-del': (el) => { const s = state.spel, rid = Number(el.dataset.rid); s.rows = s.rows.filter((r) => r.rid !== rid); for (const a of s.rows) if (a.doel === rid) a.doel = ''; s.dirty = true; renderSpel(); },
  'spel-terug': () => { const s = state.spel; if (s.dirty && !confirm('Je wijzigingen voor Fantasy en ODCorito zijn niet opgeslagen. Toch terug?')) return; state.spel = null; sheet.replaceChildren(...s.terug); sheet.scrollTop = s.terugTop; },
  'spel-clear': async (el) => {
    if (!confirm('Terug naar de gewone registratie? De aangepaste lijst wordt verwijderd; daarna geldt weer wat uit de uitslag en de opstelling volgt.')) return;
    const id = state.spel.id;
    const ok = await busy(el, async () => { must(await sb.rpc('clear_spel_correctie', { p_wedstrijd: id })); return true; });
    if (!ok) return;
    spelKlaar(); await busy(null, refresh); toast('Terug naar de gewone registratie');
  },
};
// Klaar met de lijst: terug naar het uitslagformulier als je daarvandaan kwam (met wat daar nog niet was opgeslagen), anders sluiten.
function spelKlaar() {
  const s = state.spel;
  state.spel = null;
  if (s?.terug) { sheet.replaceChildren(...s.terug); sheet.scrollTop = s.terugTop; } else sheet.close();
}
Object.assign(ACTIONS, SPEL_ACTIONS, {
  'odc-clear': async (el) => {
    if (!confirm('Je voorspelling voor deze wedstrijd verwijderen?')) return;
    const ok = await busy(el, async () => { must(await sb.rpc('clear_odc_voorspelling', { p_wedstrijd: el.dataset.id })); return true; });
    if (ok) { await busy(null, refresh); toast('Voorspelling verwijderd'); }
  },
});
// ODCorito: voorspelling opslaan; dezelfde regels als de database (die beslist, ook over de deadline).
async function saveOdc(form) {
  const f = new FormData(form), n = (k) => (f.get(k) === '' ? NaN : Number(f.get(k)));
  const [voor, tegen, rv, rt] = ['voor', 'tegen', 'rust_voor', 'rust_tegen'].map(n);
  const ok30 = (x) => Number.isInteger(x) && x >= 0 && x <= 30;
  if (!ok30(voor) || !ok30(tegen)) return formError(form, 'Vul een geldige einduitslag in.');
  if (!ok30(rv) || !ok30(rt)) return formError(form, 'Vul een geldige ruststand in.');
  if (rv > voor || rt > tegen) return formError(form, 'De ruststand kan niet hoger zijn dan de einduitslag.');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => {
    must(await sb.rpc('set_odc_voorspelling', { p_wedstrijd: form.dataset.id, p_voor: voor, p_tegen: tegen, p_rust_voor: rv, p_rust_tegen: rt })); return true;
  });
  if (ok) { await busy(null, refresh); toast('Voorspelling opgeslagen'); }
}
// ODCorito: drie topscorers voor de huidige seizoenshelft. Is de helft al begonnen, dan ligt de keuze na opslaan meteen vast.
async function saveOdcTop(form) {
  const top = new FormData(form).getAll('top');
  if (top.some((k) => !k) || new Set(top).size !== 3) return formError(form, 'Kies drie verschillende topscorers.');
  formError(form);
  if (form.dataset.begonnen && !confirm('Deze seizoenshelft is al begonnen: na opslaan liggen je topscorers meteen vast. Doorgaan?')) return;
  const ok = await busy(form.querySelector('[type=submit]'), async () => { must(await sb.rpc('set_odc_topscorers', { p_top: top.map(idOfKey) })); return true; });
  if (ok) { await busy(null, refresh); toast('Topscorers opgeslagen'); }
}
async function saveSpel(form) {
  const s = state.spel, rows = s.rows;
  if (rows.length > 60) return formError(form, 'Hoogstens 60 regels.');
  if (rows.some((r) => !r.speler)) return formError(form, 'Kies bij elke regel een speler.');
  if (rows.some((r) => r.soort !== 'kaart' && !r.linie)) return formError(form, 'Vul bij elk doelpunt en elke assist de linie in (rood: linie ontbreekt).');
  if (rows.some((r) => r.soort === 'assist' && !r.doel)) return formError(form, 'Kies bij elke assist bij welk doelpunt hij hoort.');
  if (rows.some((r) => r.soort === 'assist' && rows.find((d) => d.rid === r.doel)?.speler === r.speler)) return formError(form, 'Scorer en assist kunnen niet dezelfde zijn.');
  const doelen = rows.filter((r) => r.soort === 'assist' && r.doel !== 'gast').map((r) => r.doel);
  if (new Set(doelen).size !== doelen.length) return formError(form, 'Een doelpunt heeft hoogstens één assist.');
  if (rows.some((r) => { const d = r.soort === 'assist' && rows.find((x) => x.rid === r.doel); return d && r.helft && d.helft && r.helft !== d.helft; })) return formError(form, 'Een assist valt in dezelfde helft als het doelpunt.');
  formError(form);
  const nr = new Map(rows.map((r, i) => [r.rid, i + 1]));
  const idVan = (k) => idOfKey(k) ?? state.members.find((m) => keyOfMember(m) === k)?.id ?? null;
  const p = rows.map((r) => ({ soort: r.soort, speler: idVan(r.speler), linie: r.soort === 'kaart' ? null : r.linie, helft: r.helft,
    doel_nr: r.soort === 'assist' && r.doel !== 'gast' ? nr.get(r.doel) : null, kleur: r.soort === 'kaart' ? r.kleur : null }));
  const ok = await busy(form.querySelector('[type=submit]'), async () => { must(await sb.rpc('set_spel_correctie', { p_wedstrijd: s.id, p_acties: p })); return true; });
  if (!ok) return;
  spelKlaar(); await busy(null, refresh); toast('Fantasy en ODCorito opgeslagen');
}

// Tikken: eerst een plek of speler kiezen, dan de tweede; slepen doet hetzelfde in één beweging.
function luMove(luKey, van, naar) {
  const per = luPer(ctx()), d = structuredClone(lineupDraft(ctx(), luKey));
  d[per] = moveInLineup(periodAt(d, per), van, naar);
  state.luDraft[luKey] = d; state.luSel = null; render();
}
const pickOf = (el) => (el.dataset.slot ? { slot: el.dataset.slot } : el.dataset.key ? { key: el.dataset.key } : { bench: true });
function luPick(el) {
  const luKey = el.closest('[data-lu]').dataset.lu, t = pickOf(el), s = state.luSel;
  if (!s || s.lu !== luKey) { state.luSel = t.bench ? null : { ...t, lu: luKey }; return render(); }
  if ((t.slot && t.slot === s.slot) || (t.key && t.key === s.key)) { state.luSel = null; return render(); }
  if (s.key && !t.slot) { state.luSel = t.key ? { ...t, lu: luKey } : null; return render(); } // bank → bank: andere keuze
  if (s.slot && t.key) return luMove(luKey, t, { slot: s.slot });
  return luMove(luKey, s.slot ? { slot: s.slot } : { key: s.key }, t);
}
let drag = null, skipClick = false;
function onPointerDown(e) {
  const el = e.target.closest('[data-lu] [data-pick]');
  if (!el || e.button > 0 || (!el.dataset.key && !(el.dataset.slot && el.querySelector('.pl-av')))) return;
  drag = { el, x: e.clientX, y: e.clientY, ghost: null, id: e.pointerId };
}
function onPointerMove(e) {
  if (!drag || e.pointerId !== drag.id) return;
  if (!drag.ghost) {
    if (Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 8) return;
    drag.ghost = drag.el.querySelector('.avatar').cloneNode(true);
    drag.ghost.classList.add('drag-ghost'); document.body.append(drag.ghost);
    drag.el.classList.add('dragging');
  }
  drag.ghost.style.transform = `translate(${e.clientX - 20}px, ${e.clientY - 20}px)`;
  drag.y = e.clientY; if (!drag.raf) drag.raf = requestAnimationFrame(autoScroll);
}
// Slepen in de bovenste of onderste 20% van het scherm schuift de pagina mee (anders zijn bv. de spitsen onbereikbaar vanaf de bank).
function autoScroll() {
  if (!drag?.ghost) return;
  const box = drag.el.closest('#sheet') ?? document.scrollingElement, h = innerHeight, zone = h * 0.2;
  const diep = drag.y < zone ? (drag.y - zone) / zone : drag.y > h - zone ? (drag.y - (h - zone)) / zone : 0;
  if (diep) box.scrollTop += Math.max(-1, Math.min(1, diep)) * 14;
  drag.raf = requestAnimationFrame(autoScroll);
}
function onPointerUp(e) {
  if (!drag || e.pointerId !== drag.id) return;
  const d = drag; drag = null; cancelAnimationFrame(d.raf);
  if (!d.ghost) return;
  d.ghost.remove(); d.el.classList.remove('dragging'); skipClick = true; setTimeout(() => { skipClick = false; }, 0);
  const target = document.elementFromPoint(e.clientX, e.clientY)?.closest('[data-lu] [data-pick]');
  const luKey = d.el.closest('[data-lu]')?.dataset.lu;
  if (!target || !luKey || target.closest('[data-lu]').dataset.lu !== luKey || target === d.el) return;
  luMove(luKey, pickOf(d.el), pickOf(target));
}
function onPointerCancel() { cancelAnimationFrame(drag?.raf); if (drag?.ghost) { drag.ghost.remove(); drag.el.classList.remove('dragging'); } drag = null; }

// Opgeslagen aanwezigheid bij de wedstrijden en activiteiten.
const findActivity = (id) => [...state.demo.wedstrijden, ...state.demo.activiteiten].find((x) => x.id === id);
function applyAttendance(rows) {
  const name = new Map(state.members.map((m) => [m.id, m.username]));
  for (const r of rows) {
    const a = findActivity(r.activiteit_id), key = name.get(r.member_id);
    if (a && key) a.reacties[key] = r.status;
  }
}

// meteen tonen (het vak verschijnt zacht), terugdraaien als opslaan mislukt.
async function saveHome(home, slot, msg) {
  const before = state.home;
  state.home = home; render();
  FX.appear(document.querySelectorAll('.portal > .w')[slot]);
  const ok = await busy(null, async () => { must(await sb.rpc('set_my_home', { p_home: home })); return true; });
  if (ok) return toast(msg);
  state.home = before; render();
}

// keuzelijst van een homevak. Eén popover in de bovenste laag, buiten #app, zodat een render hem niet weggooit;
// tik ernaast, Esc of scrollen sluit hem. Pijltjestoetsen lopen door de opties.
let wpop, fineArm;
function openWidgetPicker(btn) {
  if (!wpop) {
    wpop = document.createElement('div');
    wpop.className = 'wpop'; wpop.id = 'wpop'; wpop.popover = 'auto'; wpop.setAttribute('role', 'listbox');
    document.body.append(wpop);
    wpop.addEventListener('toggle', (e) => {
      if (e.newState !== 'closed') return;
      wpop.closedAt = Date.now(); wpop.trigger?.setAttribute('aria-expanded', 'false');
      if (wpop.contains(document.activeElement) || document.activeElement === document.body) wpop.trigger?.isConnected && wpop.trigger.focus({ preventScroll: true });
    });
    wpop.addEventListener('keydown', (e) => {
      const o = [...wpop.querySelectorAll('.wpop-o')], i = o.indexOf(document.activeElement);
      const to = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: o.length - 1 }[e.key];
      if (to === undefined) return;
      e.preventDefault(); o[(to + o.length) % o.length].focus();
    });
    addEventListener('scroll', () => wpop.matches(':popover-open') && wpop.hidePopover(), { passive: true });
    addEventListener('resize', () => wpop.matches(':popover-open') && wpop.hidePopover());
  }
  // Tik op hetzelfde pijltje terwijl hij open was: het tikken ernaast sloot hem al, niet opnieuw openen
  if (wpop.trigger === btn && Date.now() - (wpop.closedAt ?? 0) < 400) return;
  if (wpop.matches(':popover-open')) wpop.hidePopover();
  wpop.innerHTML = widgetChoices(ctx(), Number(btn.dataset.slot));
  wpop.trigger = btn; btn.setAttribute('aria-expanded', 'true');
  wpop.showPopover();
  // Plaats: onder het pijltje, of erboven als daar meer ruimte is; uitgelijnd met de kant van het vak
  const w = btn.closest('.w').getBoundingClientRect(), b = btn.getBoundingClientRect(), gap = 6, edge = 12;
  const below = innerHeight - b.bottom - gap - edge, above = b.top - gap - (document.querySelector('.top')?.getBoundingClientRect().bottom ?? 0);
  const down = below >= 320 || below >= above;
  const width = Math.min(300, innerWidth - 2 * edge);
  const left = Math.max(edge, Math.min(w.left + w.width / 2 < innerWidth / 2 ? w.left : w.right - width, innerWidth - edge - width));
  Object.assign(wpop.style, { left: `${left}px`, width: `${width}px`, maxHeight: `${Math.max(200, down ? below : above)}px`,
    top: down ? `${b.bottom + gap}px` : 'auto', bottom: down ? 'auto' : `${innerHeight - b.top + gap}px`,
    transformOrigin: `${b.left + b.width / 2 - left}px ${down ? 'top' : 'bottom'}` });
  const sel = wpop.querySelector('[aria-selected="true"]');
  if (sel) wpop.scrollTop = sel.offsetTop - (wpop.clientHeight - sel.offsetHeight) / 2; // gekozen optie in het midden, zonder de pagina te verschuiven
  sel?.focus({ preventScroll: true });
  FX.grow(wpop, down);
}

// Gelezen meldingen per account in de database (alleen de id's). Meteen bijwerken op het scherm, opslaan op de achtergrond.
function markRead(ids) {
  const nieuw = [...new Set(ids)].filter((id) => !state.read.has(id));
  if (!nieuw.length) return;
  nieuw.forEach((id) => state.read.add(id));
  sb.rpc('mark_notes_read', { p_ids: nieuw.slice(0, 200) }).then(must).catch((e) => { console.error(e); toast(errText(e), true); });
}
// Eenmalig: wat vroeger alleen op dit apparaat stond (localStorage) naar het account overzetten.
async function moveOldReads() {
  const key = `odc-gelezen-${state.me.id}`;
  let old = [];
  try { old = JSON.parse(localStorage.getItem(key) ?? '[]'); } catch { /* kapot: negeren */ }
  if (!Array.isArray(old) || !old.length) return;
  const ids = old.filter((id) => typeof id === 'string' && /^[A-Za-z0-9:_-]{1,80}$/.test(id) && !state.read.has(id)).slice(0, 200);
  const { error } = ids.length ? await sb.rpc('mark_notes_read', { p_ids: ids }) : { error: null };
  if (error) return console.warn(error);
  try { localStorage.removeItem(key); } catch { /* privémodus */ }
  if (ids.length) { ids.forEach((id) => state.read.add(id)); render(); }
}

// ───────── Don Carlo ─────────
// Het voorstel opent het gewone formulier, ingevuld; de coach controleert en slaat zelf op.
function openDcSheet(plan) {
  if (plan.kind === 'boete') openFineSheet(plan.speler ?? '', plan.boete);
  else if (plan.kind === 'uitslag_overig') openLeagueSheet(plan.league, plan.pre);
  else if (plan.kind === 'wedstrijd_verplaatsen') openMatchSheet(plan.w, plan.pre);
  else if (plan.kind === 'uitslag_odc') openResultSheet(plan.w, plan.pre);
  else if (plan.kind === 'wedstrijd_afgelasten') {
    const w = plan.w;
    sheet.innerHTML = `<div class="sheet-body">
      <div class="sheet-head"><div class="grow"><h2>Wedstrijd afgelasten</h2><div class="muted small">${esc(w.thuis)} – ${esc(w.uit)} · ${esc(dShort(w.datum))}</div></div></div>
      ${w.afgelast ? '<p class="small">Deze wedstrijd is al afgelast.</p>' : `<button class="btn primary" data-action="dc-afgelasten" data-id="${esc(w.id)}">Afgelasten</button>`}
      <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
    if (!sheet.open) sheet.showModal();
  }
  sheet.querySelector('.sheet-head .grow')?.insertAdjacentHTML('beforeend', `<div class="dc-note">${icon('mic')}<div>
    <b>Don Carlo: ${esc(plan.samenvatting)}</b>${plan.notes.map((n) => `<p class="small m0">${esc(n)}</p>`).join('')}
    <p class="small m0 muted">Controleer en sla op; zonder jouw OK gebeurt er niets.</p></div></div>`);
  const form = sheet.querySelector('form');
  if (form) form.dataset.dc = plan.kind;
}
// Na het opslaan: logboekregel "via Don Carlo" en ongedaan maken klaarzetten.
async function dcDone(actie, samenvatting, undo) {
  const { error } = await sb.rpc('don_carlo_log', { p_actie: actie, p_zin: state.dc.tekst });
  if (error) console.warn(error);
  Object.assign(state.dc, { tekst: '', plan: null, melding: null, done: { samenvatting, undo } });
}
// Inspreken met de spraakherkenning van de browser (Nederlands); anders de microfoon op het toetsenbord.
let dcRec = null;
const SpeechRec = () => window.SpeechRecognition || window.webkitSpeechRecognition;
const micLabel = (on) => `${icon('mic')}${on ? 'Stop' : 'Inspreken'}`;
function dcMicStop() { try { dcRec?.stop(); } catch { /* al gestopt */ } }
function dcMic(btn) {
  if (dcRec) return dcMicStop();
  const SR = SpeechRec();
  if (!SR) return toast('Inspreken lukt niet in deze browser; gebruik de microfoon op je toetsenbord.', true);
  const rec = new SR(), start = state.dc.tekst.trim() ? `${state.dc.tekst.trim()} ` : '';
  rec.lang = 'nl-NL'; rec.interimResults = true;
  rec.onresult = (e) => {
    state.dc.tekst = (start + [...e.results].map((r) => r[0].transcript).join('')).slice(0, 300);
    const box = document.querySelector('[data-input="dc"]');
    if (box) box.value = state.dc.tekst;
  };
  rec.onerror = (e) => { if (e.error === 'not-allowed' || e.error === 'service-not-allowed') toast('Geen toegang tot de microfoon. Gebruik de microfoon op je toetsenbord.', true); };
  rec.onend = () => { dcRec = null; const b = document.querySelector('[data-action="dc-mic"]'); if (b) b.innerHTML = micLabel(false); };
  dcRec = rec; btn.innerHTML = micLabel(true);
  try { rec.start(); } catch { dcRec = null; btn.innerHTML = micLabel(false); toast('Inspreken lukt nu niet; gebruik de microfoon op je toetsenbord.', true); }
}
function viewDonCarlo(c) {
  const d = state.dc;
  const vraag = c.canEdit ? `<div class="card dc-ask">
      <label>Wat moet Don Carlo doen?<textarea data-input="dc" maxlength="300" rows="3" placeholder="Zeg of typ één opdracht">${esc(d.tekst)}</textarea></label>
      <div class="btn-row start"><button class="btn primary" data-action="dc-ask">Vraag Don Carlo</button>
        ${SpeechRec() ? `<button class="btn ghost" data-action="dc-mic">${micLabel(!!dcRec)}</button>` : ''}</div>
      ${SpeechRec() ? '' : '<p class="muted small m0">Inspreken: gebruik de microfoon op je toetsenbord.</p>'}
    </div>
    ${d.melding ? `<div class="card"><b>Don Carlo begreep het niet helemaal</b><p class="small m0">${esc(d.melding)}</p></div>` : ''}
    ${d.done ? `<div class="card between"><span class="small"><b>Gedaan via Don Carlo</b><br>${esc(d.done.samenvatting)}</span>
      <button class="btn ghost sm" data-action="dc-undo">${icon('undo')}Ongedaan maken</button></div>` : ''}`
    : `<div class="card dc-intro" data-tilt><img src="icons/doncarlo.png" alt="" width="72" height="72"><p class="m0">Don Carlo helpt de coach: hij zet een gesproken of getypte zin om in een ingevuld formulier. Alleen spelercoaches, coaches en trainers kunnen hem iets laten doen.</p></div>`;
  const li = (items) => `<ul class="dc-list">${items.map((t) => `<li>${t}</li>`).join('')}</ul>`;
  return `${pageHead('Don Carlo', 'Vraag aan', '#/')}
    ${vraag}
    <div class="card dc-info">
      <h2 class="list-title">Wat kan Don Carlo?</h2>
      ${li(['Een <b>boete</b> uitdelen aan een speler, uit de boetelijst.', 'De <b>uitslag van ODC</b> invullen, met doelpunten, assists en kaarten.',
        'Een <b>overige uitslag</b> in de competitie invullen; de stand rekent zichzelf door.', 'Een wedstrijd van ODC <b>verplaatsen</b> (datum, tijd of locatie) of <b>afgelasten</b>.'])}
      <details><summary class="list-title">Limieten</summary>${li(['Alleen <b>spelercoaches, coaches en trainers</b> kunnen Don Carlo iets laten doen.', '<b>Eén opdracht</b> per keer, hoogstens <b>300 tekens</b>.',
        'Hoogstens <b>40 vragen per 24 uur</b> per persoon.', 'Hij <b>slaat niets op</b> zonder jouw OK: hij vult het formulier in, jij controleert en drukt op Opslaan.',
        'Twijfelt hij over een naam of boete, dan kies je zelf. Alles kun je achteraf gewoon met de knoppen wijzigen.', 'Vragen beantwoorden (zoals "wie is topscorer?") kan hij nog niet.'])}</details>
      <details><summary class="list-title">Privacy</summary><p class="small m0">Je zin gaat naar Google Gemini (of als reserve naar Groq) om te begrijpen wat je bedoelt; bij de gratis versie mag Google die zin gebruiken om te verbeteren. Er gaat geen spelerslijst mee. Inspreken in Chrome gaat via de spraakdienst van Google. In het logboek staat "via Don Carlo".</p></details>
    </div>`;
}

async function callFunction(name, body) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/${name}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY, Authorization: `Bearer ${data.session?.access_token ?? ''}` },
    body: JSON.stringify(body),
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(out.error ?? 'Er ging iets mis');
  return out;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Gekopieerd'); }
  catch { toast('Kopiëren lukt niet; selecteer de tekst zelf', true); }
}

function onClick(e) {
  const pick = e.target.closest('[data-lu] [data-pick]');
  if (pick && !e.target.closest('[data-action]')) { if (!skipClick) luPick(pick); return; }
  const el = e.target.closest('[data-action]');
  if (!el || !ACTIONS[el.dataset.action]) return;
  e.preventDefault();
  ACTIONS[el.dataset.action](el, e);
}

// controleren als je klaar bent met typen (niet tijdens typen)
const FIELD_CHECK = {
  username: (v) => (USERNAME.test(v.trim().toLowerCase()) ? '' : 'Gebruik 3 tot 20 tekens: kleine letters, cijfers, punt, - of _.'),
  password: (v) => (v.length >= MIN_PASSWORD ? '' : `Minimaal ${MIN_PASSWORD} tekens.`),
  password2: (v, f) => (v === f.password.value ? '' : 'De wachtwoorden zijn niet gelijk.'),
};
function fieldError(el, msg) {
  const label = el.closest('label'); if (!label) return;
  let m = label.querySelector('.field-err');
  if (!msg) { m?.remove(); el.classList.remove('invalid'); el.removeAttribute('aria-invalid'); return; }
  if (!m) { m = document.createElement('small'); m.className = 'field-err'; m.setAttribute('role', 'alert'); label.append(m); }
  const was = el.classList.contains('invalid');
  m.textContent = msg; el.classList.add('invalid'); el.setAttribute('aria-invalid', 'true');
  if (!was) FX.shake(el);
}
function onBlur(e) {
  const el = e.target, kind = el.form?.dataset.form;
  if (kind !== 'signup' && kind !== 'force-password') return;
  const chk = FIELD_CHECK[el.name];
  if (chk && el.value && (el.name !== 'username' || kind === 'signup')) fieldError(el, chk(el.value, el.form));
}
// Kantine in het plusmenu klapt een tweede rij uit (krat-spin, toepen, darts); dicht = alles dicht.
const setFab = (fab, open, sub = false) => {
  fab.classList.toggle('open', open);
  fab.classList.toggle('sub', open && sub);
  fab.querySelector('.fab-main').setAttribute('aria-expanded', String(open));
  fab.querySelector('[data-action="fab-kantine"]').setAttribute('aria-expanded', String(open && sub));
  fab.querySelectorAll('.fab-i').forEach((b) => { b.tabIndex = open && (sub || !b.classList.contains('fab-s')) ? 0 : -1; });
};
const closeFab = () => { const f = document.querySelector('[data-fab].open'); if (f) setFab(f, false); };

function onInput(e) {
  const el = e.target;
  if (el.classList.contains('invalid')) fieldError(el, ''); // foutmelding weg zodra je weer typt
  if (el.dataset.input === 'dc') { state.dc.tekst = el.value; return; }
  if (el.form?.dataset.form === 'result' && (el.name === 'voor_h' || el.name === 'tegen_h')) {
    // doelpuntregels van die helft volgen de eigen score; wat al was ingevuld blijft staan
    if (el.name === 'voor_h') {
      const p = el.closest('.helft'), box = p.querySelector('[data-goals]');
      box.innerHTML = goalRows(ctx(), state.demo.wedstrijden.find((x) => x.id === el.form.dataset.id), Number(p.dataset.h), Number(el.value) || 0, readGoals(box));
    }
    eindstand(el.form);
    return;
  }
  if (el.dataset.input === 'admin-search') {
    state.adminQuery = el.value;
    // alleen de lijst opnieuw tekenen, zodat het zoekveld de focus houdt
    const fresh = document.createElement('div'); fresh.innerHTML = viewAdminMembers();
    document.querySelector('[data-member-list]')?.replaceWith(fresh.querySelector('[data-member-list]'));
  }
  const form = el.form;
  if (form?.dataset.form === 'profile') {
    const f = new FormData(form);
    form.querySelector('[data-preview]').textContent = fullName({
      first_name: String(f.get('first_name')).trim(), infix: f.get('infix'), last_name: f.get('last_name'), nickname: f.get('nickname'),
    });
  }
}

async function onChange(e) {
  const el = e.target;
  if (el.dataset.spel && state.spel) return spelChange(el);
  if (el.form?.dataset.form === 'odc-top' && el.name === 'top') {
    // ODCorito: een topscorer maar één keer kiezen
    const sel = [...el.form.querySelectorAll('select[name="top"]')];
    for (const x of sel) for (const o of x.options) o.disabled = !!o.value && o.value !== x.value && sel.some((y) => y !== x && y.value === o.value);
    return;
  }
  if (el.form?.dataset.form === 'result' && (el.name === 'door' || el.name === 'assist') && el.closest('[data-goal]')) {
    // andere scorer of aangever: de wisselbeurtkeuze van die rij opnieuw bepalen; daarna eventueel door naar de 2e helft
    const row = el.closest('[data-goal]'), h = Number(el.closest('.helft').dataset.h), g = readGoal(row);
    row.querySelector('[data-keuze]').innerHTML = keuzeVelden(ctx(), state.demo.wedstrijden.find((x) => x.id === el.form.dataset.id), h, { ...g, periode: g.periode === '' ? null : g.periode, assistPeriode: g.assistPeriode === '' ? null : g.assistPeriode });
    if (h === 1 && el.name === 'door') armSprong(el.form);
    return;
  }
  if (el.dataset.change === 'lu-gast') {
    const key = el.closest('[data-lu]').dataset.lu, gn = { ...lineupGasten(ctx(), key) }, v = el.value.trim();
    if (v) gn[el.dataset.key] = v; else delete gn[el.dataset.key];
    state.luGast[key] = gn;
    // na het wisselen van veld tekenen, en de focus houden op het volgende naamveld (tab)
    return setTimeout(() => {
      const f = document.activeElement?.dataset.change === 'lu-gast' ? document.activeElement.dataset.key : null;
      render();
      if (f) document.querySelector(`[data-change="lu-gast"][data-key="${CSS.escape(f)}"]`)?.focus();
    });
  }
  if (el.dataset.change === 'repeat') { sheet.querySelector('[data-repeat]').hidden = !el.checked; return; }
  if (el.dataset.change === 'darts-speler') { state.darts.setup.spelers[Number(el.dataset.i)] = el.value; return dartsCommit(); }
  if (el.dataset.change === 'darts-gast' || el.dataset.change === 'darts-opt') {
    // Geen render: een tik op Start direct na het typen mag niet verloren gaan.
    const s = state.darts.setup;
    if (el.dataset.change === 'darts-gast') s.gasten[Number(el.dataset.i)] = el.value.trim().slice(0, 20); else s[el.name] = el.checked;
    DT.save(localStorage, { setup: s, potje: state.darts.potje });
    if (el.dataset.change === 'darts-gast') document.querySelectorAll('[data-action="darts-set"][data-k="begint"]').forEach((b, i) => { b.textContent = dartsNamen(ctx(), s)[i] || `Speler ${i + 1}`; });
    return;
  }
  if (el.dataset.change === 'toep-opt') {
    const t = state.toep; t.setup[el.name] = el.checked;
    if (el.name === 'armoede' && t.potje) T.setRules(t.potje, t.potje.limiet, el.checked);
    return toepCommit();
  }
  if (el.dataset.change !== 'photo' || !el.files?.[0]) return;
  const ok = await busy(null, async () => { await uploadMyPhoto(el.files[0]); return true; });
  el.value = '';
  if (ok) { await busy(null, refresh); toast('Foto opgeslagen'); }
}

async function onSubmit(e) {
  const form = e.target;
  const kind = form.dataset.form;
  if (!kind) return;
  e.preventDefault();
  if (kind === 'login') return login(form);
  if (kind === 'signup') return signup(form);
  if (kind === 'force-password' || kind === 'password') return changePassword(form);
  if (kind === 'profile') return saveProfile(form);
  if (kind === 'activity') return saveActivity(form);
  if (kind === 'match') return saveMatch(form);
  if (kind === 'league') return saveLeague(form);
  if (kind === 'positions') return savePositions(form);
  if (kind === 'result') return saveResult(form);
  if (kind === 'spel') return saveSpel(form);
  if (kind === 'odc') return saveOdc(form);
  if (kind === 'odc-top') return saveOdcTop(form);
  if (kind === 'fine') return saveFine(form);
  if (kind === 'finetype') return saveFineType(form);
  if (kind === 'toep-join') return toepJoin(form.naam.value);
  if (kind === 'toep-add') { if (toepAddName(form.naam.value)) document.getElementById('toep-naam')?.focus(); return; }
  if (kind === 'poll') return savePoll(form);
  if (kind === 'drivers') return saveDrivers(form);
  if (kind === 'season') return saveSeason(form);
}

async function login(form) {
  const f = new FormData(form);
  const username = String(f.get('username') ?? '').trim().toLowerCase();
  const password = String(f.get('password') ?? '');
  if (!username || !password) return formError(form, 'Vul je gebruikersnaam en wachtwoord in.');
  formError(form);
  const btn = form.querySelector('[type=submit]'); btn.disabled = true;
  const { error } = await sb.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password });
  btn.disabled = false;
  if (error) formError(form, /invalid/i.test(error.message) ? 'Gebruikersnaam of wachtwoord klopt niet.' : errText(error));
  // gelukt: onAuthStateChange start de app
}

// aanmelden in twee stappen (account, daarna profiel); Enter in stap 1 gaat naar stap 2
const signupStep = (form, n) => {
  form.dataset.step = String(n);
  form.querySelector('.step1').inert = n !== 1; form.querySelector('.step2').inert = n !== 2;
  form.querySelector('[data-stephint]').textContent = `Stap ${n} van 2`;
  formError(form);
  form.querySelector(n === 1 ? '[name=username]' : '[name=first_name]')?.focus({ preventScroll: true });
};
function signupNext(form) {
  const f = new FormData(form), username = String(f.get('username') ?? '').trim().toLowerCase(), password = String(f.get('password') ?? '');
  if (!USERNAME.test(username)) return formError(form, 'Gebruikersnaam: 3 tot 20 tekens, alleen kleine letters, cijfers, punt, - of _.');
  if (password.length < MIN_PASSWORD) return formError(form, `Het wachtwoord moet minimaal ${MIN_PASSWORD} tekens hebben.`);
  if (password !== f.get('password2')) return formError(form, 'De wachtwoorden zijn niet gelijk.');
  if (!String(f.get('code') ?? '').trim()) return formError(form, 'Vul de teamcode in.');
  signupStep(form, 2);
}

async function signup(form) {
  if (form.dataset.step === '1') return signupNext(form);
  const f = new FormData(form);
  const v = (k) => String(f.get(k) ?? '').trim();
  const username = v('username').toLowerCase();
  const password = String(f.get('password') ?? '');
  const photo = f.get('photo');
  if (!USERNAME.test(username)) return formError(form, 'Gebruikersnaam: 3 tot 20 tekens, alleen kleine letters, cijfers, punt, - of _.');
  if (password.length < MIN_PASSWORD) return formError(form, `Het wachtwoord moet minimaal ${MIN_PASSWORD} tekens hebben.`);
  if (password !== f.get('password2')) return formError(form, 'De wachtwoorden zijn niet gelijk.');
  if (!v('code')) return formError(form, 'Vul de teamcode in.');
  if (!v('first_name') || !v('last_name')) return formError(form, 'Vul je voornaam en achternaam in.');
  formError(form);
  const btn = form.querySelector('[type=submit]');
  const ok = await busy(btn, async () => {
    const res = await fetch(`${SUPABASE_URL}/functions/v1/signup`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: SUPABASE_KEY },
      body: JSON.stringify({ username, password, code: v('code'), first_name: v('first_name'), infix: v('infix'), last_name: v('last_name'), nickname: v('nickname') }),
    });
    const out = await res.json().catch(() => ({}));
    if (!res.ok) { formError(form, out.error ?? 'Account maken mislukt.'); return false; }
    return true;
  });
  if (!ok) return;
  if (photo instanceof File && photo.size) state.pendingPhoto = photo;
  const { error } = await sb.auth.signInWithPassword({ email: `${username}@${EMAIL_DOMAIN}`, password });
  if (error) { state.authView = 'login'; renderAuth(); toast('Account gemaakt. Log nu in.'); }
}

// ── Agenda: formulier in het onderblad ──
function openActivitySheet(a) {
  const acts = state.demo.activiteiten;
  // Nieuw: neem de plek en tijd van de laatste training over (niets verzinnen: leeg als er nog geen is).
  const lastTr = acts.filter((x) => x.soort === 'training').at(-1);
  const v = a ?? { soort: 'training', titel: 'Training', datum: '', tijd: lastTr?.tijd ?? '', locatie: lastTr?.locatie ?? '' };
  const opt = (val, label) => `<option value="${val}"${v.soort === val ? ' selected' : ''}>${label}</option>`;
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>${a ? 'Activiteit wijzigen' : 'Activiteit toevoegen'}</h2>
      ${a?.reeks ? '<div class="muted small">Je wijzigt alleen deze ene, niet de hele reeks.</div>' : ''}</div></div>
    <form data-form="activity" novalidate${a ? ` data-id="${esc(a.id)}"` : ''}>
      <label>Soort <select name="soort">${opt('training', 'Training')}${opt('overig', 'Overig')}</select></label>
      <label>Titel <input type="text" name="titel" value="${esc(v.titel)}" required maxlength="60"></label>
      <div class="field-row">
        <label>Datum <input type="date" name="datum" value="${esc(v.datum)}" min="${localDate()}" required></label>
        <label>Tijd <span class="hint">Optioneel</span><input type="time" name="tijd" value="${esc(v.tijd ?? '')}"></label>
      </div>
      <label>Locatie <span class="hint">Optioneel</span><input type="text" name="locatie" value="${esc(v.locatie ?? '')}" maxlength="80"></label>
      ${a ? '' : `<label class="check"><input type="checkbox" name="herhalen" data-change="repeat">Elke week herhalen</label>
      <label data-repeat hidden>Tot en met <input type="date" name="tot" min="${localDate()}"></label>`}
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">${a ? 'Opslaan' : 'Toevoegen'}</button>
    </form>
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}

async function saveActivity(form) {
  const f = new FormData(form);
  const v = (k) => String(f.get(k) ?? '').trim();
  const id = form.dataset.id;
  const tot = f.get('herhalen') ? v('tot') : '';
  if (!v('titel')) return formError(form, 'Vul een titel in.');
  if (!v('datum')) return formError(form, 'Kies een datum.');
  if (f.get('herhalen') && !tot) return formError(form, 'Kies tot wanneer de activiteit elke week is.');
  if (tot && tot < v('datum')) return formError(form, 'De einddatum ligt voor de eerste datum.');
  formError(form);
  const args = { p_soort: v('soort'), p_titel: v('titel'), p_datum: v('datum'), p_tijd: v('tijd') || null, p_locatie: v('locatie') || null };
  const n = await busy(form.querySelector('[type=submit]'), async () => (id
    ? (must(await sb.rpc('activity_update', { p_id: id, ...args })), 1)
    : must(await sb.rpc('activity_add', { ...args, p_tot: tot || null }))));
  if (n === undefined) return;
  sheet.close();
  await busy(null, refresh);
  toast(id ? 'Opgeslagen' : n > 1 ? `${n} activiteiten toegevoegd` : 'Toegevoegd');
}

// ── Wedstrijd van ODC: toevoegen, wijzigen, verplaatsen ──
// Teamnamen om uit te kiezen: alle teams die al in de stand staan (zo blijft de spelling gelijk).
const teamOptions = (skip = []) => `<datalist id="teams">${standings(state.demo).map((t) => t.team).filter((n) => !skip.includes(n))
  .map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist>`;
// Eigen team: zelfde regel als is_eigen_team in de database (volledige naam of eerste woord, zonder leestekens)
const kaal = (n) => n.toLowerCase().replace(/[^a-z0-9]/g, '');
const eigenTeam = (n) => [kaal(state.demo.odc), kaal(state.demo.odc.trim().split(' ')[0])].includes(kaal(n));
function openMatchSheet(w, pre = null) {
  const v = { ...(w ?? { datum: '', tijd: '', tegenstander: '', odcThuis: true, locatie: { naam: '' } }), ...(pre && { datum: pre.datum, tijd: pre.tijd, locatie: { naam: pre.locatie } }) };
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>${w ? 'Wedstrijd wijzigen of verplaatsen' : 'Wedstrijd toevoegen'}</h2>
      <div class="muted small">${w ? `Verplaatsen: kies een andere datum of tijd.${w.status === 'gespeeld' ? '' : ' Bij een andere dag meldt iedereen zich opnieuw aan.'}` : 'Een al gespeelde wedstrijd kan ook; vul daarna de uitslag in op de wedstrijdkaart.'}</div></div></div>
    <form data-form="match" novalidate${w ? ` data-id="${esc(w.id)}"` : ''}>
      <label>Tegenstander <input type="text" name="tegenstander" value="${esc(v.tegenstander)}" required maxlength="60" list="teams" autocomplete="off"></label>
      ${teamOptions([state.demo.odc])}
      <label>Thuis of uit <select name="thuis"><option value="1"${v.odcThuis ? ' selected' : ''}>Thuis</option><option value="0"${v.odcThuis ? '' : ' selected'}>Uit</option></select></label>
      <div class="field-row">
        <label>Datum <input type="date" name="datum" value="${esc(v.datum)}" required></label>
        <label>Tijd <span class="hint">Optioneel</span><input type="time" name="tijd" value="${esc(v.tijd ?? '')}"></label>
      </div>
      <label>Locatie <span class="hint">Optioneel</span><input type="text" name="locatie" value="${esc(v.locatie.naam ?? '')}" maxlength="80" placeholder="Sportpark, plaats"></label>
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">${w ? 'Opslaan' : 'Toevoegen'}</button>
    </form>
    ${w && w.status !== 'gespeeld' ? `<button class="btn ghost" data-action="match-del" data-id="${esc(w.id)}">${icon('x')}Wedstrijd weghalen</button>` : ''}
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}
async function saveMatch(form) {
  const f = new FormData(form), v = (k) => String(f.get(k) ?? '').trim(), id = form.dataset.id;
  if (!v('tegenstander')) return formError(form, 'Vul de tegenstander in.');
  if (eigenTeam(v('tegenstander'))) return formError(form, 'ODC kan niet tegen zichzelf spelen.');
  if (!v('datum')) return formError(form, 'Kies een datum.');
  formError(form);
  const args = { p_datum: v('datum'), p_tijd: v('tijd') || null, p_tegenstander: v('tegenstander'), p_thuis: v('thuis') === '1', p_locatie: v('locatie') || null };
  const w = id && state.demo.wedstrijden.find((x) => x.id === id);
  const prev = w && { p_id: id, p_datum: w.datum, p_tijd: w.tijd, p_tegenstander: w.tegenstander, p_thuis: w.odcThuis, p_locatie: w.locatie.naam };
  const ok = await busy(form.querySelector('[type=submit]'), async () => {
    must(await sb.rpc(id ? 'match_update' : 'match_add', id ? { p_id: id, ...args } : args)); return true;
  });
  if (!ok) return;
  if (form.dataset.dc && prev) await dcDone('wedstrijd_verplaatsen', `Tegen ${args.p_tegenstander}: ${dShort(args.p_datum)}${args.p_tijd ? ` ${args.p_tijd}` : ''}${args.p_locatie ? `, ${args.p_locatie}` : ''}`,
    async () => must(await sb.rpc('match_update', prev)));
  sheet.close();
  await busy(null, refresh);
  toast(id ? 'Opgeslagen' : 'Wedstrijd toegevoegd');
}

// ── Overige wedstrijd in de competitie (zonder ODC): toevoegen, uitslag invullen, wijzigen, weghalen ──
function openLeagueSheet(l, pre = null) {
  const v = { ...(l ?? { datum: '', tijd: '', thuis: '', uit: '', voor: null, tegen: null }), ...pre };
  const num = (n, label, val) => `<label>${label} <input type="number" name="${n}" value="${val ?? ''}" min="0" max="30" inputmode="numeric"></label>`;
  sheet.innerHTML = `<div class="sheet-body">
    <div class="sheet-head"><div class="grow"><h2>${l ? 'Wedstrijd wijzigen' : 'Wedstrijd toevoegen'}</h2>
      <div class="muted small">Een wedstrijd tussen twee andere teams in de competitie. De uitslag telt mee in de stand.</div></div></div>
    <form data-form="league" novalidate${l ? ` data-id="${esc(l.id)}"` : ''}>
      ${teamOptions([state.demo.odc])}
      <label>Thuisploeg <input type="text" name="thuis" value="${esc(v.thuis)}" required maxlength="60" list="teams" autocomplete="off"></label>
      <label>Uitploeg <input type="text" name="uit" value="${esc(v.uit)}" required maxlength="60" list="teams" autocomplete="off"></label>
      <div class="field-row">
        <label>Datum <input type="date" name="datum" value="${esc(v.datum)}" required></label>
        <label>Tijd <span class="hint">Optioneel</span><input type="time" name="tijd" value="${esc(v.tijd ?? '')}"></label>
      </div>
      <div class="field-row">${num('voor', 'Goals thuis', v.voor)}${num('tegen', 'Goals uit', v.tegen)}</div>
      <p class="muted small m0">Nog niet gespeeld? Laat de goals leeg.</p>
      <p class="error" data-error hidden></p>
      <button class="btn primary" type="submit">${l ? 'Opslaan' : 'Toevoegen'}</button>
    </form>
    ${l ? `<button class="btn ghost" data-action="league-del" data-id="${esc(l.id)}">${icon('x')}Wedstrijd weghalen</button>` : ''}
    <button class="btn link" data-action="sheet-close">Annuleren</button></div>`;
  if (!sheet.open) sheet.showModal();
}
async function saveLeague(form) {
  const f = new FormData(form), v = (k) => String(f.get(k) ?? '').trim(), id = form.dataset.id;
  const score = (k) => (v(k) === '' ? null : Number(v(k)));
  const voor = score('voor'), tegen = score('tegen');
  if (!v('thuis') || !v('uit')) return formError(form, 'Vul beide teams in.');
  if (v('thuis').toLowerCase() === v('uit').toLowerCase()) return formError(form, 'Een team kan niet tegen zichzelf spelen.');
  if ([v('thuis'), v('uit')].some(eigenTeam)) return formError(form, 'Wedstrijden van ODC voeg je toe bij Programma.');
  if (!v('datum')) return formError(form, 'Kies een datum.');
  if ((voor === null) !== (tegen === null)) return formError(form, 'Vul beide scores in, of laat ze allebei leeg.');
  if ([voor, tegen].some((n) => n !== null && !(Number.isInteger(n) && n >= 0 && n <= 30))) return formError(form, 'Vul een geldige uitslag in (0 tot 30).');
  formError(form);
  const args = { p_datum: v('datum'), p_tijd: v('tijd') || null, p_thuis: v('thuis'), p_uit: v('uit'), p_voor: voor, p_tegen: tegen };
  const l = id && state.demo.overige.find((x) => x.id === id);
  const prev = l && { p_id: id, p_datum: l.datum, p_tijd: l.tijd, p_thuis: l.thuis, p_uit: l.uit, p_voor: l.voor, p_tegen: l.tegen };
  const nid = await busy(form.querySelector('[type=submit]'), async () => must(await sb.rpc(id ? 'league_match_update' : 'league_match_add', id ? { p_id: id, ...args } : args)) ?? true);
  if (!nid) return;
  if (form.dataset.dc) await dcDone('uitslag_overig', `${args.p_thuis} – ${args.p_uit}: ${voor ?? '?'}-${tegen ?? '?'}`,
    async () => must(await (prev ? sb.rpc('league_match_update', prev) : sb.rpc('league_match_delete', { p_id: nid }))));
  sheet.close();
  await busy(null, refresh);
  toast(id ? 'Opgeslagen' : 'Wedstrijd toegevoegd');
}

async function savePositions(form) {
  const f = new FormData(form), p1 = f.get('pos1'), p2 = f.get('pos2');
  if (!p1 || !p2) return formError(form, 'Kies een 1e en een 2e positie.');
  if (p1 === p2) return formError(form, 'Kies twee verschillende posities.');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => { must(await sb.rpc('set_my_positions', { p_pos1: p1, p_pos2: p2 })); return true; });
  if (ok) { await busy(null, refresh); toast('Posities opgeslagen'); }
}

async function saveProfile(form) {
  const f = new FormData(form);
  const v = (k) => String(f.get(k) ?? '').trim();
  if (!v('first_name') || !v('last_name')) return formError(form, 'Voornaam en achternaam zijn verplicht.');
  formError(form);
  const ok = await busy(form.querySelector('[type=submit]'), async () => {
    must(await sb.rpc('update_my_profile', { p_first_name: v('first_name'), p_infix: v('infix'), p_last_name: v('last_name'), p_nickname: v('nickname') }));
    return true;
  });
  if (ok) { await busy(null, refresh); toast('Profiel opgeslagen'); }
}

boot();
