// bewegings- en gevoelseffecten uit de "Animatie- en UI-referentie" (90 effecten).
// Alles hier respecteert prefers-reduced-motion en werkt onder de strikte CSP (geen inline stijlattributen in de HTML, wel el.animate() en el.style.x = ...).
const EASE = 'cubic-bezier(0.32, 0.72, 0, 1)';          // standaardcurve van de hele app (tip 13/f13)
const SPRING = 'cubic-bezier(0.34, 1.56, 0.64, 1)';     // veer met kleine overshoot (a9/f18)
const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
export const reduced = () => mq.matches;
const hoverOk = window.matchMedia('(hover: hover)');

const rectOf = (t) => (t instanceof Element ? t.getBoundingClientRect() : t);
const anim = (el, frames, opts) => (el && !reduced() ? el.animate(frames, { fill: 'both', easing: EASE, ...opts }) : null);

// ───────── a10/b3: schudden bij een fout, elke uitslag kleiner ─────────
export function shake(el) {
  anim(el, { transform: ['translateX(0)', 'translateX(-10px)', 'translateX(10px)', 'translateX(-6px)', 'translateX(6px)', 'translateX(-3px)', 'translateX(0)'] },
    { duration: 360, easing: 'ease-out', fill: 'none' });
}

// ───────── a3: tekstwissel met zachte blur ─────────
export async function swapText(el, next) {
  if (!el) return;
  if ((el.dataset.want ?? el.textContent) === next) return;
  el.dataset.want = next;
  if (reduced()) { el.textContent = next; delete el.dataset.want; return; }
  await el.animate([{ opacity: 1, filter: 'blur(0)' }, { opacity: 0, filter: 'blur(6px)' }], { duration: 120, easing: 'ease-in', fill: 'forwards' }).finished.catch(() => {});
  el.textContent = el.dataset.want ?? next;
  const a = el.animate([{ opacity: 0, filter: 'blur(6px)' }, { opacity: 1, filter: 'blur(0)' }], { duration: 180, easing: 'ease-out', fill: 'forwards' });
  a.finished.then(() => { el.getAnimations().forEach((x) => x.cancel()); delete el.dataset.want; }).catch(() => {});
}

