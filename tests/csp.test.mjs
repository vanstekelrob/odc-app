// De live pagina heeft CSP style-src 'self' en script-src 'self' (+ CDN): inline style="" en inline scripts werken daar niet.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
for (const dir of [new URL('../app/', import.meta.url), new URL('../app/dev/', import.meta.url)])
for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) {
  const s = readFileSync(new URL(f, dir), 'utf8');
  assert.ok(!/\sstyle="/.test(s), `${f}: style="" wordt door de CSP geblokkeerd; gebruik een klasse`);
  assert.ok(!/\son[a-z]+="/.test(s), `${f}: inline event handlers worden door de CSP geblokkeerd`);
}
assert.match(readFileSync(new URL('../app/index.html', import.meta.url), 'utf8'), /style-src 'self'/, 'CSP staat in index.html');
assert.match(readFileSync(new URL('../app/dev/index.html', import.meta.url), 'utf8'), /style-src 'self'/, 'CSP staat in dev/index.html');
// Dev-versie: wat met DEV-ONLY gemarkeerd is (admin-slot, DEV-label, geen service worker) mag nooit in de live app staan
const live = readFileSync(new URL('../app/app.js', import.meta.url), 'utf8');
assert.ok(!/DEV-ONLY|devtag|location\.replace\('\.\.\/'\)/.test(live), 'live app.js bevat dev-code');
assert.ok(live.includes("serviceWorker.register('sw.js')"), 'live app.js registreert de service worker');
console.log('csp.test: alles goed');
