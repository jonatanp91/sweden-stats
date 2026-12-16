# Beslutslogg

Korta anteckningar om arkitektur- och designbeslut. Nyaste sist. Format: kontext → beslut → konsekvens.

## B-001 Astro + React-öar, statisk sajt (2026-11-22)

Sajten ska vara snabb, billig att publicera (GitHub Pages/Netlify) och lätt att bygga ut sida för sida.
**Beslut:** Astro (statisk build) med React endast för interaktiva diagram (`client:visible`).
**Konsekvens:** Ingen server behövs. All data måste finnas vid build-tid.

## B-002 Data hämtas med skript och checkas in som JSON (2026-11-22)

Live-anrop från webbläsaren gör sajten beroende av att API:erna svarar och tillåter CORS, och ger ingen historik.
**Beslut:** Hämtningsskript (`npm run fetch:data`) skriver validerad JSON till `src/data/datasets/`, som checkas in.
**Konsekvens:** Varje dataändring syns i git-diffen. Uppdatering kräver att skripten körs (senare: schemalagt i CI).

## B-003 Endast primärkällor; Ekonomifakta/Naturskyddsföreningen som referens (2026-11-22)

Ekonomifakta och Naturskyddsföreningen är intresseorganisationer och saknar öppna API:er.
**Beslut:** De listas som `kind: 'referens'` i `src/data/sources.ts`; siffror hämtas alltid från myndighetskällan.

## B-004 Normalisera Windows-drive-bokstaven (2026-11-22)

Om terminalen startar i `c:\…` (liten bokstav, vanligt i VS Code) laddar Vite moduler under både `c:` och `C:`.
Symptom: `astro build` lyckas men sidorna saknar alla `<link rel="stylesheet">` (ostylad sajt), och Vitest kraschar
med "Cannot read properties of undefined (reading 'config')". `process.chdir()` hjälper inte – Windows behåller
skiftläget.
**Beslut:** npm-skripten kör `astro`/`vitest` via `scripts/run.mjs`, som startar CLI:t i en barnprocess med
`cwd` normaliserad till versal. `astro.config.mjs` och `vitest.config.ts` sätter dessutom `root` normaliserat som
extra skydd.
**Konsekvens:** Använd `npm run …`, inte `npx astro …` direkt.

## B-005 Validerad färgpalett, max 8 serier (2026-11-22)

**Beslut:** Diagramfärgerna är en fast, färgblindhetsvaliderad kategorisk palett (8 färger, separata steg för
ljust/mörkt läge) i `src/styles/global.css`. Serier tilldelas färg i fast ordning efter position. Fler än 8
kategorier slås ihop ("Övrigt") i hämtningsskriptet.
**Konsekvens:** Exempel: utsläppssektorerna avfall + lösningsmedel → "Övrigt".

## B-006 Kategorisidor på rotnivå (2026-11-22)

**Beslut:** Kategorier ligger på `/<slug>/` (t.ex. `/befolkning/`). `getStaticPaths` stoppar bygget om en slug
krockar med en befintlig sida (`om`, `404`).

## B-007 Stora dataset som årsfiler i public/data (2026-11-24)

Kommundata (290 kommuner × 17 år × 12 mått) och Sankey-flöden skulle bli flera MB om de skickades som props till
React-öarna och bäddades in i HTML:en.
**Beslut:** De nya datasettyperna `regional` och `flow` har metadata i `src/data/datasets/` men värdena i
`public/data/<id>/<år>.json`, som ön hämtar när användaren väljer år.
**Konsekvens:** Sidan laddar bara valt år (~30–80 kB). Värdefilerna valideras när de skrivs, inte vid build.

## B-008 Kommungränser från SCB:s RegSO (2026-11-24)

SCB:s öppna WFS saknar ett kommunlager; Lantmäteriets geodata kräver inloggning.
**Beslut:** Hämta `stat:RegSO_2025` (CC0), slå ihop områdena per `kommunkod` med mapshaper och förenkla till 3 %
(~470 kB). Hämtaren kontrollerar att exakt 290 kommuner med koder enligt SCB:s kommunlista finns.

## B-009 Sankey: fördelning av kostnader och färg efter roll (2026-11-24)

