// Don Carlo: zet één zin van een spelercoach of coach om in één actie uit een vaste lijst.
// Schrijft zelf niets weg: de app vult met het antwoord een gewoon formulier in, de coach controleert en slaat op.
// Taalmodel: Gemini (GEMINI_API_KEY); lukt dat niet (limiet, storing, geen sleutel), dan Groq (GROQ_API_KEY).
// verify_jwt = false: de functie controleert zelf het token via don_carlo_tick() (rol en daglimiet).
import { createClient } from 'npm:@supabase/supabase-js@2';

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'apikey, authorization, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json' } });

// ── De vaste lijst acties (zelfde schema voor Gemini en Groq) ──
const str = (description: string) => ({ type: 'string', description });
const int = (description: string) => ({ type: 'integer', description });
const TOOLS = [
  { name: 'boete', description: 'Een boete uitdelen aan één speler.',
    parameters: { type: 'object', required: ['speler', 'boete'], properties: {
      speler: str('Naam of bijnaam van de speler, zoals gezegd.'),
      boete: str('Naam van de boete precies uit de boetelijst. Is niet duidelijk of het training of wedstrijd is, geef dan alleen het gemeenschappelijke deel, bijvoorbeeld "Bal over het hek".') } } },
  { name: 'uitslag_overig', description: 'Uitslag van een competitiewedstrijd tussen twee andere teams (zonder ODC).',
    parameters: { type: 'object', required: ['thuis', 'uit', 'goals_thuis', 'goals_uit'], properties: {
      thuis: str('Thuisploeg, bij voorkeur precies uit de teamlijst.'), uit: str('Uitploeg, bij voorkeur precies uit de teamlijst.'),
      goals_thuis: int('Doelpunten thuisploeg.'), goals_uit: int('Doelpunten uitploeg.'),
      datum: str('Datum JJJJ-MM-DD als die genoemd is.') } } },
  { name: 'wedstrijd_verplaatsen', description: 'Een wedstrijd van ODC verplaatsen of wijzigen: andere datum, tijd of locatie.',
    parameters: { type: 'object', required: ['wedstrijd_id'], properties: {
      wedstrijd_id: str('id uit de lijst wedstrijden.'), datum: str('Nieuwe datum JJJJ-MM-DD.'), tijd: str('Nieuwe aftrap UU:MM.'), locatie: str('Nieuwe locatie.') } } },
  { name: 'wedstrijd_afgelasten', description: 'Een wedstrijd van ODC afgelasten.',
    parameters: { type: 'object', required: ['wedstrijd_id'], properties: { wedstrijd_id: str('id uit de lijst wedstrijden.') } } },
  { name: 'uitslag_odc', description: 'Uitslag van een wedstrijd van ODC, met doelpunten, assists en kaarten. Ook voor alleen een doelpunt, assist of kaart.',
    parameters: { type: 'object', required: ['wedstrijd_id'], properties: {
      wedstrijd_id: str('id uit de lijst wedstrijden; meestal de laatst gespeelde.'),
      goals_odc: int('Doelpunten van ODC, als genoemd.'), goals_tegen: int('Doelpunten van de tegenstander, als genoemd.'),
      doelpunten: { type: 'array', description: 'Elk doelpunt van ODC apart (twee keer gescoord = twee regels).', items: { type: 'object', required: ['door'], properties: {
        door: str('Naam van de scorer zoals gezegd, of "eigen" bij een eigen doelpunt van de tegenstander.'), assist: str('Naam van wie de assist gaf, als genoemd.') } } },
      kaarten: { type: 'array', description: 'Kaarten voor spelers van ODC.', items: { type: 'object', required: ['speler', 'kleur'], properties: {
        speler: str('Naam zoals gezegd.'), kleur: { type: 'string', enum: ['geel', 'rood'], description: 'geel of rood' } } } } } } },
  { name: 'niet_begrepen', description: 'De zin past bij geen enkele actie, of er ontbreekt te veel.',
    parameters: { type: 'object', required: ['reden'], properties: { reden: str('Korte uitleg in het Nederlands wat er mist.') } } },
];
const NAMES = new Set(TOOLS.map((t) => t.name));

type Ctx = { vandaag: string; teams: string[]; boetes: string[]; wedstrijden: { id: string; datum: string; tijd: string | null; tegenstander: string; thuis: boolean; gespeeld: boolean; afgelast: boolean }[] };
const clip = (s: unknown, n: number) => String(s ?? '').slice(0, n);
function cleanCtx(c: any): Ctx {
  const arr = (a: unknown, n: number) => (Array.isArray(a) ? a.slice(0, n) : []);
  return {
    vandaag: /^\d{4}-\d{2}-\d{2}$/.test(c?.vandaag) ? c.vandaag : new Date().toISOString().slice(0, 10),
    teams: arr(c?.teams, 30).map((t) => clip(t, 60)),
    boetes: arr(c?.boetes, 60).map((t) => clip(t, 60)),
    wedstrijden: arr(c?.wedstrijden, 60).map((w: any) => ({ id: clip(w?.id, 40), datum: clip(w?.datum, 10), tijd: w?.tijd ? clip(w.tijd, 5) : null,
      tegenstander: clip(w?.tegenstander, 60), thuis: !!w?.thuis, gespeeld: !!w?.gespeeld, afgelast: !!w?.afgelast })),
  };
}
function system(c: Ctx) {
  const dag = new Date(`${c.vandaag}T12:00:00`).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  return `Je bent Don Carlo, de hulp van voetbalteam ODC O23-3. Een coach geeft één opdracht, vaak ingesproken (spelfouten in namen zijn normaal).
Kies precies één functie. Verzin niets: wat niet gezegd is laat je weg. Namen van spelers geef je zoals gezegd; de app zoekt ze op.
Vandaag is ${dag} (${c.vandaag}). Reken dagen als "zaterdag" of "morgen" om naar een datum JJJJ-MM-DD.
Teams in de competitie: ${c.teams.join('; ') || 'onbekend'}.
Boetelijst: ${c.boetes.join('; ') || 'leeg'}.
Wedstrijden van ODC (id | datum | aftrap | tegenstander | thuis/uit | status):
${c.wedstrijden.map((w) => `${w.id} | ${w.datum} | ${w.tijd ?? '-'} | ${w.tegenstander} | ${w.thuis ? 'thuis' : 'uit'} | ${w.afgelast ? 'afgelast' : w.gespeeld ? 'gespeeld' : 'nog te spelen'}`).join('\n') || 'geen'}`;
}

