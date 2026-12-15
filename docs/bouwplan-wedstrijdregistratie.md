# Bouwplan: wedstrijdregistratie in twee helften, wisselbeurten en de Fantasy/ODCorito-knop

Opgesteld 2026-12-15 voor een nieuwe bouwsessie. Besluiten komen van Rob; de achtergrond staat in de Obsidian-vault (`01-projects/odc-app`: `prive-odc-app-functies-gepland`, `-fantasy`, `-scorito`, `-beslissingen`). Regels die hier staan gelden; kom je iets tegen dat hier niet mee klopt, vraag Rob.

Dit plan bouwt **niet** de spellen Fantasy en ODCorito zelf (spelers kiezen, punten, klassement). Het bouwt alleen de registratie waar die spellen later op draaien. De puntentabel van Fantasy komt later.

Het vervolg staat in `docs/bouwplan-odcorito.md` (ODCorito-pagina in de Kantine, widgets, kantinebalk); dat plan gebruikt de ruststand en de linie per doelpunt uit dit plan.

## 1. Vaste uitgangspunten

- Een wedstrijd duurt 90 minuten (2 × 45). Een wisselbeurt duurt altijd 30 minuten en dat is een vast gegeven, ook voor alles wat later met wissels te maken krijgt: Begin = minuut 0 tot 30, Wissel 1 = 30 tot 60, Wissel 2 = 60 tot 90.
- **Wissel 3 vervalt** (Rob, 2026-12-15). Er zijn dus drie wisselbeurten: Begin, Wissel 1, Wissel 2.
- De helft zegt niet welke opstelling geldt, want Wissel 1 loopt over de rust (minuut 45) heen. In de tab van de 1e helft kan alleen Begin of Wissel 1 gelden; in de tab van de 2e helft alleen Wissel 1 of Wissel 2.
- Er komt **geen minuut per doelpunt**. Een doelpunt hoort bij een helft en, alleen als het voor de linie nodig is, bij een wisselbeurt.
- Linie per wisselbeurt, uit de definitieve opstelling: Keeper (K); Verdediging (LA, CVL, CVR, RA); Middenveld (ML, MC, MR); Aanval (LB, SP, RB). Dit zijn de plekcodes in `team_lineups.periodes` (zie `check_lineup`).
- Kiesbaar voor Fantasy en ODCorito: alle spelers en spelercoaches. Coach, trainer en gastplekken niet.
- De gewone registratie (uitslag, doelpunten, assists, kaarten, boetes, statistieken) wordt door Fantasy of ODCorito nooit aangepast.
- Oude wedstrijden hoeven niet te worden omgezet. Nieuwe seizoen begint binnenkort; dit is de voorbereiding.
- Staf met uitslagrechten = `c.canEdit` in de app (spelercoach, coach, trainer) en `require_editor()` in de database.

## 2. Hoe de code er nu uitziet (gecontroleerd 2026-12-15)

Alles geldt voor `app/dev/` en identiek voor `app/` (live). Er is geen build; dev en live zijn losse kopieën.

| Onderdeel | Plek |
|---|---|
| Uitslagscherm (dialog `#sheet`) | `app/dev/app.js`: `openResultSheet`, `goalRows`, `cardRow`, `saveResult` (rond regel 1476 tot 1545) |
| Uitslagen in het geheugen zetten | `app/dev/app.js`: `applyCratesAndResults` (rond 1228); data laden in `loadCore` (rond 214) |
| Opstelling met 4 periodes | `app/dev/pages.js`: `PERIODES` (1185), `subsList` (1214), `lineupEditor` (1258); `app/dev/app.js`: acties `lu-*` (rond 800 tot 830), `lineupIds`/`toKeys` (1198 tot 1202) |
| Opstellinghulp | `app/dev/stats.js`: `MATCH_MIN = 90`, `periodAt`, `subsBetween`, `lineupAt`, `minutes` (tellen op minuten die er nog niet zijn: `w.wissels` blijft leeg) |
| Knop "Uitslag invullen" op de wedstrijdkaart | `app/dev/pages.js` rond 230 (`editBar`, `data-action="result-open"`) |
| Database: uitslag | `set_match_result` (laatste versie in `20261208000000_wedstrijden.sql`), tabellen `match_results`, `match_goals`, `match_cards` (`20261207000800`, `20261207001100`), `clear_match_result` (`20261208000200`) |
| Database: opstelling | `check_lineup` (`20261207000700`: lengte exact 4, index 1 tot 3 mogen null zijn), `save_team_lineup`, `publish_lineup`, `save_lineup_concept`, `save_my_lineup` |
| Tests | `tests/db.test.mjs` (PGlite, regels 293 tot 297 testen `set_match_result`), `tests/stats.test.mjs` |
| Service worker | `app/sw.js`, cache `odc-shell-vNN` (nu v37) |

