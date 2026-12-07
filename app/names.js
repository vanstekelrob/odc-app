// Naamweergave (concept §6.2). Puur: geen DOM, geen netwerk; getest in tests/names.test.mjs.
//   Volledig: Voornaam "bijnaam" + initialen, bijv. Ties "carlo" T. of Rob "Robnaldo" vS.
//   Kort (veld, klein vak): bijnaam, anders voornaam; bij gelijke korte namen de initialen erachter.

// Tussenvoegsel: van elk woord de eerste letter klein; dan eerste letter achternaam als hoofdletter + punt.
export function initials(infix, lastName) {
  const last = (lastName ?? '').trim();
  if (!last) return '';
  const pre = (infix ?? '').trim().split(/\s+/).filter(Boolean).map((w) => w[0].toLowerCase()).join('');
  return `${pre}${last[0].toUpperCase()}.`;
}

export function fullName(m) {
  if (!m) return '';
  const nick = (m.nickname ?? '').trim();
  return [m.first_name, nick && `"${nick}"`, initials(m.infix, m.last_name)].filter(Boolean).join(' ');
}

const short = (m) => ((m.nickname ?? '').trim() || m.first_name);

// `others`: de lijst waarin de naam verschijnt, om dubbele korte namen te herkennen.
export function shortName(m, others = []) {
  if (!m) return '';
  const s = short(m);
  const clash = others.some((o) => o.id !== m.id && short(o).toLowerCase() === s.toLowerCase());
  const ini = initials(m.infix, m.last_name);
  return clash && ini ? `${s} ${ini}` : s;
}

// Voor de ronde avatar zonder foto: twee letters.
export function avatarLetters(m) {
  const f = (m?.first_name ?? '?').trim();
  const l = (m?.last_name ?? '').trim();
  return (f[0] + (l[0] ?? f.at(-1) ?? '')).toUpperCase(); // gast: 'Gast 1' → G1
}
