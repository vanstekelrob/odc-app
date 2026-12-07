// Accountbeheer dat de geheime sleutel nodig heeft, alleen voor admins:
//   { action: 'reset_password', member_id }  → zet een tijdelijk wachtwoord en geeft het terug
//   { action: 'delete', member_id }          → verwijdert een gearchiveerd account definitief
// verify_jwt = false: de functie controleert zelf het inlogtoken en of de aanroeper admin is.
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });
const secretKey = () => {
  const keys = Deno.env.get('SUPABASE_SECRET_KEYS');
  return (keys && JSON.parse(keys).default) || Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
};
// 10 tekens zonder verwarrende tekens; makkelijk over te typen vanuit een appje.
const tempPassword = () => {
  const abc = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  return Array.from(bytes, (b) => abc[b % abc.length]).join('');
};

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Alleen POST' }, 405);

  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, secretKey(), { auth: { persistSession: false } });
  const { data: auth } = await admin.auth.getUser(token);
  if (!auth?.user) return json({ error: 'Niet ingelogd' }, 401);

  const { data: me } = await admin.from('members').select('id, is_admin, archived_at')
    .eq('user_id', auth.user.id).maybeSingle();
  if (!me || !me.is_admin || me.archived_at) return json({ error: 'Alleen voor admins' }, 403);

  let body: { action?: string; member_id?: string };
  try { body = await req.json(); } catch { return json({ error: 'Ongeldige invoer' }, 400); }

  const { data: target } = await admin.from('members')
    .select('id, user_id, role, first_name, last_name, username, archived_at, photo_path')
    .eq('id', body.member_id ?? '').maybeSingle();
  if (!target || target.role === 'gast' || !target.user_id) return json({ error: 'Teamlid niet gevonden' }, 404);

  if (body.action === 'reset_password') {
    const password = tempPassword();
    const { error } = await admin.auth.admin.updateUserById(target.user_id, { password });
    if (error) { console.error(error); return json({ error: 'Wachtwoord zetten mislukt' }, 500); }
    await admin.from('members').update({ must_change_password: true }).eq('id', target.id);
    await admin.from('audit_log').insert({ actor_id: me.id, action: 'wachtwoord_reset', target_id: target.id });
    return json({ password });
  }

  if (body.action === 'delete') {
    if (!target.archived_at) return json({ error: 'Archiveer het account eerst' }, 400);
    if (target.id === me.id) return json({ error: 'Je kunt jezelf niet verwijderen' }, 400);
    const { error } = await admin.auth.admin.deleteUser(target.user_id); // teamlid verdwijnt mee (on delete cascade)
    if (error) { console.error(error); return json({ error: 'Verwijderen mislukt' }, 500); }
    if (target.photo_path) await admin.storage.from('avatars').remove([target.photo_path]);
    await admin.from('audit_log').insert({
      actor_id: me.id, action: 'verwijderd',
      details: { naam: `${target.first_name} ${target.last_name}`, gebruikersnaam: target.username },
    });
    return json({ ok: true });
  }

  return json({ error: 'Onbekende actie' }, 400);
});
