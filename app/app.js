// ODC Team App — skelet: inloggen/aanmelden, navigatie, homepage-vakken, menu, lege detailpagina's,
// selectie en staf, profiel en beheer (rollen, admin, teamcode, archiveren, logboek).
// Alle rechten worden in de database afgedwongen; wat hier verborgen wordt is alleen presentatie.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.119.0/+esm';
import { SUPABASE_URL, SUPABASE_KEY, EMAIL_DOMAIN } from './config.js';
import { fullName, avatarLetters } from './names.js';

const sb = SUPABASE_URL && SUPABASE_KEY
  ? createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: true, autoRefreshToken: true, flowType: 'pkce' } })
  : null;
const app = document.getElementById('app');
const sheet = document.getElementById('sheet');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const USERNAME = /^[a-z0-9._-]{3,20}$/;
const MIN_PASSWORD = 8;
const ROLE_LABEL = { speler: 'Speler', spelercoach: 'Spelercoach', coach: 'Coach', gast: 'Gast' };
const MEMBER_COLS = 'id,user_id,username,role,is_admin,first_name,infix,last_name,nickname,photo_path,must_change_password,archived_at,created_at,is_hidden';

const state = {
  session: null, me: null, team: null, members: [],
  photoUrls: new Map(),     // photo_path → signed URL
  authView: 'login',        // login | signup
  pendingPhoto: null,       // foto gekozen bij aanmelden, upload na eerste login
  teamTab: 'selectie', adminFilter: 'alle', adminQuery: '',
  lastRoute: null,
  oauthError: null,         // foutmelding na terugkomst van Google
};

