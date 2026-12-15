# Bouwplan 2: ODCorito (voorspelspel), eigen pagina in de Kantine, homepagewidgets en kantinebalk

Opgesteld 2026-12-15 voor een nieuwe bouwsessie. Besluiten komen van Rob; de achtergrond staat in de Obsidian-vault (`01-projects/odc-app`: `prive-odc-app-scorito`, `-functies-gepland`, `-beslissingen`). Lees eerst `docs/bouwplan-wedstrijdregistratie.md`: dit plan bouwt erop voort en gebruikt dezelfde werkwijze (sectie 3 daar: eerst `app/dev/`, daarna live na akkoord, cache ophogen, deploy controleren).

ODCorito staat los van Fantasy: eigen tabellen, eigen punten, eigen klassement. De Fantasy-spelregels (spelers kiezen, aanvoerders) horen er niet bij.

## 1. Wat Rob heeft besloten

- Naam: ODCorito. Alleen wedstrijden van ODC O23-3. Iedereen in de app doet mee (alle rollen met een account, dus ook coach en trainer).
- Eén competitie, geen regel voor belangenconflict (gentlemen's agreement).
- Per wedstrijd voorspel je: de einduitslag, de ruststand en drie topscorers (drie verschillende spelers).
- Puntentelling (vast):
  - Einduitslag: exact 20, juiste winnaar 10, juist gelijkspel 12, fout 0.
  - Ruststand: exact 10, juiste winnaar 5, juist gelijkspel 6, fout 0.
  - Topscorers: per doelpunt van een gekozen speler, naar de linie in de wisselbeurt van dat doelpunt: aanvaller 4, middenvelder 7, verdediger 12, keeper 16. Geen maximum per speler; elk doelpunt telt opnieuw.
  - Totaal per wedstrijd = einduitslag + ruststand + topscorers. Geen bonus voor doelsaldo.
- Pagina: een eigen pagina in de Kantine (subnavigatie van de Kantine, naast Boetepot, Kratjes enzovoort).
- Homepage: twee widgets die in de tweede en derde rij passen, dus in de vormen `hoog` (de twee lange vakken naast elkaar) en `klein` (de vier kleine vakken). De twee onderwerpen: **stand bekijken** en **voorspellingen weergeven**. Beide moeten in `hoog` en in `klein` bestaan.
- Kantine-overzicht: een balk (breed paneel) die de hoofdinfo voor de ingelogde gebruiker laat zien.

## 2. Voorstellen uit de notities die dit plan overneemt (Rob bevestigt bij de eerste keuring)

Deze punten stonden in de vault als voorstel of als open punt. Ze zijn hier ingevuld zodat er gebouwd kan worden; zeg tegen Rob dat ze er zo in zitten.

- **Deadline = aftrap.** Voorspellen en wijzigen kan tot de aftrap (`matches.datum` + `matches.tijd`, tijdzone Europe/Amsterdam). Is de aftraptijd nog niet bekend (`tijd` leeg), dan kan er nog niet worden voorspeld. Wordt de aftraptijd gewijzigd, dan geldt de nieuwe tijd.
- **Zichtbaarheid.** Voor de aftrap ziet iedereen alleen de eigen voorspelling. Vanaf de aftrap zijn alle voorspellingen van die wedstrijd zichtbaar. Dit wordt afgedwongen in de database, niet alleen in de app.
- **Topscorer kiezen:** alle actieve spelers en spelercoaches, ook wie afwezig is of niet speelt (dan 0 punten). Coach, trainer en gastplekken niet (net als bij Fantasy). Eigen doelpunten van de tegenstander tellen niet.
- **Wedstrijd gaat niet door (afgelast):** de voorspellingen vervallen, er worden geen punten gegeven en de wedstrijd telt niet mee. Wordt hij verplaatst (andere datum), dan blijven de voorspellingen staan.
- **Ruststand ontbreekt bij de uitslag:** het onderdeel ruststand geeft 0 punten; einduitslag en topscorers tellen wel. (De staf ziet in de uitslag direct of de helften zijn ingevuld.)
- **Linie van een doelpunt onbekend** (speler stond niet in de opstelling en de staf heeft geen correctie gemaakt): dat doelpunt geeft 0 punten tot de staf de linie invult in de ODCorito-tab. De punten worden dan vanzelf herberekend.
- **Klassement:** één seizoensklassement op totaalpunten; bij gelijke punten dezelfde positie (gebruik `S.ranking` uit `stats.js`). Alleen wie minstens één voorspelling heeft gedaan, staat erin. Extra: aantal perfecte einduitslagen per deelnemer.
- **Nieuw seizoen:** voorspellingen hangen aan wedstrijden en verdwijnen bij `season_reset` mee (alles van het seizoen gaat naar 0). Rob wilde "historische voorspellingen behouden"; dit plan leest dat als "binnen het seizoen". Wil hij een archief over seizoenen, dan is dat een aparte opdracht.
- **Geen meldingen** (de app heeft bewust geen pushmeldingen, besluit §16).

## 3. Afhankelijkheid van bouwplan 1

ODCorito heeft uit `docs/bouwplan-wedstrijdregistratie.md` nodig:
- fase 2: de ruststand per wedstrijd (`ruststand(w)`, `w.rust`);
- fase 3 en 4: de linie per doelpunt, via `spelActies(w, lineup)` in `stats.js`. Die geeft per doelpunt de speler en de linie (K, V, M, A), uit de opgeslagen Fantasy/ODCorito-correctie als die bestaat, anders afgeleid uit de opstelling.

Bouw dit plan dus pas **na** fase 4 van plan 1 (of in elk geval na fase 2 en 3, met de aanname dat `spelActies` dan bestaat). Onderdeel A hieronder kan wel eerder, want dat gebruikt alleen wedstrijdprogramma en aftrap.

## 4. Hoe de code er nu uitziet (gecontroleerd 2026-12-15)

| Onderdeel | Plek |
|---|---|
| Secties en subnavigatie | `app/dev/pages.js`: `SECTIONS` (regel 17 tot 32); de pagina's van de Kantine staan in `SECTIONS.kantine.pages`. Een derde element `DEMO` maakt een pagina admin-only en grijs met "komt eraan" voor de rest (zie regel 16 en 79) |
| Kantine-overzicht | `pages.js`: `hubKantine` (regel 603 tot 626), opgebouwd uit `panel({ href, title, red, wide, body, more })`; een `wide` paneel beslaat de volle breedte; `demoPanel` voor demo |
| Routes | `pages.js`: `sectionRoute` (rond 1152 tot 1174, `case 'kantine'`, `case 'darts'` enzovoort) en `NAV_OF` (rond 1181) |
| Homepagevakken | `pages.js`: `SLOTS = ['groot', 'hoog', 'hoog', 'klein', 'klein', 'klein', 'klein']` (regel 1099), `WIDGETS` (regel 1102 en verder; een entry heeft `title, hub, href?, red?, sizes, desc, render(c, size)`, `render` geeft `mini(label, value, sub)` voor klein, html voor hoog, en `null` voor "Nog leeg"), `resolveHome`, `widgetChoices` (de keuzelijst groepeert per `hub`) |
| Statistiekfuncties | `app/dev/stats.js` (zuivere functies, getest in `tests/stats.test.mjs`): `ranking`, `finePot`, `crateOrder`, `played`, `standings` |
| Gegevens in de app | `app/dev/app.js`: `loadCore` haalt alle tabellen binnen en de `apply…`-functies zetten ze in `state.demo` (= `c.D`) |
| Database | patroon in `20261208000700_motm.sql` en `20261207000800_kratjes_uitslag.sql`: tabel met RLS (alleen lezen voor leden), schrijven via `security definer`-functies met `my_member_id()` of `require_editor()`. Hulpfuncties in `20261207000000_basis.sql`: `my_member_id()`, `is_member()` |
| Nieuw seizoen | `season_reset` (`20261208000500_nieuw_seizoen.sql`) verwijdert alle wedstrijden; tabellen met een verwijzing naar `matches` met `on delete cascade` gaan vanzelf mee |

## 5. Bouwvolgorde

Fasen A tot en met D; na elke fase tests groen, dev gecontroleerd, Rob kijkt. Bouw eerst alles achter het demo-mechanisme (zie fase D) zodat het team half-af werk niet ziet.

### Fase A: database en voorspellen

Migratie `supabase/migrations/20261215000300_odcorito.sql`:
- Tabel `odc_voorspellingen`:
  `member_id uuid not null references members(id) on delete cascade`, `wedstrijd_id text not null references matches(id) on delete cascade`, `voor int not null check (voor between 0 and 30)`, `tegen int not null check (tegen between 0 and 30)`, `rust_voor int not null check (rust_voor between 0 and 30)`, `rust_tegen int not null check (rust_tegen between 0 and 30)`, `top1 uuid not null references members(id) on delete cascade`, `top2 …`, `top3 …`, `updated_at timestamptz not null default now()`, `primary key (member_id, wedstrijd_id)`. Checks: `rust_voor <= voor`, `rust_tegen <= tegen`, en de drie topscorers zijn verschillend.
- Functie `odc_aftrap(p_wedstrijd text) returns timestamptz` (`stable`, `security definer`): `(datum + tijd) at time zone 'Europe/Amsterdam'`, of `null` als `tijd` leeg is of de wedstrijd niet bestaat.
- RLS aan. Leespolicy: `is_member() and (member_id = my_member_id() or (odc_aftrap(wedstrijd_id) is not null and now() >= odc_aftrap(wedstrijd_id)))`. Geen insert/update/delete-rechten voor `authenticated`.
- `set_odc_voorspelling(p_wedstrijd text, p_voor int, p_tegen int, p_rust_voor int, p_rust_tegen int, p_top uuid[]) returns void`, `security definer`, `set search_path = public, pg_temp`, met `my_member_id()` (iedereen met een account). Controles, met Nederlandse foutmeldingen zoals de bestaande functies: wedstrijd bestaat, niet afgelast en heeft nog geen uitslag (`match_results`); `odc_aftrap` is niet leeg en `now() < odc_aftrap`; scores in bereik; ruststand niet hoger dan einduitslag; precies drie verschillende topscorers, elk een actieve member met rol `speler` of `spelercoach`. Upsert op `(member_id, wedstrijd_id)`.
- `clear_odc_voorspelling(p_wedstrijd text) returns void` met dezelfde deadline-controle.
- `revoke execute … from public, anon, authenticated` en `grant execute … to authenticated` op beide functies, volgens het bestaande patroon.
- `season_reset` hoeft niet te veranderen (cascade); voeg wel een test toe die dat bewijst.

App (`app/dev/`):
- `loadCore`: `sb.from('odc_voorspellingen').select(...)` mee-laden; in het geheugen `c.D.odc` of per wedstrijd `w.voorspellingen = { [memberKey]: {...} }` en `c.mijnVoorspelling(w)`.
- Pagina `pageOdcorito(c, deel)` in `pages.js` met drie delen (gebruik de bestaande `chips(...)`-balk): **Voorspellen** (komende wedstrijden van ODC met aftraptijd, per wedstrijd een kaart met het formulier), **Stand** (klassement) en **Wedstrijden** (afgelopen wedstrijden met de voorspellingen van iedereen en de behaalde punten).
- Formulier per wedstrijd: einduitslag (ODC en tegenstander), ruststand (idem), drie topscorers (keuzelijsten met spelers en spelercoaches, een speler maar één keer), opslaan en verwijderen. Toon de deadline ("nog 2 dagen, 3 uur"). Na de aftrap: vergrendeld, met de tekst dat voorspellingen nu zichtbaar zijn. Valideer in de app dezelfde regels als de database. Gebruik `esc()` op alle uitvoer, `data-action`-handlers, `busy()`/`must()` zoals de bestaande formulieren.
- Tests in `tests/db.test.mjs`: voorspellen vóór de deadline lukt; na de deadline, bij een afgelaste wedstrijd en bij een wedstrijd met uitslag niet; voor de deadline kan een ander geen voorspelling lezen, na de deadline wel; twee gelijke topscorers, een gast of trainer als topscorer en ruststand hoger dan einduitslag worden geweigerd; direct inserten geweigerd; `season_reset` wist de voorspellingen.

### Fase B: punten en klassement

Alles in `stats.js` als zuivere functies (de app rekent al zo; klassement on-the-fly, geen opgeslagen punten). Tests in `tests/stats.test.mjs`.
- Constanten: `ODC_EIND = { exact: 20, winnaar: 10, gelijk: 12 }`, `ODC_RUST = { exact: 10, winnaar: 5, gelijk: 6 }`, `ODC_TOP = { A: 4, M: 7, V: 12, K: 16 }`.
- `uitkomstPunten(voorspeld, werkelijk, tabel)`: exact gelijk is `exact`; anders beide gelijkspel is `gelijk`; anders dezelfde winnaar (teken van voor min tegen) is `winnaar`; anders 0. Een ontbrekende ruststand geeft 0.
- `topPunten(w, lineup, topKeys)`: via `spelActies(w, lineup)` (plan 1) elk doelpunt van een van de drie gekozen spelers, met de linie van dat doelpunt; onbekende linie is 0; eigen doelpunten van de tegenstander en gastplekken tellen niet.
- `odcoritoPunten(w, voorspelling, lineup)` geeft `{ eind, rust, top, totaal }`. Alleen wedstrijden met uitslag en niet afgelast tellen; wie niet voorspelde krijgt voor die wedstrijd niets.
- `odcoritoStand(D)` geeft per deelnemer `{ key, n: totaal, rank, perfect }` met `ranking` voor de gelijke posities.
- Testgevallen met uitgewerkte voorbeelden: exact 2-1 (20), 3-0 bij 2-1 (10), 1-1 bij 0-0 (12), ruststand ontbreekt (0), één speler met twee doelpunten in verschillende linies (4 plus 12), geen maximum per speler, onbekende linie (0), eigen doelpunt tegenstander (0), afgelast (telt niet), gelijke punten (zelfde positie).

### Fase C: Kantine-pagina, kantinebalk en subnavigatie

- `SECTIONS.kantine.pages` krijgt `['odcorito', 'ODCorito', DEMO]` (laatste element weg bij de livegang), en de `desc` van de Kantine krijgt "ODCorito" erbij.
- `sectionRoute`: `case 'odcorito': return one(pageOdcorito(c, b ?? ''));` en `NAV_OF.odcorito = 'kantine'`.
- **Kantinebalk** bovenaan `hubKantine`: een `panel({ href: 'odcorito', title: 'ODCorito', wide: true, more: ..., body })`. Inhoud voor de ingelogde gebruiker, met `kpis(..., 3)`: jouw plek (bijvoorbeeld "3e"), jouw punten, en de status van de volgende wedstrijd. Voorrangsregels voor de status: (1) is er een komende wedstrijd met aftraptijd waarvoor je nog niet voorspelde: rood "Nog niet voorspeld", met tegenstander en hoe lang je nog hebt; (2) heb je voorspeld: "Jouw voorspelling 2-1" met tegenstander; (3) is er geen komende wedstrijd: de punten van de laatste wedstrijd ("+34 tegen X"). Bij een voorspelling die nog open staat en de deadline binnen 24 uur: het paneel krijgt `red: true`. Het hele paneel is een link naar de ODCorito-pagina, naar het deel Voorspellen als er iets in te vullen valt en anders naar Stand. Voor niet-admins tijdens de demo: `demoPanel` ("komt eraan").
- Controleer in de desktoplayout (zijbalk, twee kolommen) dat de balk de volle breedte krijgt: `.panel.wide { grid-column: 1 / -1; }` (`styles.css` rond 508).

### Fase D: homepagewidgets en livegang

Twee nieuwe entries in `WIDGETS` (`pages.js`), beide `hub: 'kantine'`, `href: 'odcorito'`, `sizes: ['hoog', 'klein']`:
- `odcorito_stand` (titel "ODCorito stand", desc "Het klassement; jouw plek gemarkeerd"). Hoog: de eerste 6 uit `odcoritoStand` als `listRows(rankLi...)` met de eigen regel gemarkeerd (`class="hl"`), en staat de gebruiker er niet tussen, een extra regel "Jij: 9e, 42 punten". Klein: `mini('ODCorito', '3e', '42 punten')`. Geen deelnemers: `null` ("Nog leeg").
- `odcorito_voorspelling` (titel "ODCorito voorspelling", desc "Jouw voorspelling voor de volgende wedstrijd"). Hoog: tegenstander en aftrap, jouw uitslag, ruststand en topscorers, of "Nog niet voorspeld" met de deadline; staat de aftrap in het verleden en is de wedstrijd gespeeld, dan de behaalde punten. Klein: `mini('Voorspelling', '2-1', 'tegen X')`, of `mini('ODCorito', 'Invullen', 'nog 2 dagen')`, of bij niets `null`. Dit is een interpretatie van "voorspellingen weergeven": de eigen voorspellingen. Zeg dat tegen Rob; weergave van wat het hele team voorspelde na de aftrap zit in de pagina (deel Wedstrijden), niet in de widget.
- `DEFAULT_HOME` blijft ongewijzigd (niemand krijgt de widget zonder te kiezen). Tijdens de demo: de keuzelijst (`widgetChoices`) toont de twee ODCorito-widgets alleen aan admins; voeg daarvoor een vlag `adminOnly` toe naast `editOnly` in `resolveHome` en `widgetChoices`, en haal die weg bij de livegang. Een opgeslagen keuze van iemand die later geen admin meer is, valt dan vanzelf terug via `resolveHome`.
- Livegang (alleen na akkoord van Rob): demo-vlag weg, `adminOnly` weg, dezelfde code naar `app/`, migratie `20261215000300_odcorito.sql` op de live-database, cache in `app/sw.js` ophogen, controleren dat de workflow "Deploy PWA" slaagde.

## 6. Niet in dit plan

- De puntentabel en spelregels van Fantasy, en de registratie zelf (staat in plan 1).
- Een archief van voorspellingen over seizoenen heen, meldingen, en rondewinsten.
- Statistieken over voorspellers buiten het klassement en het aantal perfecte einduitslagen.

## 7. Controle voor Rob per fase

1. A: voorspellen werkt tot de aftrap; een tweede account ziet de voorspelling van een ander pas na de aftrap; na de aftrap is het formulier dicht.
2. B: een gespeelde testwedstrijd geeft de verwachte punten volgens de tabel (reken twee voorbeelden na met Rob).
3. C: de balk in de Kantine toont de juiste status; de ODCorito-pagina staat in de Kantine-balk bovenaan.
4. D: beide widgets bestaan in een hoog en een klein vak, zijn te kiezen via het pijltje op het vak, en tonen jouw gegevens.

## 8. Risico's

- De punten van topscorers hangen af van de linie per doelpunt (plan 1). Is de opstelling niet definitief gemaakt, dan is de linie onbekend en geven die doelpunten 0 punten tot de staf corrigeert. Dat moet Rob weten.
- De deadline staat in de database op de aftraptijd van de wedstrijd; een fout in tijdzone of een lege `tijd` blokkeert voorspellen. Test dit met een wedstrijd rond middernacht en een zomertijd/wintertijd-datum.
- Voorspellingen van anderen mogen voor de aftrap nergens zichtbaar zijn (ook niet via de widgets of de lijst met deelnemers); de leespolicy is daarvoor de bron, controleer met een tweede account.
- Het klassement wordt in de browser berekend uit alles wat is geladen; bij een groot seizoen is dat klein (één team), maar houd `odcoritoStand` zuiver en getest zodat het later kan verhuizen.
- Dev en live zijn losse kopieën: draai na het overzetten een `diff` tussen `app/dev/` en `app/`.
