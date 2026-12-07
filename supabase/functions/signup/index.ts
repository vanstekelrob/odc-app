// Account maken met gebruikersnaam, wachtwoord en teamcode.
// Publieke aanmelding staat in Supabase UIT; alleen deze functie maakt accounts, en alleen met een geldige teamcode.
// verify_jwt = false: wordt aangeroepen door iemand die nog geen account heeft.
import { createClient } from 'npm:@supabase/supabase-js@2';

const EMAIL_DOMAIN = 'odc-o23-3.invalid'; // moet gelijk zijn aan app/config.js; de gebruiker ziet dit adres nooit
const USERNAME = /^[a-z0-9._-]{3,20}$/;
const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const text = (v: unknown, max: number) => {
  const s = typeof v === 'string' ? v.trim() : '';
  return s.length <= max ? s : null;
};
const secretKey = () => {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  return (keys && JSON.parse(keys).default) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Alleen POST' }, 405);

  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: 'Ongeldige invoer' }, 400); }

  const username = text(body.username, 20)?.toLowerCase() ?? '';
  const password = typeof body.password === 'string' ? body.password : '';
  const code = text(body.code, 20) ?? '';
  const first = text(body.first_name, 40), infix = text(body.infix, 20);
  const last = text(body.last_name, 60), nick = text(body.nickname, 30);

  if (!USERNAME.test(username)) return json({ error: 'Gebruikersnaam: 3 tot 20 tekens, alleen kleine letters, cijfers, punt, - of _' }, 400);
  if (password.length < 8 || password.length > 72) return json({ error: 'Wachtwoord: minimaal 8 tekens' }, 400);
  if (!first) return json({ error: 'Vul je voornaam in (maximaal 40 tekens)' }, 400);
  if (!last) return json({ error: 'Vul je achternaam in (maximaal 60 tekens)' }, 400);
  if (infix === null) return json({ error: 'Tussenvoegsel: maximaal 20 tekens' }, 400);
  if (nick === null) return json({ error: 'Bijnaam: maximaal 30 tekens' }, 400);

  const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false } });

  const { data: ok, error: codeErr } = await admin.rpc('team_code_ok', { p_code: code });
  if (codeErr) { console.error(codeErr); return json({ error: 'Er ging iets mis, probeer het later opnieuw' }, 500); }
  if (!ok) {
    await new Promise((r) => setTimeout(r, 1000)); // raden van de code vertragen
    return json({ error: 'Onbekende teamcode' }, 403);
  }

  const { data: created, error: userErr } = await admin.auth.admin.createUser({
    email: `${username}@${EMAIL_DOMAIN}`, password, email_confirm: true, user_metadata: { username },
  });
  if (userErr || !created.user) {
    if (userErr?.code === 'email_exists' || /already/i.test(userErr?.message ?? '')) return json({ error: 'Deze gebruikersnaam is al bezet' }, 409);
    if (userErr?.code === 'weak_password') return json({ error: 'Kies een sterker wachtwoord' }, 400);
    console.error(userErr);
    return json({ error: 'Account maken mislukt, probeer het later opnieuw' }, 500);
  }

  const { error: regErr } = await admin.rpc('register_member', {
    p_user_id: created.user.id, p_username: username, p_code: code,
    p_first_name: first, p_infix: infix || null, p_last_name: last, p_nickname: nick || null,
  });
  if (regErr) {
    await admin.auth.admin.deleteUser(created.user.id); // geen account zonder teamlid achterlaten
    console.error(regErr);
    if (/members_username_key/.test(regErr.message)) return json({ error: 'Deze gebruikersnaam is al bezet' }, 409);
    if (/teamcode/.test(regErr.message)) return json({ error: 'Onbekende teamcode' }, 403);
    return json({ error: 'Aanmelden mislukt, probeer het later opnieuw' }, 500);
  }
  return json({ ok: true });
});