// ───────── Iconen (lijniconen, 24×24) ─────────
const ICONS = {
  home: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  ball: '<circle cx="12" cy="12" r="9"/><path d="M12 7.5l4 2.9-1.5 4.6h-5L8 10.4z"/>',
  people: '<circle cx="9" cy="7" r="4"/><path d="M2 21v-1a5 5 0 0 1 5-5h4a5 5 0 0 1 5 5v1M16 3.1a4 4 0 0 1 0 7.8M22 21v-1a5 5 0 0 0-3.5-4.8"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2"/><path d="M16 3v4M8 3v4M3 10h18"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  table: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 10h18M3 15h18M9 4v16"/>',
  field: '<rect x="2" y="5" width="20" height="14" rx="2"/><path d="M12 5v14"/><circle cx="12" cy="12" r="3"/>',
  goal: '<path d="M3 19V6h18v13"/><path d="M3 10h18M3 14h18M8 6v13M12 6v13M16 6v13"/>',
  assist: '<path d="M4 17c4 0 6-10 12-10M13 4l3 3-3 3"/><circle cx="19" cy="17" r="2"/>',
  star: '<path d="M12 3l2.8 5.7 6.2.9-4.5 4.4 1 6.2L12 17.3 6.5 20.2l1-6.2L3 9.6l6.2-.9z"/>',
  chart: '<path d="M4 20V10M10 20V4M16 20v-7M2 20h20"/>',
  swap: '<path d="M7 7h13l-3-3M17 17H4l3 3"/>',
  poll: '<path d="M4 20h16M7 16V9M12 16V5M17 16v-4"/>',
  euro: '<path d="M17 6.5A7 7 0 1 0 17 17.5M4 10h9M4 14h9"/>',
  crate: '<rect x="3" y="7" width="18" height="13" rx="1"/><path d="M3 12h18M8 7v13M16 7v13"/>',
  car: '<path d="M4 17h16v-5l-2.5-5h-11L4 12z"/><circle cx="7.5" cy="17.5" r="1.5"/><circle cx="16.5" cy="17.5" r="1.5"/>',
  cards: '<rect x="8" y="3" width="12" height="16" rx="2"/><path d="M5 6v13a2 2 0 0 0 2 2h9"/>',
  news: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 8h10M7 12h10M7 16h6"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21v-1a6 6 0 0 1 6-6h4a6 6 0 0 1 6 6v1"/>',
  bell: '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10 21h4"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9"/>',
  shield: '<path d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z"/>',
  key: '<circle cx="7.5" cy="15.5" r="4.5"/><path d="M10.7 12.3L21 2M17 6l3 3"/>',
  refresh: '<path d="M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5"/>',
  log: '<path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01"/>',
  back: '<path d="M15 18l-6-6 6-6"/>',
  chevron: '<path d="M9 18l6-6-6-6"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[n] ?? ''}</svg>`;

// ───────── Functies en menu (concept §7.3) ─────────
const FUNCS = {
  wedstrijden: { title: 'Wedstrijden', icon: 'ball' },
  competitie: { title: 'Competitie', icon: 'table' },
  opstelling: { title: 'Opstelling', icon: 'field' },
  doelpunten: { title: 'Doelpunten', icon: 'goal' },
  assists: { title: 'Assists', icon: 'assist' },
  motm: { title: 'Man of the Match', icon: 'star' },
  team: { title: 'Selectie en staf', icon: 'people' },
  seizoen: { title: 'Seizoensoverzicht', icon: 'chart' },
  transfers: { title: 'Transfers', icon: 'swap' },
  polls: { title: 'Polls', icon: 'poll' },
  agenda: { title: 'Agenda en aanwezigheid', icon: 'calendar' },
  boetepot: { title: 'Boetepot', icon: 'euro' },
  kratjes: { title: 'Kratjes', icon: 'crate' },
  rijschema: { title: 'Rijschema', icon: 'car' },
  toepen: { title: 'Toepen', icon: 'cards' },
  nieuws: { title: 'Nieuws', icon: 'news' },
};
const GROUPS = [
  ['Wedstrijden', ['wedstrijden', 'competitie', 'opstelling', 'doelpunten', 'assists', 'motm']],
  ['Team', ['team', 'seizoen', 'transfers', 'polls']],
  ['Organisatie', ['agenda', 'boetepot', 'kratjes', 'rijschema', 'toepen', 'nieuws']],
];
const NAV = [
  ['home', '#/', 'Home', 'home'],
  ['wedstrijden', '#/wedstrijden', 'Wedstrijden', 'ball'],
  ['team', '#/team', 'Team', 'people'],
  ['agenda', '#/agenda', 'Agenda', 'calendar'],
  ['meer', '#/meer', 'Meer', 'menu'],
];
// Homepage: vaste vakken met de standaardinhoud (concept §8.4). Inhoud kiezen volgt later.
const HOME = [
  { size: 'groot', title: 'Volgende wedstrijd', to: 'wedstrijden' },
  { size: 'hoog', title: 'Competitiestand', to: 'competitie' },
  { size: 'hoog', title: 'Topscorers', to: 'doelpunten', red: true },
  { size: 'klein', title: 'Volgende training', to: 'agenda' },
  { size: 'klein', title: 'Boetepot', to: 'boetepot', red: true },
  { size: 'klein', title: 'Kratjes', to: 'kratjes' },
  { size: 'klein', title: 'Man of the Match', to: 'motm', red: true },
];

// ───────── Hulpjes ─────────
let toastTimer;
function toast(msg, isError = false) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.className = isError ? 'error' : ''; t.hidden = false;
  clearTimeout(toastTimer); toastTimer = setTimeout(() => { t.hidden = true; }, isError ? 5000 : 2500);
}
// Databasefouten zijn al Nederlands (raise exception …); netwerkfouten vertalen we.
function errText(e) {
  const m = e?.message ?? String(e);
  if (/Failed to fetch|NetworkError|Load failed/i.test(m)) return 'Geen verbinding. Probeer het opnieuw.';
  if (/JWT|session/i.test(m)) return 'Je sessie is verlopen. Log opnieuw in.';
  return m.charAt(0).toUpperCase() + m.slice(1);
}
// Voer een actie uit met de knop uitgeschakeld en een nette foutmelding.
async function busy(btn, fn) {
  if (btn) btn.disabled = true;
  try { return await fn(); } catch (e) { console.error(e); toast(errText(e), true); return undefined; }
  finally { if (btn?.isConnected) btn.disabled = false; }
}
const must = ({ data, error }) => { if (error) throw error; return data; };
const fmtDate = (iso) => new Date(iso).toLocaleString('nl-NL', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
const byName = (a, b) => a.first_name.localeCompare(b.first_name, 'nl') || (a.last_name ?? '').localeCompare(b.last_name ?? '', 'nl');
const memberById = (id) => state.members.find((m) => m.id === id);

function avatar(m, cls = '') {
  const url = m?.photo_path && state.photoUrls.get(m.photo_path);
  return `<span class="avatar ${cls}">${url ? `<img src="${esc(url)}" alt="">` : esc(avatarLetters(m))}</span>`;
}
const roleBadge = (m) => `<span class="badge ${m.role === 'coach' ? 'red' : m.role === 'gast' ? 'grey' : 'blue'}">${ROLE_LABEL[m.role]}</span>`;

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
  if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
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
  document.addEventListener('input', onInput);
  await start();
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
  try { await loadCore(); } catch (e) {
    console.error(e);
    app.innerHTML = authFrame(`<p class="notice">${esc(errText(e))}</p><button class="btn primary block" data-action="retry">Opnieuw proberen</button>`);
    return;
  }
  if (!state.me) return renderNoMember();
  if (state.pendingPhoto) {
    const f = state.pendingPhoto; state.pendingPhoto = null;
    await busy(null, async () => { await uploadMyPhoto(f); await loadCore(); });
  }
  if (state.me.must_change_password) return renderForcePassword();
  render();
  if (state.oauthError) { toast(state.oauthError, true); state.oauthError = null; }
}