De app schrijft nooit rechtstreeks in een tabel: alles gaat via `security definer`-functies met `require_editor()`, en tabellen hebben RLS met alleen lezen voor leden. Volg dat patroon.

## 3. Werkwijze en grenzen

- **Eerst alleen `app/dev/` en de dev-database.** Dev heeft een eigen Supabase-testproject (zie vault `prive-odc-app-dev-database`). Rob keurt in dev. Pas daarna dezelfde code naar `app/` plus de migraties op live, elk met apart akkoord van Rob.
- Migraties draaien dus twee keer, los: op dev en (na akkoord) op live. Nooit database-writes of pushen zonder akkoord. De Supabase-MCP staat uit (`.mcp.json.uit`); toegang daartoe alleen na apart akkoord.
- Bij elke live-wijziging: cache in `app/sw.js` ophogen, na de push controleren of de workflow "Deploy PWA" slaagde (die faalde eerder een keer stil), en met `curl` of de browser controleren dat de nieuwe code online staat.
- Inloggen in dev kan niet zonder testwachtwoord (staat bewust niet in de repo); vraag Rob om in te loggen of de testgegevens, of test met nagebootste data. Seedscripts: `scripts/seed_dev_*.sql`/`.mjs`.
- Ponytail: kleinste complete wijziging; geen extra opties of abstracties. Houd het patroon van de bestaande code aan (esc() op alle invoer, `data-action`-handlers, `busy()`/`must()`).

## 4. Bouwvolgorde

Bouw in fasen. Na elke fase: tests groen, dev gecontroleerd, Rob kijkt. Fase 4 mag pas na akkoord op fase 1 tot en met 3.

### Fase 1: Wissel 3 laten vervallen

Besloten: de periode-array in de database blijft **4 lang** (geen vormverandering, dus geen code-rimpel), maar index 3 is altijd leeg.

1. `stats.js`: voeg toe `export const WISSEL_MIN = 30;` en `export const PERIODE_MIN = [[0, 30], [30, 60], [60, 90]];` en `export const PERIODES_IN_HELFT = { 1: [0, 1], 2: [1, 2] };`. Tests in `tests/stats.test.mjs`: de blokken sluiten aan op elkaar en op `MATCH_MIN`, helft 1 en 2 bevatten de juiste wisselbeurten.
2. `pages.js`: `PERIODES` en `PERIODE_LANG` naar 3 labels; in `subsList` `i < 3`; de `chips('per', …)` toont dan vanzelf drie tabs. Zoek met grep op `4`, `3`, `Wissel 3`, `wisselbeurt 3` in `pages.js` en `app.js` of er nog iets op vier periodes rekent (de teksten rond "wisselbeurt 1 en 2 ingevuld" blijven kloppen).
3. `startLineup` (`pages.js`) mag `[…, null, null, null]` blijven.
4. Migratie `supabase/migrations/20261215000000_wissel3_weg.sql`: (a) `check_lineup` krijgt de regel "index 3 moet null zijn" (`raise exception 'wissel 3 bestaat niet meer'`); (b) data: `update team_lineups`, `my_lineups`, `lineup_concepts set periodes = jsonb_set(periodes, '{3}', 'null')` waar `periodes -> 3` niet `null` is. Terugdraaien: `check_lineup` herstellen uit `20261207000700`; de gewiste Wissel 3-gegevens zijn dan weg, dus eerst een export van de drie tabellen bewaren (alleen op live, met akkoord).
5. Test in `tests/db.test.mjs`: opstelling met gevulde index 3 wordt geweigerd; bestaande opslag-tests blijven groen.

### Fase 2: uitslag in twee helften

