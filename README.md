# ODC O23-3 — teamapp

Besloten teamapp (PWA) voor ODC O23-3. Het volledige concept staat in de Obsidian-vault (`01-projects/odc-app/prive-odc-app-concept.md`).

**Stand nu:** het skelet. Inloggen en aanmelden met teamcode, rollen en admin, profiel met foto en bijnaam, selectie en staf, homepagevakken, menu "Alle functies" met lege detailpagina's, en beheer (teamleden en rollen, teamcode, logboek). De inhoud van de functies volgt per onderdeel.

## Hoe het werkt

| Onderdeel | Waar |
|---|---|
| App (HTML/JS, geen build) | `app/`, gehost op GitHub Pages |
| Database, regels (RLS), functies | `supabase/migrations/` |
| Account maken met teamcode | Edge Function `supabase/functions/signup` |
| Tijdelijk wachtwoord, account verwijderen | Edge Function `supabase/functions/admin-user` |
| Naamweergave (Ties "carlo" T.) | `app/names.js` |
| Logo en iconen | `scripts/logo.py` maakt ze uit `assets/logo-odc-100jaar.png` |

**Beveiliging in het kort.** Openbaar aanmelden staat uit in Supabase; alleen de functie `signup` maakt accounts, en alleen met een geldige teamcode. Alleen actieve teamleden kunnen iets lezen. Niemand schrijft rechtstreeks in een tabel: alles gaat via databasefuncties die rol en adminrecht controleren. De geheime sleutel staat alleen in de Edge Functions.

## Supabase eenmalig instellen

1. Project aanmaken (regio EU Central), migraties in `supabase/migrations/` op volgorde uitvoeren.
2. Edge Functions `signup` en `admin-user` deployen met `verify_jwt = false` (ze controleren zelf).
3. Authentication → Sign In / Providers: **Allow new users to sign up uit**.
4. Project-URL en publishable key in `app/config.js`.
5. Eerste admin: account maken met de teamcode, daarna eenmalig `update members set is_admin = true where username = '…';`.

## Ontwikkelen

```bash
npm install
npm test          # naamweergave + database-regels op een echte Postgres (PGlite)
npm run serve     # app lokaal op http://localhost:8080
```