const TIMEOUT = 20000;
// Modellen verdwijnen, zijn niet voor elke sleutel beschikbaar of struikelen over de functies: bij 400/404 het volgende proberen.
const GEMINI_MODELS = [Deno.env.get('GEMINI_MODEL'), 'gemini-3.5-flash-lite', 'gemini-3.8-flash'].filter(Boolean) as string[];
const GROQ_MODELS = [Deno.env.get('GROQ_MODEL'), 'openai/gpt-oss-120b', 'llama-3.3-70b-versatile', 'llama-3.1-8b-instant'].filter(Boolean) as string[];
async function eerste<T>(models: string[], f: (m: string) => Promise<T>) {
  let fout: unknown;
  for (const m of models) {
    try { return await f(m); }
    catch (e) { fout = e; if (!/ 40[04]:/.test(String(e))) throw e; console.warn(String(e).slice(0, 200)); }
  }
  throw fout;
}
async function gemini(tekst: string, c: Ctx, model: string) {
  const key = Deno.env.get('GEMINI_API_KEY');
  if (!key) throw new Error('geen Gemini-sleutel');
  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method: 'POST', signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: system(c) }] },
      contents: [{ role: 'user', parts: [{ text: tekst }] }],
      tools: [{ functionDeclarations: TOOLS }],
      toolConfig: { functionCallingConfig: { mode: 'ANY' } },
      generationConfig: { temperature: 0 },
    }),
  });
  if (!res.ok) throw new Error(`Gemini ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const out = await res.json();
  const call = out?.candidates?.[0]?.content?.parts?.find((p: any) => p.functionCall)?.functionCall;
  if (!call) throw new Error('Gemini gaf geen functie');
  return { actie: call.name, args: call.args ?? {}, model: `gemini:${model}` };
}
async function groq(tekst: string, c: Ctx, model: string) {
  const key = Deno.env.get('GROQ_API_KEY');
  if (!key) throw new Error('geen Groq-sleutel');
  const res = await fetch('https://api.groq.com/openai/v1/chat/completions', {
    method: 'POST', signal: AbortSignal.timeout(TIMEOUT),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({
      model, temperature: 0, tool_choice: 'required',
      messages: [{ role: 'system', content: system(c) }, { role: 'user', content: tekst }],
      tools: TOOLS.map((t) => ({ type: 'function', function: t })),
    }),
  });
  if (!res.ok) throw new Error(`Groq ${res.status}: ${(await res.text()).slice(0, 300)}`);
  const out = await res.json();
  const call = out?.choices?.[0]?.message?.tool_calls?.[0]?.function;
  if (!call) throw new Error('Groq gaf geen functie');
  return { actie: call.name, args: JSON.parse(call.arguments || '{}'), model: `groq:${model}` };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Alleen POST' }, 405);

  let body: { tekst?: string; context?: unknown };
  try { body = await req.json(); } catch { return json({ error: 'Ongeldige invoer' }, 400); }
  const tekst = String(body.tekst ?? '').trim();
  if (!tekst) return json({ error: 'Zeg of typ eerst wat Don Carlo moet doen.' }, 400);
  if (tekst.length > 300) return json({ error: 'Houd het kort: hoogstens 300 tekens.' }, 400);

  // Met het token van de gebruiker: alleen spelercoach en coach, en de daglimiet telt.
  const pub = Deno.env.get('SUPABASE_PUBLISHABLE_KEYS');
  const anon = (pub && JSON.parse(pub).default) || Deno.env.get('SUPABASE_ANON_KEY')!;
  const sb = createClient(Deno.env.get('SUPABASE_URL')!, anon, {
    auth: { persistSession: false }, global: { headers: { Authorization: req.headers.get('Authorization') ?? '' } },
  });
  const { data: over, error } = await sb.rpc('don_carlo_tick');
  if (error) return json({ error: error.message }, /alleen voor/.test(error.message) ? 403 : /genoeg gedaan/.test(error.message) ? 429 : 401);

  const c = cleanCtx(body.context);
  let result;
  try { result = await eerste(GEMINI_MODELS, (m) => gemini(tekst, c, m)); }
  catch (e) {
    console.warn(String(e));
    try { result = await eerste(GROQ_MODELS, (m) => groq(tekst, c, m)); }
    catch (e2) { console.error(String(e2)); return json({ error: 'Don Carlo is even niet bereikbaar. Probeer het later opnieuw of vul het zelf in.' }, 503); }
  }
  if (!NAMES.has(result.actie)) return json({ actie: 'niet_begrepen', args: { reden: 'Dat kan Don Carlo (nog) niet.' }, model: result.model, over });
  return json({ ...result, over });
});
