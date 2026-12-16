# Datakällor – teknisk referens

Praktiska anteckningar om källornas API:er: endpoints, tabell-ID:n, egenheter. Uppdatera när du använder en ny
källa eller upptäcker en egenhet.

## SCB – Statistikdatabasen (PxWebApi 2)

- Bas: `https://statistikdatabasen.scb.se/api/v2/` · Licens: CC0 · Ingen nyckel.
- **Sök tabeller:** `GET /tables?query=<sökord>&lang=sv&pageSize=20`
- **Metadata:** `GET /tables/<TAB-ID>/metadata?lang=sv` → JSON-stat2 med variabler och värdekoder.
- **Data:** `GET /tables/<TAB-ID>/data?lang=sv&outputFormat=json-stat2&valueCodes[<Variabel>]=<kod1>,<kod2>`
  - `*` = alla värden för variabeln. Plus-tecken i koder (t.ex. `1+2`) måste URL-kodas (`%2B`).
  - Klient: `scripts/lib/pxweb.ts` (`fetchPxTable`, `jsonStatToRecords`).
- **Gränser:** ca 150 000 celler per anrop, 30 anrop per 10 s per IP.
- **Tidskoder:** `2024` (år), `2024M03` (månad → normaliseras till `2024-03`), `2024K1` (kvartal).
- **`..` i SCB-tabeller** blir `null` i JSON-stat. Betydelsen varierar per tabell (i MI0107 betyder det noll) –
  läs tabellens `note`.
- **Publik länk:** v2 saknar en stabil webbsida per tabell-ID. Vi länkar till statistikproduktens sida
  `https://www.scb.se/<infofile>/` (infofile finns i `extension.px.infofile`, t.ex. `BE0101`).
- `updated` i svaret = när SCB senast uppdaterade tabellen.

### Använda tabeller

