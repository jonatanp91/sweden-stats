/**
 * El – produktion per kraftslag (ett diagram med valbar tidsupplösning och elområde) och över-/underskott per
 * elområde timme för timme. Se docs/beslut.md B-027.
 *
 * Källor per tidsupplösning:
 * - År:    hela Sverige SCB TAB1010 (1986–), elområden SCB TAB78 summerat per helår (2021–)
 * - Månad: hela Sverige SCB TAB5644 (2017–, värmekraft uppdelad), elområden SCB TAB78 (2021–)
 * - Dag:   eSett, de senaste 365 hela dygnen (svenskt kalenderdygn), hela Sverige = summan av elområdena
 * - Timme: eSett, de senaste 14 hela dygnen
 * Årsdatan bäddas in i datasetet (startsidans nyckeltal använder den); övriga upplösningar skrivs till
 * public/data/el-produktion-kraftslag/<upplösning>.json och hämtas när de väljs.
 *
 * Producerar: el-produktion-kraftslag, el-timvis-omraden
 */
import type { ResolutionData, Series } from '../../src/lib/types.ts';
import { ResolutionDataSchema } from '../../src/lib/types.ts';
import { formatPeriod, stockholmHour } from '../../src/lib/format.ts';
import type { Fetcher, FetcherOutput } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { checkAreasSumToTotal, ELOMRADEN } from '../lib/elomraden.ts';
import { esettUrl, ESETT_LICENSE, fetchEsett, findSpikes, SE_AREAS, toHourly } from '../lib/esett.ts';
import { completeYears, groupPeriods, type Group } from '../lib/groups.ts';
import { fetchPxTable, jsonStatToRecords, normalizePeriod, scbProductUrl, SCB_LICENSE } from '../lib/pxweb.ts';

const ID = 'el-produktion-kraftslag';
const YEAR_TABLE = 'TAB1010';
const MONTH_TABLE = 'TAB5644';
const AREA_TABLE = 'TAB78';
const DAYS = 365;
const HOUR_DAYS = 14;

/**
 * Gemensamma serier för alla upplösningar. Ordning = staplingsordning nerifrån = färgordning (samma som i övriga
 * eldiagram). "Värmekraft" (ej uppdelad) får samma färg som "Värmekraft, förnybar".
 */
const LABEL = {
  vatten: 'Vattenkraft',
  karn: 'Kärnkraft',
  vind: 'Vindkraft',
  sol: 'Solkraft',
  varme_f: 'Värmekraft, förnybar',
  varme_ejf: 'Värmekraft, ej förnybar',
  varme: 'Värmekraft',
  ovrigt: 'Övrigt (inkl. energilager)',
} as const;
type Key = keyof typeof LABEL;
const COLOR_KEYS = ['vatten', 'karn', 'vind', 'sol', 'varme_f', 'varme_ejf', 'ovrigt'];
const series = (key: Key, points: { t: string; v: number | null }[]): Series => ({
  key,
  label: LABEL[key],
  ...(key === 'varme' ? { colorKey: 'varme_f' } : {}),
  points,
});

/** TAB1010 (helår, netto). Import ingår inte. Värmekraften (kraftvärme, mottryck, kondens, gasturbin) slås ihop. */
const YEAR_GROUPS: Group[] = [
  { key: 'vatten', label: LABEL.vatten, codes: ['Vattenkraft', 'Pumpkraft'] },
  { key: 'karn', label: LABEL.karn, codes: ['Karnkraft'] },
  { key: 'vind', label: LABEL.vind, codes: ['Vind'] },
  { key: 'sol', label: LABEL.sol, codes: ['sol'] },
  { key: 'varme', label: LABEL.varme, codes: ['Kraftvf', 'Kraftvi', 'Kondens', 'Gast'] },
];
/** TAB5644 (månad, hela Sverige). */
const MONTH_TYPES: { code: string; key: Key }[] = [
  { code: 'Vattenkraft', key: 'vatten' },
  { code: 'Karnkraft', key: 'karn' },
  { code: 'Vindkraft', key: 'vind' },
  { code: 'Solkraft', key: 'sol' },
  { code: 'VarmekrF', key: 'varme_f' },
  { code: 'VarmekrEjF', key: 'varme_ejf' },
];
/** TAB78 (månad per elområde). Värmekraften är inte uppdelad. */
const AREA_TYPES: { code: string; key: Key }[] = [
  { code: 'Vattenkraft', key: 'vatten' },
  { code: 'Kärnkraft', key: 'karn' },
  { code: 'Vinkraft', key: 'vind' },
  { code: 'Solkraft', key: 'sol' },
  { code: 'Värmekraftverk', key: 'varme' },
];
/** eSetts produktionsfält. Summan ska vara fältet total. */
const ESETT_TYPES: { key: Key; fields: string[] }[] = [
  { key: 'vatten', fields: ['hydro'] },
  { key: 'karn', fields: ['nuclear'] },
  { key: 'vind', fields: ['wind', 'windOffshore'] },
  { key: 'sol', fields: ['solar'] },
  { key: 'varme', fields: ['thermal'] },
  { key: 'ovrigt', fields: ['other', 'energyStorage'] },
];
const AREAS = ELOMRADEN.map((e) => e.key);