Database, migratie `20261215000100_helften.sql`:
- `match_goals`: kolommen `helft smallint check (helft in (1, 2))`, `periode smallint check (periode in (0, 1, 2))`, `assist_periode smallint check (assist_periode in (0, 1, 2))`. Alle drie leeg toegestaan (oude gegevens, en de herstelactie "ongedaan maken" van een oude uitslag).
- `match_cards`: kolom `helft smallint check (helft in (1, 2))`.
- `match_results`: kolom `tegen_h1 int check (tegen_h1 between 0 and 30)` (tegendoelpunten in de 1e helft; die in de 2e helft zijn `tegen - tegen_h1`).
- `set_match_result`: oude signatuur `(text, int, int, jsonb, jsonb)` **droppen** en opnieuw maken als `(p_wedstrijd text, p_voor int, p_tegen int, p_goals jsonb, p_kaarten jsonb default null, p_tegen_h1 int default null)`, met `revoke ... from public, anon, authenticated` en `grant ... to authenticated` op de nieuwe signatuur. Anders bestaan er twee overloads en wordt de aanroep dubbelzinnig. Neem de bestaande functie ongewijzigd over en voeg toe: per doelpunt `helft`, `periode`, `assist_periode` uit het json-object lezen en opslaan; per kaart `helft`; `p_tegen_h1` opslaan.
- Controles in de functie: `helft` is 1 of 2 of leeg; `periode` en `assist_periode` alleen met een helft, en passend bij die helft (helft 1 geeft 0 of 1, helft 2 geeft 1 of 2); `p_tegen_h1` hoogstens `p_tegen`; `assist_periode` alleen als er een assist is. Foutmeldingen in het Nederlands, zoals de bestaande.
- Ruststand is afgeleid, niet opgeslagen: ODC = aantal doelpunten met `helft = 1`, tegenstander = `tegen_h1`. Alleen als alle doelpunten een helft hebben en `tegen_h1` bekend is, bestaat er een ruststand; anders is hij onbekend (geen punten voor dat onderdeel bij ODCorito later).

App:
- `loadCore`/`applyCratesAndResults`: de nieuwe kolommen mee-selecteren; per wedstrijd `w.tegenH1`, per doelpunt `helft`, `periode`, `assistPeriode`, per kaart `helft`; en `w.rust = { voor, tegen } | null` volgens de regel hierboven. Een kleine hulpfunctie `ruststand(w)` in `stats.js` met test.
- `openResultSheet`: in plaats van één eindstand en één reeks doelpunten twee panelen, "1e helft" en "2e helft". Per paneel: velden ODC en tegenstander (aantal doelpunten in die helft), daaronder de doelpuntrijen (`goalRows`, met scorer en assist) en de kaarten van die helft. De eindstand is de som en wordt alleen getoond (geen apart invoerveld). `saveResult` voegt de twee panelen samen tot dezelfde `p_goals` (nu met `helft`), `p_kaarten` (met `helft`) en `p_tegen_h1`; bestaande controles (scorer verplicht, geen assist bij eigen doelpunt, scorer is niet de assist, hoogstens 2 gele en 1 rode per speler over beide helften) blijven bestaan en gelden over de hele wedstrijd. De herstelactie `prev` in `saveResult` moet de nieuwe velden ook meesturen.
- Weergave: op breed scherm staan de panelen naast elkaar, op mobiel (onder ongeveer 700 px) zijn het tabs "1e helft" en "2e helft". Gebruik de bestaande `.tabs`-stijl (de `tabSwipe` negeert `.tabs` al). Controleer de breedte van `dialog#sheet` in de desktoplayout (`styles.css` rond regel 152); maak hem breed genoeg voor twee kolommen.
- **Automatisch door naar de 2e helft (alleen mobiel):** zodra in de 1e helft elk doelpunt van ODC een scorer heeft, springt het scherm na 1,5 seconde naar de tab "2e helft". Elke aanraking of focus in het paneel annuleert de sprong (zodat de staf nog een assist of kaart kan invullen), en er is nooit een sprong terug. Bij 0 ODC-doelpunten in de 1e helft springt hij niet vanzelf: daar staat altijd ook een knop "Naar 2e helft".
- Wedstrijdkaart (`pages.js`): toon "Rust 1-0" bij de uitslag als `w.rust` bekend is.
- Tests: `tests/db.test.mjs` voor de nieuwe velden, de combinaties helft/periode, `tegen_h1` te groot, een uitslag zonder helften (moet blijven werken), en een speler zonder rechten (geweigerd). `tests/stats.test.mjs` voor `ruststand`.

### Fase 3: wisselbeurt per doelpunt en assist, waar het nodig is