| Tabell | Innehåll | Variabler (koder vi använder) | Dataset |
|---|---|---|---|
| TAB4365 | Befolkningsutveckling i riket 1749– | `Kon=1+2`; `ContentsCode`: `000000LV` folkmängd, `0000001H` födda, `0000001F` döda, `000000LX` invandringar, `0000001G` utvandringar | befolkning-* |
| TAB4698 | Växthusgaser per sektor 1990– (MI0107, Naturvårdsverket) | `Vaxthusgaser=CO2-ekv.`; `Sektor`: `0.1` nationell total exkl. LULUCF/utrikes, `1.0`–`9.0` sektorer (`5.0` utrikes transporter och `10.0` LULUCF ingår ej i 0.1); `ContentsCode=0000018Q`. Enhet kt | utslapp-vaxthusgaser-sektor |
| TAB5644 | Elproduktion per produktionsslag, månad 2017– (EN0108) | `Produktionsslag`: `Total`, `Vattenkraft`, `Karnkraft`, `Vindkraft`, `VarmekrF`, `VarmekrEjF`, `Solkraft`; `ContentsCode=000004DF` (GWh) | el-produktion-kraftslag (månad, hela Sverige) |
| TAB1010 | Eltillförsel per produktionsslag, år 1986– (EN0105) | `Prodslag`: `Tot` (inkl. import), `Imp`, `Vattenkraft`, `Pumpkraft`, `Karnkraft`, `Kraftvf`, `Kraftvi`, `Vind` (från 1993), `sol` (från 2011), `Kondens`, `Gast`; `ContentsCode` `EN0105A4` netto (GWh). Kontroll: kraftslagen = `Tot` − `Imp` | el-produktion-kraftslag (år, hela Sverige) |
| TAB991 | Elanvändning per användningsområde (SNI 2007), år 2008– | `AnvOmrade`: 44 poster; `64` summa slutlig förbrukning exkl. förluster, `65` inkl. förluster och statistisk differens, `Exp` export (ingår ej). Vatten/avlopp/avfall redovisas som `31`–`32` eller `33`–`34` beroende på år. `ContentsCode=EN0105B1` (GWh). Kontroll mot `64` och `65` | el-anvandning |
| TAB78 | Elproduktion och elanvändning per elområde, månad 2021– | `ProdAnv`: `Produktion`, `Användning` (inkl. förluster), kraftslag `Vattenkraft`, `Vinkraft` (sic), `Solkraft`, `Kärnkraft`, `Värmekraftverk`; `Elomrade` `SE1`–`SE4`; `ContentsCode=00000023` (GWh). Användningen är modellbaserad enligt SCB. Områdena summerar exakt till TAB5644:s total | el-omraden, el-produktion-kraftslag (år och månad per elområde) |
| TAB5930 | Bruttoöverföring av el till och från andra länder, månad 2019– | `Land`: `totimp`, `totexp`, `Import<Land>`/`Export<Land>` för Norge, Danmark, Finland, Litauen, Tyskland, Polen; `ContentsCode=000005J8` (GWh). Länderna avrundade till hela GWh → summan kan avvika ≤ 3 GWh från totalen | el-handel-* |
| TAB4310 | Priser på el för hushåll, halvår 2014H2– | `Kategorikwh` `DA`–`DE` (förbrukarkategori); `ContentsCode` `000006WO` handel, `000006WP` nät, `0000070Q` elskatt, `000006WR` moms, `000006WS` totalpris (öre/kWh). Delarna summerar till totalpriset (±0,05 öre) | el-pris-* |
| TAB4063 | Installerad effekt, bruttoproduktion och antal anläggningar per elområde, år 2015– | `Elomrade` `00` riket, `SE1`–`SE4`; `Kraftslag` `Vattenkraft`, `Vind`, `sol`, `Karnkraft`, `Konv` (förnybar/icke förnybar saknas för riket); `ContentsCode` `000006HP` effekt (MW). Känd avvikelse: `Konv` 2015 är 7 551 för riket men 7 751 summerat över SE1–SE4 | el-effekt (inkl. elområden) |
| TAB2017 | Kommunala skattesatser 2000– per kommun/län | `Region` (4 siffror = kommun, 2 = län, 00 = riket); `ContentsCode` `OE0101D1` total, `D2` kommun, `D3` region. Procent | skatter-kommuner |
| TAB2015 | Kommunalskatteuppgifter, riket 1930– | `ContentsCode` `OE0101F1` total, `F2` kommun, `F3` region, `F4` församling | skatter-kommunalskatt-riket |
| TAB6777 | Resultaträkning för kommuner 1998–, tkr | `Resultatraknposter` 010, 022, 030, 035, 040, 050, 060, 072, 080, 120 (kostnader negativa) | skatter-kommuner, skatter-kommun-flode |
| TAB4201 | Verksamhetsintäkter för kommuner 2011– | `Kontopost` 290 taxor/avgifter, 490 hyror, 590 bidrag, 390+130 försäljning; 886 = summa = RR 010 | skatter-kommun-flode |
| TAB4199 | Kostnader per verksamhetsområde, kommuner 2011– | `Verksomrkom` 190/290/390/490/590/690/890 (totaler); `ContentsCode` `0000005Z` bruttokostnad | skatter-kommun-flode |
| TAB6784 | Resultaträkning för regioner 1999–, mnkr | Som TAB6777 men 054 statsbidrag/utjämning, 026 av-/nedskrivningar; regionkoder `01L` … `25L` | skatter-region-flode |
| TAB4242 | Kostnader per verksamhetsområde, regioner | `Verksomrkom` 0–8 (940–980 service = internt, används ej); `000000A6` bruttokostnad. Data per region från 2019 | skatter-region-flode |
| TAB6574 | Folkmängd per region 2010– | `Region` kommunkod, `Alder=totalt`, `Kon=1+2` | skatter-kommuner (per invånare) |
| TAB6378 | Statsskulden per månad 1970– (Riksgälden) | `Marknad=SSTot`, `ContentsCode=000007J7`; enhet mkr. December = årets slut | skatter-statsskuld, skatter-skuld-bnp, skatter-staten-flode (nyckeltal) |
| TAB5050 | Maastrichtskuld, år 1996– | `Sektor=S13` (offentlig förvaltning), `Kontopost=FL01N`, `ContentsCode=000002KK`; mnkr | skatter-skuld-bnp |
| TAB121 | Skattekvot och BNP, år 1950– | `Skattetyp=101` BNP till marknadspris, `ContentsCode=000000T8` (mnkr; `000000SP` = andel av BNP). Har senaste året, till skillnad från TAB5621 (som används som kontroll) | skatter-skuld-bnp, skatter-staten-flode, skatter-staten-utgifter |
| TAB121 | Skatter per skattetyp, år 1950– | `Skattetyp`: 102 totala skatter, 201+202 D.2 produktion och import (Sverige + EU), 203 D.5 inkomst- och förmögenhetsskatter, 204 D.61C obligatoriska sociala avgifter, 205 D.91 kapitalskatter. `000000SP` (procent av BNP) finns **bara för totalen** – per typ räknas mnkr / BNP; hämtaren kontrollerar mot SCB:s skattekvot (±0,1 pe) | skatter-skattekvot |
| TAB4365 | (se ovan) folkmängd i riket 31 dec | används även för kr/invånare i statens flöde | skatter-staten-flode |