Resultaträkningen har kostnaderna som en klump; driftredovisningen har dem per verksamhet men innehåller interna
poster och summerar inte till resultaträkningen.
**Beslut:** Resultaträkningen styr totalen; kostnaderna fördelas efter verksamhetsområdenas *andel* av
bruttokostnaden. Avskrivningar, statsbidrag/utjämning och extraordinära poster härleds ur delsummorna så att
flödet balanserar exakt. Överskott/underskott och nettoavgift till utjämningssystemet blir egna noder.
Om intäktsuppdelningen (TAB4201) överstiger resultaträkningens intäkter (främst Gotland) skalas den proportionellt
och loggas. Noderna färgas efter roll (intäkt/kostnad/saldo) eftersom varje nod har egen etikett – därför gäller
inte 8-färgsgränsen.

## B-010 Statens budget från Statskontoret, bruttoperspektiv (2026-11-24)

esv.se svarade 404 (även i ägarens webbläsare). Statskontoret publicerar statsbudgetens utfall som öppna data (CC0)
i samma format som ESV tidigare gjorde.
**Beslut:** Statens Sankey bygger på Statskontorets årsutfall. Enligt ägarens val visas skatterna **brutto**: det
som staten för vidare (kommunal inkomstskatt, ålderspensionsavgifter, tullar till EU – avgående poster 1700/1800)
blir en egen utgiftspost i stället för att nettas bort. De 12 största utgiftsområdena senaste året är egna noder,
resten "Övriga". Negativa poster flyttas till motsatt sida; budgetsaldot balanserar flödet.
**Konsekvens:** Totalen (~2,9 biljoner kr 2025) är större än "statens budget" i officiell mening (~1,3 biljoner);
detta förklaras i datasetets noter.

## B-011 Mellansteg, per invånare och nyckeltal i Sankey (2026-11-25)

Ägaren ville ha nyckeltal (som i kartan) och kr per invånare i budgetdiagrammen samt mellansteg (regionen:
hälso- och sjukvård/övrigt; staten: vidareföring/statsbudget → mottagare/utgiftsområden).
**Beslut:** Flödesschemat får gruppnoder (`role: 'group'`, barn med `parent`) som klienten summerar, och årsfilerna
får `population` och `keyFigures` per enhet. Sankey-ritningen ligger i `sankey-shared.ts` och delas med
skattekalkylatorn. Med grupper blir etiketterna tvåradiga och gruppetiketten placeras i luckan mot centrum.
Nyckeltalen räknas av samma funktion (`incomeStatementFigures`) som kartan, så siffrorna alltid stämmer överens.

## B-012 Skuld i procent av BNP – två mått (2026-11-25)

**Beslut:** Visa både statsskulden (Riksgälden) och Maastrichtskulden i % av BNP i samma diagram. Procent av BNP
gör skulden jämförbar över tid; Maastrichtskulden är det officiella måttet (EU 60 %, skuldankaret 35 %) medan
statsskulden är det mest kända. BNP hämtas från TAB121 (har senaste året) och stäms av mot TAB5621.

## B-013 Skattekalkylatorns regler i skriptet, kontrollerade mot Skatteverket (2026-11-25)

Det finns inget API för skattereglerna (grundavdrag, jobbskatteavdrag m.m.), bara webbsidor, lagtext och SKV 433.
**Beslut:** Parametrarna skrivs in per inkomstår i `scripts/datasets/skattekalkyl.ts` med källhänvisning;
formlerna ligger i `src/lib/tax.ts`. Hämtaren jämför beräkningen med Skatteverkets skattetabeller (öppna data) för
alla inkomstskikt upp till 200 000 kr/mån i fyra tabeller och stoppar vid mer än 2 kr/mån i avvikelse.
Kalkylatorns andra steg fördelar kommunens/regionens/statens del proportionellt efter deras senaste budgetutfall.
Skattereduktionerna redovisas som statens kostnad (kommunerna får hela kommunalskatten). Moms ingår inte (ägarens val).
(Visningen av staten ändrades i B-014.)

## B-014 Kalkylatorn visar källorna var för sig, staten brutto (2026-11-27)