Regels:
- Voor elke speler en helft: kandidaten = de wisselbeurten van die helft (`PERIODES_IN_HELFT`) waarin de speler volgens de definitieve opstelling (`state.lu.team[w.id].periodes`, via `periodAt`) op een plek staat; de linie van die plek komt uit de tabel in sectie 1.
- Heeft de speler in de kandidaten precies één verschillende linie: geen keuze nodig, de linie staat vast.
- Heeft hij in de kandidaten twee verschillende linies: de staf kiest de wisselbeurt (twee knoppen of een select met de twee wisselbeurten, met de linie erbij, bijvoorbeeld "Wissel 1, Aanval"). Er is geen standaardkeuze: opslaan kan pas als de keuze is gemaakt. Dit geldt per doelpunt (voor de scorer) en per assist (voor de assistgever), want die kunnen een andere linie hebben.
- Staat de speler in geen enkele kandidaat-wisselbeurt in het veld, of is er geen definitieve opstelling: geen keuzeveld; de linie is dan onbekend ("linie ontbreekt") en dat wordt in fase 4 met de Fantasy-tab opgelost.
- Bij een kaart is nooit een keuze nodig. Gastplekken en eigen doelpunten van de tegenstander krijgen geen linie.

Bouwen:
1. `stats.js`: `LINIE_VAN_PLEK` (K → K; LA, CVL, CVR, RA → V; ML, MC, MR → M; LB, SP, RB → A) en een zuivere functie `liniesVanSpeler(w, lineupPeriodes, key, helft)` die teruggeeft: `{ opties: [{ periode, linie }], keuze: false | true }`. En een functie `linieVanDoelpunt(w, lineup, goal)` die de linie teruggeeft op basis van `goal.periode` of, als die leeg is, de enige mogelijke linie, of `null`.
2. `goalRows`: toon naast scorer en assist een keuzeveld voor de wisselbeurt zodra `keuze` waar is (en alleen dan). Het veld ververst bij een andere scorer of assistgever.
3. `saveResult`: blokkeer opslaan als er een keuze open staat, en stuur `periode` en `assist_periode` mee.
4. Tests in `tests/stats.test.mjs`: één linie, twee linies in één helft, op de bank in één van de twee wisselbeurten, geen opstelling, gastplek, eigen doelpunt, een speler die Begin in Verdediging en Wissel 1 in Aanval staat (1e helft: keuze; 2e helft: geen keuze als hij in Wissel 1 en 2 allebei in Aanval staat).

### Fase 4: één knop met tabs, Fantasy en ODCorito

Doel: de staf kan, los van de echte registratie, vastleggen wat voor Fantasy en ODCorito moet gelden als de echte wedstrijd afwijkt van de opstelling (gemiste wissel, eerder weg, blessure).