**Resultaträkningens identiteter** (verifierade): 030 = 010 + 022 + avskrivningar; 035 = 030 + 040 + statsbidrag/utjämning;
080 = 035 + 060 + 072; 120 = 080 + extraordinära poster. Se `scripts/lib/flows.ts`.

**Region Gotland** är både kommun och region. SCB uppskattar fördelningen till 65 % kommun och 35 % region. Gotlands
intäktsuppdelning i TAB4201 överstiger RR-intäkterna (~×0,67) och skalas därför.

### Kandidater för framtida dataset

- TAB1218 – elanvändning per användningsområde och elområde
- TAB4311 – elpriser för övriga kunder (ej hushåll)
- TAB3571 – fördelning av elavtal per avtalstyp
- TAB1733, TAB4717 m.fl. – detaljerade utsläpp per sektor (MI0107)
- TAB4357 – utsläpp till luft per kommun (karta!)
- TAB7084/7085 – konsumtionsbaserad miljöpåverkan

## SMHI – Meteorologiska observationer (metobs)

- Bas: `https://opendata-download-metobs.smhi.se/api/version/1.0/` · Licens: CC BY 4.0 · Ingen nyckel.
- Dokumentation: https://opendata.smhi.se/apidocs/metobs/
- **Parametrar:** `parameter/<id>.json` listar stationer. 2 = dygnsmedeltemperatur, 22 = månadsmedeltemperatur,
  23 = månadsnederbörd m.fl. (se `/parameter.json`).
- **Data:** `parameter/<p>/station/<s>/period/<period>/data.csv`
  - `corrected-archive` = kvalitetskontrollerad historik (utom senaste ~3 månaderna), `latest-months` = senaste 4 mån.
  - CSV med metadatahuvud; datarader efter raden som börjar med `Från Datum Tid`. Semikolonseparerad.
    Kvalitetskod: G = godkänt, Y = misstänkt/aggregerat.
- Klient: `scripts/lib/smhi.ts`.

### Använda stationer

| Station | Namn | Kommentar |
|---|---|---|
| 53430 | Lund | Månadsmedel från 1753, men **lucka 1773–1858** (endast enstaka månader) och 1974 ofullständigt. |

Andra långa serier: 98210 Stockholm-Observatoriekullen (1756–2024, fortsätter som 98230 "A"), 97520 Uppsala
(t.o.m. 1985, fortsätter som 97510 Uppsala Aut). Att skarva stationer kräver en metodbeskrivning i `notes`.

## SCB öppna geodata (WFS)

- `https://geodata.scb.se/geoserver/stat/wfs` – GetCapabilities listar lager (DeSO, RegSO, tätorter, rutnät …).
- Inget färdigt kommunlager. `stat:RegSO_2025` (3 363 områden) har `kommunkod` och `lanskod` och slås ihop till
  kommuner (`scripts/lib/geo.ts`). `outputFormat=application/json&srsName=EPSG:4326` ger GeoJSON i lon/lat (~50 MB).

## Statskontoret – statsbudgetens utfall (öppna data, CC0)

> **Går inte att nå från molnservrar** (GitHub Actions, Claude Code-molnet): servern bryter anslutningen under
> TLS-handskakningen. Hämta lokalt med `npm run fetch -- staten` och checka in. Se `docs/beslut.md` B-025.

- Sida: https://www.statskontoret.se/analys-och-statistik/oppna-data/arsutfall/ (även Månadsutfall och
  Realekonomisk fördelning under `/analys-och-statistik/oppna-data/`).
- Länkar: `/OpenDataArsUtfallPage/GetFile?documentType=Inkomst|Utgift&fileType=Zip|Excel&fileName=…&Year=…&status=…`.
  Filnamn och status ändras vid varje publicering → `findArsutfallLinks()` läser sidan och tar den **sista** zip-länken per typ.
- Zip med en CSV: semikolon, UTF-8 med BOM, decimalkomma, **mnkr**.
- **Inkomster** (2006–): `Inkomsttyp` 1000 skatter (huvudgrupper 1100 direkta skatter på arbete, 1200 indirekta skatter
  på arbete, 1300 kapital, 1400 konsumtion, 1500 import, 1600 övriga, **1700/1800 avgående poster till EU och andra
  sektorer (negativa)**, 1900 periodiseringar), 2000 statens verksamhet, 3000 försåld egendom, 4000 återbetalda lån,
  5000 kalkylmässiga, 6000 EU-bidrag, 7000 avräkningar i skattesystemet, 8000 utgifter som krediteras på skattekonto
  (negativa). Kolumnen `Utfall`; summan av alla rader = statsbudgetens inkomster.