Ägaren ville se vad som betalas av bruttolönen respektive arbetsgivaravgifterna (pension och socialförsäkringar
finansieras direkt av arbetsgivaravgiften).
**Beslut:** Kalkylatorns Sankey saknar mittnod. Mottagarna har `from` (källa → belopp): bruttolön → nettolön,
kommun, region, statlig skatt, allmän pensionsavgift, avgifter; arbetsgivaravgifter → ålderspension, socialförsäkringar,
allmän löneavgift och ålderspensionsavgift över taket (staten). Staten visas **brutto** (ägarens val); skattereduktionerna
blir en egen källa, och statens netto visas som nyckeltal. Den allmänna pensionsavgiften (7 %) visas som finansierad av
skattereduktionen för pensionsavgift (skattereduktioner → pension), eftersom den kompenseras fullt; övriga reduktioner
(jobbskatteavdrag, förvärvsinkomst) går till nettolönen. Allmän löneavgift är en skatt till statsbudgeten och fördelas i
steg 2 proportionellt efter utgiftsområden (illustration, ingen öronmärkning).

## B-015 Statiska Sankey-diagram på pekskärmar (2026-11-27)

På telefon fångade ECharts pekgesterna, så sidan och de breda diagrammen var svåra att scrolla.
**Beslut:** När `(hover: none) and (pointer: coarse)` matchar ritas Sankey-diagrammen utan interaktivitet
(`silent`, ingen tooltip) och med `pointer-events: none`, så att gesterna går till sidan och scrollbehållaren.
Etiketterna visar belopp och andel; tabellvyn har alla detaljer.

## B-016 Bredare Sankey-diagram och kartor på datorskärmar (2026-11-27)

Sidans textkolumn är 1120 px, vilket gjorde de stora Sankey-diagrammen trånga på breda skärmar.
**Beslut:** Kort med Sankey eller karta bryter ut ur textkolumnen på skärmar ≥ 1240 px (`.dataset--wide` i
`DatasetCard.astro`, upp till 1760 px, centrerat). Rubriker och text i kortet behåller sin läsbara radlängd.
När diagrammet är minst 1300 px brett ritas etiketterna på en rad i stället för två (`WIDE_PX` i `sankey-shared.ts`).
Linjediagram behåller textkolumnens bredd.

**Återtaget samma dag:** ägaren föredrog den tidigare bredden. Alla kort följer åter textkolumnen (1120 px).
Logiken för etiketter på en rad (`WIDE_PX`) finns kvar men slår inte in vid nuvarande kolumnbredd.

## B-017 Statens diagram visar utbetald kommunalskatt (2026-11-27)

Statens Sankey visade 629 + 355 mdkr till kommuner och regioner 2025, medan deras egna resultaträkningar visar
614 + 349 mdkr. Orsaken: inkomsttitel 1811 är statens utbetalning under året (preliminär, efter prognos för
skatteunderlaget, plus slutavräkning för tidigare år), medan kommunerna bokför årets skatt inklusive prognos för
slutavräkningen – nära titel 1115 (skatten på årets inkomster, 959 mdkr).
**Beslut (ägarens val):** behåll utbetalningen (1811) i statens diagram – det är vad statsbudgeten redovisar – och
förklara skillnaden i noter (staten: med årets belopp för 1811 och 1115; kommun/region: allmän notering) och i
nodernas tooltip.

## B-018 Publicering på GitHub Pages (2026-11-25)

Ägaren vill kunna se sajten från telefonen och varifrån som helst, och accepterar att den blir publik.
**Beslut:** GitHub Pages via Actions (`.github/workflows/deploy.yml`): vid push till `main` körs tester,
typkontroll och build, och `dist/` publiceras. `site` och `base` i `astro.config.mjs` sätts från miljövariablerna
`SITE_URL`/`BASE_PATH` (som arbetsflödet tar från `actions/configure-pages`), så lokalt ligger sajten kvar i roten.
Datan hämtas inte i arbetsflödet – den incheckade datan publiceras som den är.
**Konsekvens:** Adressen blir `https://jonatanp91.github.io/sweden-stats/`. Från ett privat repo kräver Pages en
betald GitHub-plan (annars måste repot göras publikt); sajten är publik oavsett repots synlighet (utom på Enterprise).
Schemalagd datauppdatering är ett senare steg.

## B-019 Mobilanpassning: kompakta Sankey-diagram, tooltips och svep (2026-11-28)