const pct1 = (p: number) => Math.abs(p).toFixed(1).replace('.', ',');
/** Jämförelsefras: "ligger 3,6–6,1 % lägre än", "ligger 1,0–2,0 % högre än", "avviker med −1,0 till +2,0 % från". */
function describeRange(pcts: number[]): string {
  const lo = Math.min(...pcts);
  const hi = Math.max(...pcts);
  if (hi < 0) return `ligger ${pct1(hi)}–${pct1(lo)} % lägre än`;
  if (lo > 0) return `ligger ${pct1(lo)}–${pct1(hi)} % högre än`;
  return `avviker med −${pct1(lo)} till +${pct1(hi)} % från`;
}
const round = (v: number | null, d: number) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);
const resolutionFile = (key: string, data: ResolutionData): FetcherOutput => ({
  output: 'file',
  path: `data/${ID}/${key}.json`,
  content: JSON.stringify(ResolutionDataSchema.parse(data)),
});

export const el: Fetcher = {
  name: 'el',
  produces: [ID, 'el-timvis-omraden'],
  async run() {
    const fetchedAt = now();

    // ===== SCB =====
    // --- År, hela Sverige (TAB1010) ---
    const year = await fetchPxTable(YEAR_TABLE, {
      Prodslag: ['Tot', 'Imp', ...YEAR_GROUPS.flatMap((g) => g.codes)],
      ContentsCode: ['EN0105A4'], // netto
      Tid: '*',
    });
    const yRecords = jsonStatToRecords(year.data);
    const years = [...new Set(yRecords.map((r) => r.codes.Tid!))].sort();
    const yIndex = new Map(yRecords.map((r) => [`${r.codes.Prodslag}|${r.codes.Tid}`, r.value]));
    const yVal = (code: string, y: string) => yIndex.get(`${code}|${y}`) ?? null;
    // Kontroll: produktionen = total tillförsel minus import
    const yearGrouped = groupPeriods(YEAR_GROUPS, years, yVal, {
      label: 'Elproduktion per år',
      total: (y) => (yVal('Tot', y) ?? 0) - (yVal('Imp', y) ?? 0),
    });

    // --- Månad, hela Sverige (TAB5644) ---
    const month = await fetchPxTable(MONTH_TABLE, {
      Produktionsslag: ['Total', ...MONTH_TYPES.map((t) => t.code)],
      ContentsCode: ['000004DF'],
      Tid: '*',
    });
    const mRecords = jsonStatToRecords(month.data);
    const months = [...new Set(mRecords.map((r) => r.codes.Tid!))].sort();
    const mIndex = new Map(mRecords.map((r) => [`${r.codes.Produktionsslag}|${r.codes.Tid}`, r.value]));
    const mVal = (code: string, m: string) => mIndex.get(`${code}|${m}`) ?? null;
    groupPeriods(
      MONTH_TYPES.map((t) => ({ key: t.key, label: LABEL[t.key], codes: [t.code] })),
      months,
      mVal,
      { label: 'Elproduktion per månad', total: (m) => mVal('Total', m), tolerance: 0.01 },
    );

    // --- Månad per elområde (TAB78) ---
    const area = await fetchPxTable(AREA_TABLE, {
      ProdAnv: ['Produktion', ...AREA_TYPES.map((t) => t.code)],
      Elomrade: AREAS,
      ContentsCode: ['00000023'],
      Tid: '*',
    });
    const aRecords = jsonStatToRecords(area.data);
    const aMonths = [...new Set(aRecords.map((r) => r.codes.Tid!))].sort();
    const aIndex = new Map(aRecords.map((r) => [`${r.codes.Elomrade}|${r.codes.ProdAnv}|${r.codes.Tid}`, r.value]));
    const aVal = (se: string, code: string, m: string) => aIndex.get(`${se}|${code}|${m}`) ?? null;
    for (const se of AREAS) {
      // Kontroll: kraftslagen summerar till områdets produktion (varje kraftslag avrundat till hela GWh)
      groupPeriods(
        AREA_TYPES.map((t) => ({ key: t.key, label: LABEL[t.key], codes: [t.code] })),
        aMonths,
        (code, m) => aVal(se, code, m),
        { label: `Elproduktion ${se}`, total: (m) => aVal(se, 'Produktion', m), absolute: 3 },
      );
    }
    // Kontroll: elområdena summerar till rikets produktion i TAB5644
    checkAreasSumToTotal(
      'Elproduktion per elområde',
      ['Produktion'],
      aMonths.filter((m) => months.includes(m)),
      (se, _k, m) => (se === null ? mVal('Total', m) : aVal(se, 'Produktion', m)),
      4,
    );
    const aYears = completeYears(aMonths);
    const aYearVal = (se: string, code: string, y: string) => aYears.get(y)!.reduce((s, m) => s + (aVal(se, code, m) ?? 0), 0);

    // ===== eSett: de senaste ~ett år, per elområde =====
    const end = new Date();
    const start = new Date(end.getTime() - (DAYS + 4) * 86_400_000);
    start.setUTCHours(0, 0, 0, 0);
    const prod = new Map<string, Map<string, Map<string, number>>>(); // område → fält → timme (UTC) → MWh
    const badProd = new Map<string, Set<string>>(); // timmar med uppenbart felaktiga kvartar (findSpikes)
    const prodUrls: string[] = [];
    for (const se of AREAS) {
      const url = esettUrl('EXP16/Volumes', SE_AREAS[se], start, end);
      prodUrls.push(url);
      const rows = await fetchEsett(url);
      const fields = new Map<string, Map<string, number>>();
      const bad = new Set<string>();
      for (const f of ['total', ...ESETT_TYPES.flatMap((t) => t.fields)]) {
        fields.set(f, toHourly(rows, f));
        for (const h of findSpikes(rows, f)) bad.add(h);
      }
      prod.set(se, fields);
      badProd.set(se, bad);
    }
    const total = (se: string) => prod.get(se)!.get('total')!;
    const fieldSum = (se: string, fields: string[], h: string) =>
      fields.reduce((a, f) => a + (prod.get(se)!.get(f)!.get(h) ?? 0), 0);
    const allHours = [...total('SE1').keys()].filter((h) => AREAS.every((se) => total(se).has(h))).sort();
    // Kontroll: kraftslagen summerar till eSetts total för varje område och timme
    for (const se of AREAS) {
      for (const h of allHours) {
        const sum = ESETT_TYPES.reduce((a, t) => a + fieldSum(se, t.fields, h), 0);
        const tot = total(se).get(h)!;
        if (Math.abs(sum - tot) > Math.max(Math.abs(tot) * 0.001, 0.5)) {
          throw new Error(`eSett ${se} ${h}: kraftslagen (${sum}) avviker från total (${tot})`);
        }
      }
    }

    // --- Timme: de senaste 14 hela dygnen ---
    const hours = allHours.slice(-HOUR_DAYS * 24);
    if (hours.length < HOUR_DAYS * 24) throw new Error(`eSett: bara ${hours.length} kompletta timmar`);
    const isBad = (se: string, h: string) => badProd.get(se)!.has(h);
    const hourValue = (ses: string[], fields: string[], h: string) =>
      ses.some((se) => isBad(se, h)) ? null : Math.round(ses.reduce((a, se) => a + fieldSum(se, fields, h), 0));

    // --- Dag: svenska kalenderdygn där alla timmar finns ---
    const dateOf = (h: string) => {
      const s = stockholmHour(h);
      return `${s.year}-${String(s.month).padStart(2, '0')}-${String(s.day).padStart(2, '0')}`;
    };
    const continuous: string[] = [];
    for (let t = Date.parse(allHours[0]!); t <= Date.parse(allHours.at(-1)!); t += 3_600_000) {
      continuous.push(new Date(t).toISOString().replace(':00.000Z', 'Z'));
    }
    const byDate = new Map<string, string[]>();
    for (const h of continuous) byDate.set(dateOf(h), [...(byDate.get(dateOf(h)) ?? []), h]);
    // Ett dygn är komplett när det börjar kl. 00 och slutar kl. 23 svensk tid (23–25 timmar vid sommartidsomställning)
    // och alla timmar finns för alla elområden – dygnen i hämtningsfönstrets kanter faller annars bort
    const completeDay = (hs: string[]) =>
      stockholmHour(hs[0]!).hour === 0 && stockholmHour(hs.at(-1)!).hour === 23 && hs.every((h) => AREAS.every((se) => total(se).has(h)));
    const dates = [...byDate.keys()].sort().filter((d) => completeDay(byDate.get(d)!));
    const days = dates.slice(-DAYS);
    const dayValue = (ses: string[], fields: string[], d: string) => {
      const hs = byDate.get(d)!;
      if (hs.some((h) => ses.some((se) => isBad(se, h)))) return null;
      return round(hs.reduce((a, h) => a + ses.reduce((b, se) => b + fieldSum(se, fields, h), 0), 0) / 1000, 2);
    };
    const badDays = days.filter((d) => byDate.get(d)!.some((h) => AREAS.some((se) => isBad(se, h))));

    // Jämförelse eSett ↔ SCB: hela månader som finns i både TAB5644 och dagsdatan (redovisas i noterna)
    const comparison = months
      .map((m) => normalizePeriod(m))
      .filter((m) => {
        const inMonth = days.filter((d) => d.startsWith(m));
        const daysInMonth = new Date(Date.UTC(Number(m.slice(0, 4)), Number(m.slice(5, 7)), 0)).getUTCDate();
        return inMonth.length === daysInMonth;
      })
      .map((m) => {
        const scb = MONTH_TYPES.reduce((a, t) => a + (mVal(t.code, m.replace('-', 'M')) ?? 0), 0);
        const es = days.filter((d) => d.startsWith(m)).reduce((a, d) => a + (dayValue(AREAS, ['total'], d) ?? 0), 0);
        return { m, pct: ((es - scb) / scb) * 100 };
      });

    // ===== Upplösningar =====
    const twh = (gwh: number | null) => round(gwh === null ? null : gwh / 1000, 2);
    const yearData: ResolutionData = {
      series: YEAR_GROUPS.map((g) => series(g.key as Key, years.map((y) => ({ t: y, v: twh(yearGrouped.get(g.key)!.get(y)!) })))),
      variants: {
        label: 'Område',
        defaultLabel: 'Hela Sverige',
        options: ELOMRADEN.map((e) => ({
          key: e.key,
          label: e.label,
          note: `Per elområde finns helår från ${[...aYears.keys()][0]} (SCB ${AREA_TABLE}).`,
          series: AREA_TYPES.map((t) => series(t.key, [...aYears.keys()].map((y) => ({ t: y, v: twh(aYearVal(e.key, t.code, y)) })))),
        })),
      },
    };
    const monthData: ResolutionData = {
      series: MONTH_TYPES.map((t) => series(t.key, months.map((m) => ({ t: normalizePeriod(m), v: mVal(t.code, m) })))),
      variants: {
        label: 'Område',
        defaultLabel: 'Hela Sverige',
        options: ELOMRADEN.map((e) => ({
          key: e.key,
          label: e.label,
          note: `Per elområde finns månader från ${normalizePeriod(aMonths[0]!).slice(0, 4)} (SCB ${AREA_TABLE}); värmekraften är inte uppdelad på förnybar och icke förnybar.`,
          series: AREA_TYPES.map((t) => series(t.key, aMonths.map((m) => ({ t: normalizePeriod(m), v: aVal(e.key, t.code, m) })))),
        })),
      },
    };
    const esettVariants = (pointsFor: (ses: string[], fields: string[]) => { t: string; v: number | null }[]) => ({
      series: ESETT_TYPES.map((t) => series(t.key, pointsFor(AREAS, t.fields))),
      variants: {
        label: 'Område',
        defaultLabel: 'Hela Sverige',
        options: ELOMRADEN.map((e) => ({
          key: e.key,
          label: e.label,
          series: ESETT_TYPES.map((t) => series(t.key, pointsFor([e.key], t.fields))),
        })),
      },
    });
    const dayData: ResolutionData = esettVariants((ses, fields) => days.map((d) => ({ t: d, v: dayValue(ses, fields, d) })));
    const hourData: ResolutionData = esettVariants((ses, fields) => hours.map((h) => ({ t: h, v: hourValue(ses, fields, h) })));

    // --- Noter och källor ---
    const excludedHours = AREAS.flatMap((se) => hours.filter((h) => isBad(se, h)).map((h) => `${se} ${formatPeriod(h)}`));
    const esettSource = {
      org: 'eSett',
      name: 'eSett Open Data – produktion per elområde och kraftslag (EXP16)',
      url: 'https://opendata.esett.com/production',
      apiUrl: prodUrls[0]!,
      license: ESETT_LICENSE,
    };
    const scbSource = (data: typeof year.data, apiUrl: string, table: string, name: string) => ({
      org: 'SCB',
      producer: 'Energimyndigheten',
      name,
      url: scbProductUrl(data),
      apiUrl,
      tableId: table,
      license: SCB_LICENSE,
      updated: data.updated,
    });

    // ===== Över-/underskott per elområde timme för timme (eSett produktion och förbrukning) =====
    const cStart = new Date(end.getTime() - (HOUR_DAYS + 3) * 86_400_000);
    cStart.setUTCHours(0, 0, 0, 0);
    const cons = new Map<string, Map<string, number>>();
    const badCons = new Map<string, Set<string>>();
    for (const se of AREAS) {
      const rows = await fetchEsett(esettUrl('EXP15/Consumption', SE_AREAS[se], cStart, end));
      badCons.set(se, findSpikes(rows, 'total'));
      // Förbrukningen redovisas som negativ energi (uttag ur nätet)
      cons.set(se, new Map([...toHourly(rows, 'total')].map(([h, v]) => [h, -v])));
    }
    const balHours = allHours.filter((h) => AREAS.every((se) => cons.get(se)!.has(h))).slice(-HOUR_DAYS * 24);
    const balBad = (se: string, h: string) => isBad(se, h) || badCons.get(se)!.has(h);
    const balExcluded = AREAS.flatMap((se) =>
      balHours.filter((h) => balBad(se, h)).map((h) => `${se} ${formatPeriod(h)} (${isBad(se, h) ? 'produktion' : 'förbrukning'})`),
    );
    const spikeRule =
      'En timme sorteras bort när en kvart är mer än tre gånger större eller mindre än både kvarten före och kvarten efter; eSett kan rätta sådana fel i efterhand.';

    return [
      {
        id: ID,
        title: 'Elproduktion per kraftslag',
        description:
          'Sveriges elproduktion per kraftslag. Välj tidsupplösning – år, månad, dag eller timme – och hela Sverige eller ett elområde.',
        category: 'el',
        unit: 'TWh',
        frequency: 'year',
        source: scbSource(year.data, year.apiUrl, YEAR_TABLE, 'Eltillförsel i Sverige efter produktionsslag. År 1986–'),
        extraSources: [
          scbSource(month.data, month.apiUrl, MONTH_TABLE, 'Elproduktion efter produktionsslag. Månad 2017M01–'),
          scbSource(area.data, area.apiUrl, AREA_TABLE, 'Elproduktion och elanvändning efter elområde. Månad 2021M01–'),
          esettSource,
        ],
        fetchedAt,
        chart: { type: 'stacked-area', yFromZero: true, decimals: 1 },
        colorKeys: COLOR_KEYS,
        resolutions: {
          label: 'Tidsupplösning',
          defaultLabel: 'År',
          defaultNote: `Hela Sverige från ${years[0]} (SCB ${YEAR_TABLE}), elområden från ${[...aYears.keys()][0]} (SCB ${AREA_TABLE}). Värmekraften visas samlad.`,
          options: [
            {
              key: 'month',
              label: 'Månad',
              frequency: 'month',
              unit: 'GWh',
              decimals: 0,
              dataPath: `data/${ID}/month.json`,
              note: `Hela Sverige från ${normalizePeriod(months[0]!).slice(0, 4)} (SCB ${MONTH_TABLE}), med värmekraften uppdelad på förnybar och icke förnybar.`,
            },
            {
              key: 'day',
              label: 'Dag',
              frequency: 'day',
              unit: 'GWh',
              decimals: 2,
              dataPath: `data/${ID}/day.json`,
              note: `De senaste ${days.length} dygnen (eSett, svenskt kalenderdygn).`,
            },
            {
              key: 'hour',
              label: 'Timme',
              frequency: 'hour',
              unit: 'MWh per timme',
              decimals: 0,
              dataPath: `data/${ID}/hour.json`,
              note: `De senaste ${HOUR_DAYS} dygnen (eSett, svensk tid). MWh per timme motsvarar medeleffekten i MW.`,
            },
          ],
        },
        notes: [
          'Nettoproduktion per kraftslag. Välj tidsupplösning och område i menyerna; diagrammet ser likadant ut i alla lägen.',
          `År: hela Sverige från SCB ${YEAR_TABLE} (1986–) – kraftslagen summerar till total tillförsel minus import för varje år. Värmekraft = kraftvärme, industriellt mottryck, kondenskraft och gasturbiner. Vindkraft redovisas från 1993 och solkraft från 2011. Elområden: SCB ${AREA_TABLE} summerat över årets tolv månader.`,
          `Månad: hela Sverige från SCB ${MONTH_TABLE} (2017–); elområden från SCB ${AREA_TABLE} (2021–). Kontroll: kraftslagen summerar till områdets produktion och områdena till rikets.`,
          `Dag och timme: eSett (avräkningsdata, kvartsvärden summerade till timmar och svenska kalenderdygn). Hela Sverige = summan av SE1–SE4. Kontroll: kraftslagen summerar till eSetts total för varje område och timme. Övrigt = ospecificerad produktion och energilager.`,
          excludedHours.length || badDays.length
            ? `Uppenbart felaktiga kvartsvärden i källan har sorterats bort och visas som saknade (${badDays.length} dygn i dagsvyn${excludedHours.length ? `; timmar: ${excludedHours.join(', ')}` : ''}). ${spikeRule}`
            : `Hämtaren sorterar bort timmar med uppenbart felaktiga kvartsvärden; vid den senaste hämtningen fanns inga. ${spikeRule}`,
          ...(comparison.length
            ? [
                `eSetts avräknade produktion (dag/timme) ${describeRange(comparison.map((c) => c.pct))} SCB:s månadsstatistik de månader båda täcker (${comparison[0]!.m}–${comparison.at(-1)!.m}). Källorna mäter inte exakt samma sak, så nivåerna i dag- och timvyn är inte direkt jämförbara med år och månad.`,
              ]
            : []),
          'Vattenkraft inkluderar pumpkraft. De senaste månaderna kan vara preliminära.',
          'Dag- och timdata uppdateras automatiskt en gång per dygn.',
        ],
        ...yearData,
      },
      resolutionFile('month', monthData),
      resolutionFile('day', dayData),
      resolutionFile('hour', hourData),
      {
        id: 'el-timvis-omraden',
        title: 'Elöverskott och elunderskott per elområde, timme för timme',
        description:
          'Produktion minus förbrukning i varje elområde. Över noll producerar området mer än det förbrukar; under noll behöver det el från andra områden eller länder.',
        category: 'el',
        unit: 'MWh per timme',
        frequency: 'hour',
        source: esettSource,
        extraSources: [
          {
            org: 'eSett',
            name: 'eSett Open Data – förbrukning per elområde (EXP15)',
            url: 'https://opendata.esett.com/consumption',
            apiUrl: esettUrl('EXP15/Consumption', SE_AREAS.SE3, cStart, end),
            license: ESETT_LICENSE,
          },
        ],
        fetchedAt,
        chart: { type: 'line' },
        notes: [
          `Avräknad energi per timme för de senaste ${HOUR_DAYS} hela dygnen. MWh per timme motsvarar medeleffekten i MW. Tidsaxeln visar svensk tid.`,
          'Förbrukningen är eSetts avräknade förbrukning (timmätt och schablonavräknad). Skillnaden ska läsas som ett ungefärligt över- eller underskott – den är inte exakt lika med överföringen mellan områden.',
          balExcluded.length
            ? `Uppenbart felaktiga värden i källan har sorterats bort och visas som saknade: ${balExcluded.join('; ')}. ${spikeRule}`
            : `Hämtaren sorterar bort timmar med uppenbart felaktiga kvartsvärden; vid den senaste hämtningen fanns inga. ${spikeRule}`,
          'Uppdateras automatiskt en gång per dygn.',
        ],
        series: AREAS.map((se) => ({
          key: se,
          label: se,
          points: balHours.map((h) => ({
            t: h,
            v: balBad(se, h) ? null : Math.round(total(se).get(h)! - cons.get(se)!.get(h)!),
          })),
        })),
      },
    ];
  },
};