- **Utgifter** (1997–): `Utgiftsområde` 01–27 per anslag. Rader utan utgiftsområde: Riksgäldskontorets nettoutlåning
  och Kassamässig korrigering **ingår** i budgetsaldot; Utgiftstak, Marginal till utgiftstaket, Ålderspensionssystemet
  vid sidan av statens budget och Förändring av anslagsbehållningar ingår **inte**.
- `skatter-staten-utgifter`: bara rader med utgiftsområde (2006–), de 7 största senaste året + övriga, delat med BNP
  (TAB121). Filen använder dagens UO-indelning även bakåt, så serierna är jämförbara.
- Budgetsaldo (kontrollerat): 2020 −221 mdkr, 2022 +164 mdkr, 2025 −102 mdkr.
- **Vidareföring (inkomsttitlar):** 1711 EU-skatter, 1811 Kommunala skatter (kommuner + regioner i en post – delas
  i flödet efter riksgenomsnittets skattesatser, SCB TAB2015 F2/F3), 1812 Avgifter till AP-fonder, 1813 Avgifter
  till premiepensionssystemet (bara 2006–2007). Okända titlar under 1800 stoppar hämtningen.
- **1811 ≠ kommunernas skatteintäkter:** 1811 är det staten *betalat ut* under året (preliminärt efter prognos för
  skatteunderlaget + slutavräkning för år t−2), medan titel 1115 Kommunal inkomstskatt är skatten på årets inkomster
  (periodiserad). Kommunernas/regionernas bokförda skatteintäkter (SCB:s räkenskapssammandrag) ligger nära 1115.
  2025: 1811 = 984 mdkr, 1115 = 959 mdkr, kommuner + regioner = 963 mdkr. Förklaras i datasetens noter (B-017).
- ESV (esv.se) svarade 404 på alla anrop i november 2026; Statskontoret publicerar samma data i samma format.

## Skatteverket – öppna data (CC0) och regler

- Rowstore-API (entryscape), ingen nyckel. Filtrera med kolumnnamn som query-parametrar, `_limit` ≤ 500, följ `next`.
  - **Skattesatser per församling:** `https://skatteverket.entryscape.net/rowstore/dataset/c67b320b-ffee-4876-b073-dd9236cd2a99?år=2026`
    (kolumner `kommunal-skatt`, `landstings-skatt`, `begravnings-avgift`, `kyrkoavgift`, `församlings-kod` –
    de fyra första siffrorna = kommunkod). Dataportal: https://www.dataportal.se/datasets/9_10. Stäms av mot SCB TAB2017.
  - **Skattetabeller månadslön:** `…/rowstore/dataset/88320397-5c32-4c16-ae79-d36d95b17b95?år=2026&tabellnr=32&antal dgr=30B`
    (`kolumn 1` = lön, under 66 år). Används som kontroll av `src/lib/tax.ts`.
  - Licens CC0 enligt DCAT-metadata (`/store/9/metadata/<id>`).
- **Regler:** "Belopp och procent" per år (`/privat/skatter/beloppochprocent/<år>…`) och **Teknisk beskrivning för
  skattetabeller (SKV 433)**, som anger exakta beräkningsregler: årsinkomst = högsta beloppet i skiktet × 12,
  tabellnumret inkluderar 1,16 procentenheter begravnings-/kyrkoavgift, public service-avgift 1 % (max 1,42 IBB),
  avrundningar. Jobbskatteavdragets formel står i IL 67 kap. 7 § (Riksdagens lagtext).

## Svenska kraftnät (Mimer) och eSett