Ägaren upplevde sajten som jobbig på mobil. Mätt i emulerad iPhone 13 (390 px, riktiga pekhändelser): tooltips
hamnade upp till ~200 px utanför skärmen och låg kvar efter scroll; kartan fångade svepet helt (sidan scrollade 0 px);
staplade linjediagram fångade svepet delvis; Sankey-diagrammen var 720–960 px breda i en 332 px scrollruta och
kalkylatorns 1 410 px hög; legenden överlappade ritytan.
**Beslut:**
- Sankey under 720 px (ägarens val: anpassad Sankey, inte stapellista): flödena utan mellansteg, högst 7 noder per sida
  (resten → "Övriga intäkter/kostnader (n)", över-/underskott visas alltid); kalkylatorn bara steg 1 (källa →
  mottagare). Etiketter radbryts till två rader. Upplysning ovanför diagrammet: förenklat, fullständigt på dator,
  allt i tabellen. Tabell och CSV visar alltid alla poster.
- Tooltips: `confine: true`, maxbredd efter skärmen, döljs vid scroll/tryck utanför.
- Linjediagram på pekskärm: ingen `inside`-zoom och `emphasis` avstängt. (Att visa tooltip via `triggerOn: 'click'`
  eller `showTip` prövades men gjorde sidan bredare efter ett tryck i emuleringen – återtaget.)
- Kartan på pekskärm: `roam` av tills "Zooma i kartan"; tryck på kommun hoppar inte direkt till budgeten.
- Legendens radhöjd 30 px, långa namn kortas, diagrammet blir högre på smal skärm när legenden tar många rader.
- Skattesidans ordning (ägarens val): kalkylatorn → staten → regionerna → kommunerna, Sankey först i varje område.
**Konsekvens:** Allt mätt i Chromium-emulering; Safari på riktig iPhone kan bete sig annorlunda.

## B-020 El- och energiavsnitten: källor och perioder (2026-11-29)

Ägaren valde att bygga ut el med produktion och användning, elområden och utlandshandel, elpriser och installerad
effekt samt timdata, och energi med Energimyndighetens energibalans.
**Beslut:**
- Årlig elproduktion hämtas från SCB TAB1010 (1986–) i stället för helårssummor av TAB5644 (2017–). Månadsdiagrammet
  ligger kvar på TAB5644. TAB1010 delar inte värmekraften i förnybar/icke förnybar utan i kraftvärme, industriellt
  mottryck och kondens/gasturbiner.
- Nya periodtyper: `halfyear` ("2014H2", elpriser) och `hour` ("2026-11-20T13:00Z"). Timmar lagras i **UTC** så att
  sommartidsomställningen inte ger luckor eller dubbletter, och visas i svensk tid (`formatPeriod`, `stockholmHour`).
- Sammanslagningar till ≤ 8 serier görs med `groupPeriods()` (`scripts/lib/groups.ts`), som stoppar om grupperna
  inte summerar till källans total. Saknas alla poster i en grupp blir värdet null (saknas), inte 0.
- Hushållens elpriser visas för förbrukarkategorin 5 000–14 999 kWh/år (prisets delar) och som jämförelse mellan
  kategorier. Kategorin under 1 000 kWh utelämnas efter SCB:s varning om missvisande högt pris per kWh.

## B-021 Timdata från eSett, inte Mimer (2026-11-29)

Mimer (Svenska kraftnät) har bara historik; Svenska kraftnät hänvisar till eSett Open Data för produktion från
2025-03-18 och förbrukning från 2023-01-01.
**Beslut:** Timdata hämtas från eSett (`scripts/lib/esett.ts`): de senaste 14 hela dygnen, kvartsvärden summerade
till timmar. Enheten (MWh per kvart) är inte angiven i API:t men verifierad mot Mimer. Enstaka uppenbart felaktiga
kvartar (mer än tre gånger större/mindre än båda grannkvartarna) sorteras bort och listas i noterna – vid första
hämtningen tre stycken, alla i förbrukningen.
**Konsekvens:** Timdatan är en ögonblicksbild från hämtningen; den blir inaktuell tills hämtaren körs igen
(schemalagd datauppdatering är ett senare steg). eSett anger ingen namngiven licens.

## B-022 Energimyndighetens statistikdatabas och certifikatkedjan (2026-11-29)

`pxexternal.energimyndigheten.se` skickar inte GlobalSigns mellancertifikat; Node avbryter då anslutningen.
**Beslut:** Mellancertifikatet (verifierat mot GlobalSign Root R46 i systemets rotlager, SHA-256 i filen) checkas in i
`scripts/certs/` och läggs till med `tls.setDefaultCACertificates()` (`scripts/lib/certs.ts`) när hämtningen startar.
TLS-verifieringen stängs aldrig av. Certifikatet gäller till 2029-06-23 och måste bytas om servern byter utfärdare.