async function loadCore() {
  const [team, members] = await Promise.all([
    sb.from('team').select('name').maybeSingle().then(must),
    sb.from('members').select(MEMBER_COLS).then(must),
  ]);
  state.team = team;
  state.members = members.sort(byName);
  state.me = members.find((m) => m.user_id === state.session.user.id && !m.archived_at) ?? null;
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
      <form data-form="signup" novalidate>
        <h2 class="form-title">Account maken</h2>
        <label>Gebruikersnaam <span class="hint">3 tot 20 tekens: kleine letters, cijfers, punt, - of _</span>
          <input type="text" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required maxlength="20"></label>
        <label>Wachtwoord <span class="hint">Minimaal ${MIN_PASSWORD} tekens</span>
          <input type="password" name="password" autocomplete="new-password" required></label>
        <label>Wachtwoord nog een keer <input type="password" name="password2" autocomplete="new-password" required></label>
        <label>Teamcode <span class="hint">Krijg je van de admin via WhatsApp</span>
          <input type="text" name="code" autocapitalize="characters" autocomplete="off" spellcheck="false" required maxlength="20"></label>
        <label>Voornaam <input type="text" name="first_name" autocomplete="given-name" required maxlength="40"></label>
        <div class="field-row">
          <label>Tussenvoegsel <input type="text" name="infix" autocomplete="off" maxlength="20" placeholder="van, de, …"></label>
          <label>Achternaam <input type="text" name="last_name" autocomplete="family-name" required maxlength="60"></label>
        </div>
        <label>Bijnaam <span class="hint">Optioneel</span><input type="text" name="nickname" autocomplete="off" maxlength="30"></label>
        <label>Profielfoto <span class="hint">Optioneel, kan ook later</span><input type="file" name="photo" accept="image/*"></label>
        <p class="error" data-error hidden></p>
        <div class="actions">
          <button class="btn primary block" type="submit">Account maken</button>
          <button class="btn link" type="button" data-action="auth-view" data-view="login">Ik heb al een account</button>
        </div>
      </form>`);
  } else {
    app.innerHTML = authFrame(`
      <form data-form="login" novalidate>
        <label>Gebruikersnaam <input type="text" name="username" autocomplete="username" autocapitalize="none" spellcheck="false" required></label>
        <label>Wachtwoord <input type="password" name="password" autocomplete="current-password" required></label>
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

function shell(content, tab) {
  return `
    <header class="top">
      <a class="brand" href="#/"><img src="icons/wapen.png" alt="" width="34"><b>${esc(state.team?.name ?? 'ODC O23-3')}</b></a>
      <a class="me" href="#/profiel" aria-label="Mijn profiel">${avatar(state.me, 'sm')}</a>
    </header>
    <main id="main">${content}</main>
    <nav class="nav" aria-label="Hoofdmenu">
      ${NAV.map(([key, href, label, ic]) => `<a href="${href}"${key === tab ? ' aria-current="page"' : ''}>${icon(ic)}<span>${label}</span></a>`).join('')}
    </nav>`;
}
const pageHead = (title, back = '#/meer') =>
  `<div class="page-head">${back ? `<a class="back" href="${back}" aria-label="Terug">${icon('back')}</a>` : ''}<h1>${esc(title)}</h1></div>`;

function render() {
  if (!state.me || state.me.must_change_password) return;
  if (sheet.open) sheet.close();
  const r = route();
  const [a = '', b] = r;
  let html; let tab = 'meer'; let after = null;
  if (a === '') { html = viewHome(); tab = 'home'; }
  else if (a === 'meer') html = viewMenu();
  else if (a === 'team') { html = viewTeam(); tab = 'team'; }
  else if (FUNCS[a]) {
    html = viewPlaceholder(FUNCS[a].title, ['wedstrijden', 'agenda'].includes(a) ? null : '#/meer');
    if (a === 'wedstrijden' || a === 'agenda') tab = a;
  }
  else if (a === 'profiel') html = viewProfile();
  else if (a === 'meldingen') html = viewPlaceholder('Meldingen');
  else if (a === 'beheer' && state.me.is_admin && b === 'leden') html = viewAdminMembers();
  else if (a === 'beheer' && state.me.is_admin && b === 'teamcode') { html = viewTeamCode(); after = loadTeamCode; }
  else if (a === 'beheer' && state.me.is_admin && b === 'logboek') { html = viewLog(); after = loadLog; }
  else if (a === 'beheer' && state.me.is_admin && b === 'seizoen') html = viewNewSeason();
  else { location.replace('#/'); return; }
  app.innerHTML = shell(html, tab);
  const key = r.join('/');
  if (key !== state.lastRoute) { window.scrollTo(0, 0); state.lastRoute = key; }
  after?.();
}

// ───────── Pagina's ─────────
function viewHome() {
  return `<h1 class="sr-only">Home</h1><div class="home">${HOME.map((s) => `
    <a class="slot slot-${s.size}${s.red ? ' red' : ''}" href="#/${s.to}">
      <h2>${esc(s.title)}</h2>
      <span class="slot-empty">${s.size === 'klein' ? 'Nog leeg' : 'Nog niets ingevuld'}</span>
    </a>`).join('')}</div>`;
}

function viewPlaceholder(title, back = '#/meer') {
  return `${pageHead(title, back)}
    <div class="card empty">${icon('news')}<p>Deze pagina wordt nog ingevuld.</p></div>`;
}

function viewMenu() {
  const tile = (key, i) => `<a class="tile${i % 2 ? ' red' : ''}" href="#/${key}">${icon(FUNCS[key].icon)}<span>${esc(FUNCS[key].title)}</span></a>`;
  const groups = GROUPS.map(([name, keys]) => `<section class="group"><h2>${name}</h2><div class="tiles">${keys.map(tile).join('')}</div></section>`).join('');
  const rowLink = (href, ic, label) => `<a class="row" href="${href}">${icon(ic)}<span class="grow">${label}</span>${icon('chevron')}</a>`;
  const admin = state.me.is_admin ? `
    <section class="group"><h2>Beheer</h2><div class="list">
      ${rowLink('#/beheer/leden', 'shield', 'Teamleden en rollen')}
      ${rowLink('#/beheer/teamcode', 'key', 'Teamcode')}
      ${rowLink('#/beheer/logboek', 'log', 'Logboek')}
      ${rowLink('#/beheer/seizoen', 'refresh', 'Nieuw seizoen')}
    </div></section>` : '';
  return `${pageHead('Alle functies', null)}${groups}
    <section class="group"><h2>Instellingen</h2><div class="list">
      ${rowLink('#/profiel', 'user', 'Profiel')}
      ${rowLink('#/meldingen', 'bell', 'Meldingen')}
      <button class="row" data-action="logout">${icon('logout')}<span class="grow">Uitloggen</span></button>
    </div></section>${admin}`;
}

function memberRow(m, extra = '') {
  return `<div class="row static">${avatar(m)}<span class="grow"><span class="name">${esc(fullName(m))}</span>${extra}</span></div>`;
}

function viewTeam() {
  const active = state.members.filter((m) => !m.archived_at && !m.is_hidden); // verborgen account: alleen in Beheer
  const selectie = active.filter((m) => m.role === 'speler' || m.role === 'spelercoach');
  const staf = active.filter((m) => m.role === 'coach' || m.role === 'spelercoach');
  const gasten = active.filter((m) => m.role === 'gast');
  const sc = (m) => (m.role === 'spelercoach' ? ' <span class="badge blue">Spelercoach</span>' : '');
  const list = (arr, empty, extra = () => '') => (arr.length
    ? `<div class="list">${arr.map((m) => memberRow(m, extra(m))).join('')}</div>`
    : `<div class="card empty"><p>${empty}</p></div>`);
  const tab = state.teamTab;
  const body = tab === 'staf'
    ? list(staf, 'Nog geen staf.', (m) => (m.role === 'spelercoach' ? ' <span class="badge blue">Spelercoach</span>' : ' <span class="badge red">Coach</span>'))
    : `${list(selectie, 'Nog niemand in de selectie.', sc)}
       <h2 class="list-title">Gastplekken</h2>${list(gasten, 'Geen gastplekken.')}`;
  return `${pageHead('Selectie en staf', null)}
    <div class="tabs" role="tablist">
      <button role="tab" aria-selected="${tab === 'selectie'}" data-action="team-tab" data-tab="selectie">Selectie <span class="num">(${selectie.length})</span></button>
      <button role="tab" aria-selected="${tab === 'staf'}" data-action="team-tab" data-tab="staf">Staf <span class="num">(${staf.length})</span></button>
    </div>${body}`;
}

function viewProfile() {
  const m = state.me;
  return `${pageHead('Profiel')}
    <div class="card profile-card">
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
  const chips = [['alle', 'Alle'], ['speler', 'Speler'], ['spelercoach', 'Spelercoach'], ['coach', 'Coach'], ['admin', 'Admin'], ['gearchiveerd', 'Gearchiveerd']]
    .map(([k, l]) => `<button aria-pressed="${f === k}" data-action="admin-filter" data-filter="${k}">${l}</button>`).join('');
  const rows = people.map((m) => `
    <button class="row" data-action="member-open" data-id="${m.id}">${avatar(m)}
      <span class="grow"><span class="name">${esc(fullName(m))}</span>
      <span class="muted small">@${esc(m.username)}</span></span>
      ${roleBadge(m)}${m.is_admin ? ' <span class="badge grey">Admin</span>' : ''}${m.is_hidden ? ' <span class="badge grey">Verborgen</span>' : ''}
    </button>`).join('');
  return `${pageHead('Teamleden en rollen')}
    <label class="search"><span hidden>Zoeken</span><input type="search" placeholder="Zoek op naam of gebruikersnaam" value="${esc(state.adminQuery)}" data-input="admin-search"></label>
    <div class="chips">${chips}</div>
    ${people.length ? `<div class="list" data-member-list>${rows}</div>` : '<div class="card empty" data-member-list><p>Niemand gevonden.</p></div>'}
    <p class="muted small">Nieuwe accounts zijn altijd Speler. Gastplekken staan bij Selectie en staf.</p>`;
}

function openMemberSheet(id, tempPassword = null) {
  const m = memberById(id);
  if (!m) { sheet.close(); return; }
  const self = m.id === state.me.id;
  const roleOpts = ['speler', 'spelercoach', 'coach'].map((r) => `<option value="${r}"${m.role === r ? ' selected' : ''}>${ROLE_LABEL[r]}</option>`).join('');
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
  return `${pageHead('Teamcode')}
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

const LOG_TEXT = {
  aanmelding: (a, t) => `${t} heeft een account gemaakt`,
  rol: (a, t, d) => `${a} zette ${t} van ${ROLE_LABEL[d.van] ?? d.van} naar ${ROLE_LABEL[d.naar] ?? d.naar}`,
  admin_aan: (a, t) => `${a} gaf ${t} adminrecht`,
  admin_uit: (a, t) => `${a} nam ${t} het adminrecht af`,
  teamcode_vernieuwd: (a) => `${a} maakte een nieuwe teamcode`,
  gearchiveerd: (a, t) => `${a} archiveerde ${t}`,
  teruggezet: (a, t) => `${a} zette ${t} terug in het team`,
  profiel_opgeschoond: (a, t, d) => `${a} haalde ${[d.bijnaam && 'de bijnaam', d.foto && 'de foto'].filter(Boolean).join(' en ')} van ${t} weg`,
  wachtwoord_reset: (a, t) => `${a} gaf ${t} een tijdelijk wachtwoord`,
  verwijderd: (a, _t, d) => `${a} verwijderde het account van ${d.naam ?? 'iemand'} definitief`,
};
function viewLog() {
  return `${pageHead('Logboek')}<div data-log><div class="card empty"><p>Laden…</p></div></div>`;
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

function viewNewSeason() {
  return `${pageHead('Nieuw seizoen')}
    <div class="card empty">${icon('refresh')}<p>Deze knop wordt later gebouwd (concept §10): eerst een Excel met alles van het seizoen, daarna alles terug naar 0.</p></div>`;
}

// ───────── Acties ─────────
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
  'team-tab': (el) => { state.teamTab = el.dataset.tab; render(); },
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
      async () => (await callAdminUser({ action: 'reset_password', member_id: m.id })).password);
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
      async () => { await callAdminUser({ action: 'delete', member_id: m.id }); toast('Account verwijderd'); return true; },
      { keepOpen: false });
  },
};

async function callAdminUser(body) {
  const { data } = await sb.auth.getSession();
  const res = await fetch(`${SUPABASE_URL}/functions/v1/admin-user`, {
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
  const el = e.target.closest('[data-action]');
  if (!el || !ACTIONS[el.dataset.action]) return;
  e.preventDefault();
  ACTIONS[el.dataset.action](el, e);
}

function onInput(e) {
  const el = e.target;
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

async function signup(form) {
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