- **Mimer** (https://mimer.svk.se/) har bara historik: produktion per elområde till och med 2025-03-17 och förbrukning
  till och med 2022. Svenska kraftnät anger på sidorna att nyare data rapporteras till **eSett** och publiceras på
  eSett Open Data. Mimer används inte av någon hämtare.
- **eSett Open Data**, API: https://api.opendata.esett.com/ (OpenAPI: `/openapi.json`). Ingen nyckel.
  - `GET /EXP16/Volumes?start=…&end=…&mba=<EIC>` – produktion per kraftslag (`hydro`, `nuclear`, `wind`,
    `windOffshore`, `solar`, `thermal`, `energyStorage`, `other`, `total`).
  - `GET /EXP15/Consumption?…` – förbrukning (`metered`, `profiled`, `flex`, `total`), **negativa** värden.
  - Tider: `yyyy-MM-ddTHH:mm:ss.SSSZ` (UTC). Flera `mba` i samma anrop **summeras** till en rad – hämta ett område i taget.
  - EIC-koder: SE1 `10Y1001A1001A44P`, SE2 `10Y1001A1001A45N`, SE3 `10Y1001A1001A46L`, SE4 `10Y1001A1001A47J`.
  - **Enhet:** API:t anger ingen. Värdena är **MWh per kvart** – verifierat mot Mimer (kWh per timme): summan av fyra
    kvartar för vindkraft hela Sverige 2025-03-11 kl. 00 = 3 297 MWh = Mimers 3 296 902 kWh.
  - Ett års kvartsvärden för ett elområde går att hämta i ett anrop (cirka 35 000 rader, 9 MB, några sekunder).
    `el-produktion-kraftslag` hämtar så de senaste ~365 dygnen per elområde och tar fram både dag och timme.
  - Nivån är 3,6–6,1 % lägre än SCB TAB5644 (jan–okt 2026, beräknas vid varje hämtning). Orsaken är inte utredd.
  - Data finns till och med gårdagen. Enstaka kvartar kan vara uppenbart fel (t.ex. SE3 2026-11-28 12:00Z,
    schablonförbrukning −10 447 i stället för ca −445); `findSpikes()` i `scripts/lib/esett.ts` sorterar bort sådana
    timmar och de listas i datasetets noter.
  - Villkor (opendata.esett.com/terms): datan är offentlig och kräver ingen behörighet; ingen namngiven licens.

## Energimyndigheten – statistikdatabasen (PxWeb, API v1)

- API: https://pxexternal.energimyndigheten.se/api/v1/sv/Energimyndighetens_statistikdatabas/ – navigera med GET
  (mappar `type: "l"`, tabeller `type: "t"`), hämta data med POST (`query` + `response.format = "json-stat2"`).
  Klient: `scripts/lib/energimyndigheten.ts`. Värdekoderna är löpnummer (`"0"`, `"1"` …); årtalen finns i etiketterna.
- **Certifikat:** servern skickar inte GlobalSigns mellancertifikat. Node (och curl) ger då
  `UNABLE_TO_VERIFY_LEAF_SIGNATURE`. Mellancertifikatet ligger i `scripts/certs/` (med ursprung och SHA-256) och läggs
  till i Nodes betrodda certifikat av `scripts/lib/certs.ts` (Node 22.19+). TLS-verifieringen är påslagen. Äldre
  Node: kör med `NODE_EXTRA_CA_CERTS=scripts/certs/globalsign-gcc-r46-ov-tls-ca-2025.pem`.
- **Licens:** varken databasen eller tabellernas metadata anger någon licens (kontrollerat 2026-11-29).

| Tabell | Innehåll | Variabler/koder vi använder | Dataset |
|---|---|---|---|
| EN0202_A | Energibalans 2005– (officiell statistik) | `År` (etikett = årtal); `Balansrad` `0` total tillförsel, `8` statistisk differens, `9` total användning, `63` icke energiändamål, `64` slutlig användning, `65` industri, `83` bygg, `84` transport, `89` övriga; `Energivara` `0` total + 14 huvudposter (se `scripts/lib/energibalans.ts`); `Enhet` `1` GWh. Kontroller: huvudposterna = total tillförsel, sektorerna = slutlig användning | energi-balans |
| EN0202_1 | Total energitillförsel per energivara 1970– (TWh) | `Energivara` `0`–`10`, `11` totalt. Vattenkraft inkl. vindkraft t.o.m. 1989 (källans not) | energi-tillforsel |
| EN0202_7 | Slutlig energianvändning per sektor 1970– (TWh) | `Sektor` `0` industri, `1` transporter, `2` bostäder/service, `3` totalt | energi-slutlig-sektor |

Andra intressanta tabeller: `Energiindikatorer/3/3.5` (andel el av slutlig användning), `Energiindikatorer/4/4.1`
(installerad kapacitet och maximalt effektbehov), `Officiell_energistatistik/Kvartalsvis_energibalans`. En färdig
tabell över **andel förnybar energi** (EU:s beräkningsmetod) finns inte i databasen.

**Nätverk i molnmiljön:** Nodes inbyggda `fetch` läser inte proxyvariabler; kör hämtarna med `NODE_USE_ENV_PROXY=1`
i Claude Code-molnmiljön. Behövs inte lokalt.

## Övriga planerade källor

Se `src/data/sources.ts` för hela listan med länkar (Valmyndigheten, ESV, Riksbanken, Trafikanalys, Brå m.fl.).
