// Publieke instellingen. De publishable key mag openbaar zijn: de database-regels (RLS) beschermen de data.
// De geheime sleutel staat NOOIT hier, alleen in de Edge Functions van Supabase.
export const SUPABASE_URL = '';
export const SUPABASE_KEY = '';
// Intern e-mailadres per account (Supabase vraagt er een). Moet gelijk zijn aan supabase/functions/signup.
export const EMAIL_DOMAIN = 'odc-o23-3.invalid';