## B-023 Energibalansen som Sankey (2026-11-29)

**Beslut:** `energi-balans` (EN0202_A) visar total tillförsel per energivara (mellansteg Förnybart/Fossilt) till
vänster och slutlig användning per sektor (mellansteg), icke energiändamål och förluster till höger.
- Råolja och petroleumprodukter visas som ett netto (Sverige exporterar raffinerade produkter, så petroleumprodukterna
  är negativa i tillförseln).
- Elen redovisas av Energimyndigheten som import minus export. Negativ el (nettoexport) flyttas till höger sida som
  "Nettoexport av el". Diagrammets summa i mitten blir därför större än den officiella totala tillförseln – förklarat i
  noterna; nyckeltalen visar de officiella totalerna.
- Förluster = total användning − slutlig användning − icke energiändamål (70–75 % är kärnkraftens omvandlingsförluster).
- Statistisk differens får ett nod-id per sida (`diff-in`/`diff-out`), eftersom den byter tecken mellan år.
- Flödesschemat fick `unit: 'TWh'` och `sideLabels` (rubriker för sidorna och saldot); budgetarna använder standardvärdena.
**Inte gjort:** andel förnybar energi enligt EU:s metod finns inte i Energimyndighetens databas och räknas inte fram här.

## B-024 Schemalagd datauppdatering (2026-11-29)

Timdatan (eSett) blir inaktuell om ingen hämtar den, och andra källor uppdateras månads- eller årsvis.
**Beslut:** `.github/workflows/data-update.yml` kör alla hämtare en gång per dygn (06:17 UTC) och kan startas manuellt.
- Filer där bara `fetchedAt` ändrats återställs (`scripts/keep-changed-data.mjs`), så att historiken bara innehåller
  verkliga dataändringar. "Hämtad" under diagrammen betyder därför senaste hämtning som gav ändrad data.
- Tester, typkontroll och bygge körs innan något checkas in. Ändringar checkas in direkt på `main` av
  `github-actions[bot]`, och publiceringen (deploy.yml) startas med `gh workflow run` – en push med `GITHUB_TOKEN`
  startar inte andra arbetsflöden, men `workflow_dispatch` gör det.
- Misslyckas en hämtare (t.ex. en källa som är nere) sparas övrig data, men körningen markeras som misslyckad.
**Konsekvens:** Kräver att arbetsflöden får skriva till repot och att `main` saknar regler som stoppar direkta pushar
från GitHub Actions. GitHub kan stänga av schemalagda arbetsflöden i repon utan aktivitet under 60 dagar.

## B-025 Nätverksfel i den schemalagda uppdateringen är varningar (2026-11-29)

De två första körningarna av "Uppdatera data" blev röda trots att alla källor utom en fungerade: `staten`
(Statskontoret) gick inte att nå. Statskontorets server bryter anslutningen under TLS-handskakningen
(`ECONNRESET`/`UND_ERR_CONNECT_TIMEOUT`) både från GitHub Actions och från Claude Code-molnmiljön, men fungerar från
ägarens dator. Sannolikt spärrar servern trafik från molntjänster eller utländska adresser (inte bekräftat).
**Beslut:** `fetch-all.ts` skriver en rapport (`FETCH_REPORT`) som skiljer nätverksfel (`isNetworkError()` i
`scripts/lib/http.ts`: anslutning, DNS, timeout, 5xx/429) från övriga fel. Nätverksfel ger en varning i körningen –
den tidigare datan ligger kvar – medan datafel (summakontroller, oväntat format, 4xx) gör körningen röd.
Sammanfattningen visas överst i körningen. Felmeddelanden visar nu den egentliga orsaken (`cause`).
**Konsekvens:** Statens budgetdata uppdateras inte automatiskt; den hämtas lokalt (`npm run fetch -- staten`).
Statskontoret publicerar årsutfall ett par gånger per år, så det räcker att göra det då. Alternativ om det blir
besvärligt: hämta samma uppgifter från ESV eller fråga Statskontoret om spärren.

## B-026 Elområden i diagrammen och regel för diagramtyper (2026-12-04)