Ontwerp (besloten; een volledige vervanglijst per wedstrijd, geen losse delta's):
- Standaard staat er niets opgeslagen en wordt alles afgeleid uit de gewone registratie plus de opstelling (functie `spelActies(w, lineup)` in `stats.js`: lijst van doelpunten, assists en kaarten met speler en linie; kaarten zonder linie).
- Slaat de staf iets op in de Fantasy- of ODCorito-tab, dan geldt voor die wedstrijd de opgeslagen lijst in plaats van de afgeleide lijst (voor beide spellen). De scorer van een doelpunt is één gegeven voor beide tabs. De gewone registratie blijft ongemoeid.
- "Terug naar gewone registratie" verwijdert de opgeslagen lijst.

Database, migratie `20261215000200_spel_correcties.sql`:
- Tabel `spel_correcties (wedstrijd_id text primary key references match_results(wedstrijd_id) on delete cascade, updated_by uuid references members(id) on delete set null, updated_at timestamptz not null default now())`.
- Tabel `spel_acties (wedstrijd_id text not null references spel_correcties(wedstrijd_id) on delete cascade, nr int not null check (nr between 1 and 60), soort text not null check (soort in ('doelpunt', 'assist', 'kaart')), member_id uuid not null references members(id) on delete cascade, linie text check (linie in ('K', 'V', 'M', 'A')), helft smallint check (helft in (1, 2)), doel_nr int, kleur text check (kleur in ('geel', 'rood')), primary key (wedstrijd_id, nr))`. `doel_nr` koppelt een assist aan het doelpunt waar hij bij hoort.
- RLS aan op beide; alleen lezen voor leden (`is_member()`), zoals `match_cards_read`. Geen rechtstreeks schrijven.
- `set_spel_correctie(p_wedstrijd text, p_acties jsonb) returns void` met `require_editor()`, `security definer`, `set search_path = public, pg_temp`: de wedstrijd moet een uitslag hebben; alleen spelers en spelercoaches (geen gast, coach of trainer) en niet gearchiveerd; doelpunt en assist hebben een linie, een kaart niet; een kaart heeft een kleur; een assist verwijst naar een bestaand doelpunt in dezelfde lijst en is niet dezelfde speler; hoogstens 60 rijen. Vervangt de oude lijst in één keer en zet `updated_by`/`updated_at`. Schrijft een regel in `audit_log` (`action = 'spel_correctie'`, met de wedstrijd).
- `clear_spel_correctie(p_wedstrijd text)` verwijdert de lijst, ook met `require_editor()` en een auditregel.
- `revoke execute … from public, anon, authenticated` en `grant execute … to authenticated` op beide functies, volgens het bestaande patroon.
- Let op: een wijziging van de gewone uitslag nummert de doelpunten opnieuw. Een opgeslagen lijst past dan mogelijk niet meer. Daarom: bestaat er een lijst en slaat de staf de gewone uitslag op, dan toont het uitslagscherm vooraf een melding "Fantasy en ODCorito zijn handmatig aangepast voor deze wedstrijd; controleer ze na het opslaan." Er wordt niets vanzelf gewist.

App:
- Knop "Fantasy en ODCorito" onder de twee helften in het uitslagscherm (alleen actief als de uitslag is opgeslagen, anders uitgegrijsd met uitleg) en op de wedstrijdkaart naast "Uitslag wijzigen" voor de staf (`pages.js` rond 230). De knop opent een scherm (zelfde `#sheet`, met terugknop) met twee tabs:
  - **Fantasy:** alle rijen (doelpunt, assist, kaart). Per rij: soort, speler (alle spelers en spelercoaches), linie (K, V, M, A; niet bij een kaart), helft. Rijen toevoegen en weghalen. Een rij waarvan de linie ontbreekt staat rood met "linie ontbreekt" en telt pas mee zodra de linie is ingevuld. Rijen die afwijken van de gewone registratie krijgen een badge "aangepast"; bovenaan staat of de lijst gelijk is aan de gewone registratie of handmatig is aangepast (met wie en wanneer).
  - **ODCorito:** alleen de doelpunt-rijen: per doelpunt de scorer en de linie. Dezelfde lijst, dezelfde opslagknop; ODCorito kijkt dus naar dezelfde scorer als Fantasy.
- Knoppen: "Opslaan" (roept `set_spel_correctie`) en "Terug naar gewone registratie" (roept `clear_spel_correctie`, met bevestiging).
- Laden: `spel_correcties` en `spel_acties` in `loadCore`; in het geheugen per wedstrijd `w.spel = { aangepast, door, wanneer, acties } | null`.
- Tests: `tests/db.test.mjs` voor rechten (speler kan niet schrijven, staf wel; direct inserten geweigerd), gast of trainer als speler geweigerd, assist zonder bestaand doelpunt geweigerd, vervangen en wissen, verwijderen van de uitslag wist de lijst mee. `tests/stats.test.mjs` voor `spelActies` (afgeleid, en met een opgeslagen lijst die voorrang krijgt, plus rijen met ontbrekende linie).

## 5. Niet in dit plan

- De spellen zelf (spelers kiezen, deadline, punten, klassement) en de Fantasy-puntentabel.
- Minuutregistratie en `w.wissels` (blijft zoals het is).
- Omzetten van oude wedstrijden naar helften.
- Een besluit of Fantasy-wijzigingen per wedstrijd of per actie gelden voor de linie: dit plan kiest per rij (elke rij heeft een eigen linie).

## 6. Controle voor Rob per fase

1. Fase 1: opstellingsscherm toont drie wisselbeurten; een bestaande opstelling met een gevulde Wissel 3 wordt na de migratie zonder die periode getoond.
2. Fase 2: uitslag invullen in twee helften (mobiel en desktop); de ruststand verschijnt op de wedstrijdkaart; automatisch doorspringen op mobiel werkt en laat zich onderbreken; een oude uitslag blijft zichtbaar.
3. Fase 3: een speler met twee linies in één helft geeft de wisselbeurtkeuze, een speler met één linie niet.
4. Fase 4: een correctie opslaan verandert de gewone uitslag, boetes en statistieken niet; "aangepast" is zichtbaar; terugzetten werkt.

## 7. Risico's

- Een fout in de nieuwe `set_match_result` raakt de kern van de app (uitslagen, kaarten en boetes). Daarom: eerst dev en tests, en live pas na akkoord.
- De migratie in fase 2 verwijdert de oude functie-signatuur; een nog openstaande oude app-versie in de cache kan een mislukte aanroep geven tot de service worker is ververst (cache ophogen).
- De wisselbeurtkeuze hangt af van een correcte definitieve opstelling; zonder opstelling blijft de linie onbekend, en dat valt op in de Fantasy-tab.
- Dev en live zijn losse kopieën; draai na het overzetten een `diff` tussen `app/dev/` en `app/` om te zien dat alleen de bedoelde verschillen (config en dev-badge) overblijven.