// ───────── a2/f19: cijfers die gestaffeld inrollen ─────────
export function popDigits(el) {
  if (reduced() || el.children.length) return;
  const text = el.textContent;
  el.textContent = '';
  [...text].forEach((ch, i) => {
    const s = document.createElement('span');
    s.textContent = ch; s.style.display = 'inline-block'; el.append(s);
    s.animate([{ opacity: 0, transform: 'translateY(.6em)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
      { duration: 420, delay: i * 40, easing: EASE, fill: 'backwards' });
  });
}

// ───────── a6/f16: icoon wisselt op dezelfde plek (schaal + blur) ─────────
export function popIcon(svg) {
  anim(svg, [{ opacity: 0, transform: 'scale(.25)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 250, fill: 'none' });
}

// ───────── a16: menu groeit uit zijn knop; vak verschijnt zacht na een keuze ─────────
export function grow(el, down = true) {
  anim(el, [{ opacity: 0, transform: `translateY(${down ? -6 : 6}px) scale(.96)` }, { opacity: 1, transform: 'none' }], { duration: 200, fill: 'none' });
}
export function appear(el) {
  anim(el, [{ opacity: 0, transform: 'scale(.97)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 260, fill: 'none' });
}

// ───────── a18: deeltjes bij een keuze/like ─────────
export function burst(target, n = 10) {
  if (!target || reduced()) return;
  const r = rectOf(target);
  for (let i = 0; i < n; i++) {
    const p = document.createElement('i');
    p.className = 'fx-p'; p.style.background = i % 2 ? '#E00410' : '#14387C';
    p.style.left = `${r.left + r.width / 2}px`; p.style.top = `${r.top + r.height / 2}px`;
    document.body.append(p);
    const a = Math.random() * Math.PI * 2, d = 26 + Math.random() * 22;
    p.animate([{ transform: 'translate(-50%,-50%) scale(1)', opacity: 1 }, { transform: `translate(calc(-50% + ${Math.cos(a) * d}px), calc(-50% + ${Math.sin(a) * d}px)) scale(0)`, opacity: 0 }],
      { duration: 520, easing: EASE }).onfinish = () => p.remove();
  }
}

// ───────── a4: confetti uit een knop (bibliotheek canvas-confetti, vaste versie) ─────────
let confettiLib;
export async function confetti(target) {
  if (reduced()) return;
  const r = target ? rectOf(target) : null; // meteen meten: de knop kan na het opslaan al weg zijn
  try {
    confettiLib ??= (await import('https://cdn.jsdelivr.net/npm/canvas-confetti@1.9.3/+esm')).default;
    confettiLib({
      particleCount: 60, spread: 70, startVelocity: 25, gravity: 1.1, disableForReducedMotion: true, useWorker: false,
      colors: ['#14387C', '#E00410', '#CCA838', '#FFFFFF'], // ODC-kleuren
      origin: { x: r ? (r.left + r.width / 2) / innerWidth : 0.5, y: r ? (r.top + r.height / 2) / innerHeight : 0.7 },
    });
  } catch (e) { console.warn('confetti niet geladen', e); }
}

// ───────── a11: zoekveld leegmaken, woord voor woord oplossen ─────────
export function dissolveClear(input) {
  const words = input.value.trim().split(/\s+/).filter(Boolean);
  if (!words.length || reduced()) { input.value = ''; return; }
  const box = document.createElement('span');
  box.className = 'fx-dissolve'; box.setAttribute('aria-hidden', 'true');
  box.innerHTML = '';
  words.forEach((w, i) => {
    const s = document.createElement('span'); s.textContent = w; box.append(s, ' ');
    s.animate([{ opacity: 1, filter: 'blur(0)', transform: 'none', textShadow: '0 0 0 transparent' }, { opacity: 0, filter: 'blur(4px)', transform: 'translateY(6px)', textShadow: '0 4px 6px rgba(0,0,0,.25)' }],
      { duration: 300, delay: i * 50, easing: 'ease-in', fill: 'forwards' });
  });
  input.parentElement.append(box);
  input.value = '';
  setTimeout(() => box.remove(), 300 + words.length * 50 + 40);
}

// ───────── a1: 3D-kanteling met glans (alleen met muis/pen; op een telefoon blijft het kaartje rustig) ─────────
export function tilt(e) {
  const card = e.target.closest?.('[data-tilt]');
  if (!card || e.pointerType === 'touch' || reduced()) return;
  const r = card.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
  card.style.transform = `perspective(800px) rotateY(${(x - 0.5) * 12}deg) rotateX(${(0.5 - y) * 12}deg)`;
  card.style.setProperty('--x', `${x * 100}%`); card.style.setProperty('--y', `${y * 100}%`);
}
export function tiltEnd(e) { const c = e.target.closest?.('[data-tilt]'); if (c && !c.contains(e.relatedTarget)) c.style.transform = ''; }

// ───────── toast: komt rustig binnen, gaat sneller weg (a17); pauzeert bij hover (d9) ─────────
let toastTimer, toastLeft, toastEnd;
export function toast(t, msg, isError = false) {
  const wasHidden = t.hidden;
  t.textContent = msg; t.className = isError ? 'error' : ''; t.hidden = false;
  clearTimeout(toastTimer); t.getAnimations().forEach((a) => a.cancel());
  if (wasHidden) anim(t, [{ opacity: 0, transform: 'translateY(8px)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'none' }], { duration: 280, fill: 'none' });
  const ms = isError ? 5000 : 2500;
  const arm = (left) => { toastEnd = Date.now() + left; toastTimer = setTimeout(() => hide(t), left); };
  arm(ms);
  t.onpointerenter = hoverOk.matches ? () => { clearTimeout(toastTimer); toastLeft = Math.max(1200, toastEnd - Date.now()); } : null;
  t.onpointerleave = hoverOk.matches ? () => arm(toastLeft ?? 1200) : null;
}
function hide(t) {
  const a = anim(t, [{ opacity: 1, filter: 'none' }, { opacity: 0, filter: 'blur(4px)' }], { duration: 150, easing: 'ease-in' });
  if (!a) { t.hidden = true; return; }
  a.onfinish = () => { t.hidden = true; a.cancel(); };
}

// ───────── b9/b10: onderblad wegvegen met veer, trekken voorbij het begin geeft weerstand ─────────
export function sheetSwipe(sheet) {
  let s = null;
  sheet.addEventListener('pointerdown', (e) => {
    if (e.button > 0 || !e.target.closest('.sheet-head')) return;
    s = { y: e.clientY, t: performance.now(), id: e.pointerId, dy: 0, v: 0, last: e.clientY, lastT: performance.now() };
    try { sheet.setPointerCapture(e.pointerId); } catch { /* geen actieve aanwijzer (bv. test): zonder vastpakken werkt het ook */ }
  });
  sheet.addEventListener('pointermove', (e) => {
    if (!s || e.pointerId !== s.id) return;
    const dy = e.clientY - s.y, now = performance.now();
    s.v = (e.clientY - s.last) / Math.max(1, now - s.lastT); s.last = e.clientY; s.lastT = now; s.dy = dy;
    // omhoog trekken: steeds zwaarder, maximaal 64px (rubber band, b10)
    const over = Math.max(0, -dy - 12);
    sheet.style.transform = `translateY(${dy >= 0 ? dy : -64 * (over / (over + 150))}px)`;
  });
  const end = (e) => {
    if (!s || e.pointerId !== s.id) return;
    const { dy, v } = s; s = null;
    const closing = dy > 120 || v > 0.6;
    if (closing && !reduced()) {
      const ms = Math.max(120, Math.min(260, 260 - v * 120)); // harder vegen = sneller weg (b9)
      sheet.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(100%)' }], { duration: ms, easing: 'ease-out', fill: 'forwards' }).onfinish = () => {
        sheet.close(); sheet.style.transform = ''; sheet.getAnimations().forEach((a) => a.cancel());
      };
    } else if (closing) { sheet.close(); sheet.style.transform = ''; } else {
      const from = sheet.style.transform || 'none'; sheet.style.transform = '';
      anim(sheet, [{ transform: from }, { transform: 'none' }], { duration: 350, easing: SPRING, fill: 'none' });
    }
  };
  sheet.addEventListener('pointerup', end); sheet.addEventListener('pointercancel', end);
}

// ───────── c20/b4: schermwissel via View Transitions ─────────
// Kopbalk, onderbalk, sectiekop en subnavigatie staan vast (eigen naam, rustige crossfade); alleen de inhoud beweegt.
// Oud verdwijnt eerst en nieuw komt daarna, zodat er nooit twee pagina's half door elkaar staan.
// dir: 'swap' (zelfde niveau: tab of subtab), 'fwd' (dieper), 'back' (terug).
export const canVT = () => !reduced() && typeof document.startViewTransition === 'function' && document.visibilityState === 'visible';
export function navigate(dir, paint) {
  const root = document.documentElement;
  root.dataset.nav = dir;
  document.startViewTransition(paint).finished.finally(() => { delete root.dataset.nav; });
}

// ───────── a12/a14: skeleton tijdens het laden ─────────
export const skeleton = () => `<div class="skel-page" aria-busy="true" aria-label="Laden">
  <div class="skel-top"><span class="skel skel-c"></span><span class="skel skel-l"></span></div>
  <div class="skel-grid"><span class="skel skel-b"></span><span class="skel skel-b"></span><span class="skel skel-b"></span><span class="skel skel-b"></span></div></div>`;

// ───────── getal-wissels herkennen na een render (a2) ─────────
let prevNums = new Map();
const later = [];
export const afterNextRender = (fn) => later.push(fn);
export function afterRender(routeKey, changedRoute) {
  const next = new Map();
  document.querySelectorAll('.k-value, .score .res, [data-pop]').forEach((el, i) => {
    const k = `${routeKey}#${i}`, t = el.textContent.trim();
    next.set(k, t);
    const was = prevNums.get(k);
    if (!changedRoute && was !== undefined && was !== t && /^[\d\s€.,:%+\-–]+$/.test(t)) popDigits(el); // alleen echte getallen, geen namen
  });
  prevNums = next;
  while (later.length) later.shift()();
}