Ägaren ville kunna välja elområde i "Installerad effekt", "Elproduktion per månad" och "Elproduktion timme för
timme", och tyckte att liknande diagram visades ibland som staplar och ibland som staplade ytor.
**Beslut:**
- Tidsseriedataset kan ha `variants` (meny i `Chart.tsx`): "Hela Sverige" (standard) eller SE1–SE4. Källor:
  TAB4063 per elområde (effekt), TAB78 (månadsproduktion per elområde, från 2021 – TAB5644 för hela Sverige har ingen
  uppdelning och börjar 2017), eSett per elområde (timdata). Kontroller: elområdena summerar till riket (TAB4063,
  TAB78 mot TAB5644) och kraftslagen till områdets total. Känd avvikelse i TAB4063: värmekraft 2015 är 7 551 MW för
  riket men 7 751 MW summerat över områdena – godtas som exakt det undantaget och redovisas i noterna.
- Färg följer serienyckeln (inte positionen), och alla eldiagram använder samma ordning: vattenkraft (blå),
  kärnkraft (orange), vindkraft (grön), solkraft (gul), värmekraft (rosa), övrigt. "Värmekraft" per elområde (TAB78,
  ej uppdelad) får samma färg som "Värmekraft, förnybar" (`colorKey`).
- Regel för diagramtyper: sammansättning över tid = staplade staplar för år/halvår/kvartal, staplad yta för
  månad/timme/dag. Linjer för jämförelser som inte summerar. Ändrat: energi-slutlig-sektor, skatter-staten-utgifter
  och skatter-skattekvot (årsdata) från staplad yta till staplar. `skatter-staten-utgifter` kunde inte hämtas om
  (Statskontoret, B-025) – diagramtypen ändrades i hämtaren och i den genererade filen.
- Regeln och gränsen på 8 färger (över alla varianter) kontrolleras av `src/lib/chart-rules.test.ts`.
**Konsekvens:** Elsidan blir större (cirka 1,2 MB okomprimerad HTML, cirka 92 kB komprimerad) eftersom timdatan per
elområde bäddas in. Blir det för tungt kan varianterna läggas i `public/data/` och hämtas när de väljs.

## B-027 Ett produktionsdiagram med valbar tidsupplösning (2026-12-16)

Ägaren ville slå ihop "Elproduktion per kraftslag sedan 1986", "Elproduktion per månad" och "Elproduktion timme för
timme" till ett diagram där tidsupplösningen (år, månad, dag, timme) väljs i en meny, precis som elområdet, och med
samma utseende (staplad yta) oberoende av upplösning.
**Beslut:**
- Schemat fick `resolutions`: standardupplösningen (år) bäddas in i datasetet – startsidans nyckeltal använder den –
  och övriga skrivs till `public/data/el-produktion-kraftslag/{month,day,hour}.json` och hämtas först när de väljs.
  Elsidan blev därmed mindre (cirka 260 kB HTML mot 1,2 MB när timdatan per elområde var inbäddad, B-026).
- Källor: år = SCB TAB1010 (1986–, värmekraften samlad) och TAB78 per elområde (helår från 2021); månad = TAB5644
  (2017–, värmekraften uppdelad på förnybar/icke förnybar) och TAB78 per elområde; dag = eSett, de senaste 365
  svenska kalenderdygnen; timme = eSett, de senaste 14 dygnen. Dag och timme tas ur samma eSett-hämtning (ett anrop
  per elområde, cirka ett år).
- Gemensamma serienycklar och en fast färgordning (`colorKeys`) för alla upplösningar: vatten, kärn, vind, sol,
  värme (förnybar/ej förnybar/samlad – samlad får samma färg som förnybar), övrigt. Årsvyn för hela Sverige har
  därför bara en värmekraftserie (de tre värmekraftslagen i TAB1010 skulle ge fler än 8 färger totalt).
- Diagram med `resolutions` är alltid staplad yta – undantag från B-026:s regel (årsdata = staplar), uttryckligen
  begärt. Kontrolleras av `src/lib/chart-rules.test.ts`, som också validerar filerna under public/.
- Ny periodtyp `day` ("2026-11-20", svenskt kalenderdygn; ett dygn räknas bara om alla dess timmar finns).
- eSetts nivå skiljer sig från SCB:s: för januari–oktober 2026 ligger eSetts dagssummor 3,6–6,1 % lägre än TAB5644.
  Skillnaden räknas fram vid varje hämtning och redovisas i noterna; orsaken är inte utredd.
- Hämtaren `el-timvis` togs bort; `el` producerar både produktionsdiagrammet och `el-timvis-omraden`. Dataseten
  `el-produktion-manad` och `el-timvis-produktion` finns inte längre.
