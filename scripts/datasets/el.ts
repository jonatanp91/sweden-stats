/**
 * El – produktion (Energimyndigheten/SCB, statistiken EN0105 och EN0108).
 * - TAB1010 "Eltillförsel i Sverige efter produktionsslag. År 1986–" → el-produktion-kraftslag (helår, lång historik)
 * - TAB5644 "Elproduktion efter produktionsslag. Månad 2017M01–" → el-produktion-manad (hela Sverige)
 * - TAB78 "Elproduktion och elanvändning efter elområde. Månad 2021M01–" → el-produktion-manad, varianter per elområde
 */
import type { Fetcher } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { checkAreasSumToTotal, ELOMRADEN } from '../lib/elomraden.ts';
import { groupPeriods, type Group } from '../lib/groups.ts';
import { fetchPxTable, jsonStatToRecords, normalizePeriod, scbProductUrl, SCB_LICENSE } from '../lib/pxweb.ts';

const YEAR_TABLE = 'TAB1010';
const MONTH_TABLE = 'TAB5644';
const AREA_TABLE = 'TAB78';

/**
 * TAB78 per elområde. Nycklarna för vatten-, kärn-, vind- och solkraft är desamma som i TAB5644 (MONTH_TYPES) så
 * att kraftslagen får samma färg; TAB78 delar inte värmekraften i förnybar/icke förnybar (egen nyckel).
 */
const AREA_TYPES: { code: string; key: string; label: string; colorKey?: string }[] = [
  { code: 'Vattenkraft', key: 'Vattenkraft', label: 'Vattenkraft' },
  { code: 'Kärnkraft', key: 'Karnkraft', label: 'Kärnkraft' },
  { code: 'Vinkraft', key: 'Vindkraft', label: 'Vindkraft' },
  { code: 'Solkraft', key: 'Solkraft', label: 'Solkraft' },
  // Inte uppdelad per elområde – samma färg som "Värmekraft, förnybar" (den största delen) för hela Sverige
  { code: 'Värmekraftverk', key: 'Varmekraft', label: 'Värmekraft', colorKey: 'VarmekrF' },
];

/** TAB1010, nettoproduktion. Ordning = staplingsordning nerifrån. Import ingår inte (det är inte produktion). */
const YEAR_GROUPS: Group[] = [
  { key: 'vatten', label: 'Vattenkraft', codes: ['Vattenkraft', 'Pumpkraft'] },
  { key: 'karn', label: 'Kärnkraft', codes: ['Karnkraft'] },
  { key: 'vind', label: 'Vindkraft', codes: ['Vind'] },
  { key: 'sol', label: 'Solkraft', codes: ['sol'] },
  { key: 'kraftvarme', label: 'Kraftvärme (fjärrvärme)', codes: ['Kraftvf'] },
  { key: 'mottryck', label: 'Industriellt mottryck', codes: ['Kraftvi'] },
  { key: 'kondens', label: 'Kondenskraft och gasturbiner', codes: ['Kondens', 'Gast'] },
];

/** TAB5644. Ordning = staplingsordning nerifrån och färgordning, gemensam för alla eldiagram: vatten, kärn, vind, sol, värme. */
const MONTH_TYPES: { code: string; label: string }[] = [
  { code: 'Vattenkraft', label: 'Vattenkraft' },
  { code: 'Karnkraft', label: 'Kärnkraft' },
  { code: 'Vindkraft', label: 'Vindkraft' },
  { code: 'Solkraft', label: 'Solkraft' },
  { code: 'VarmekrF', label: 'Värmekraft, förnybar' },
  { code: 'VarmekrEjF', label: 'Värmekraft, ej förnybar' },
];

export const el: Fetcher = {
  name: 'el',
  produces: ['el-produktion-kraftslag', 'el-produktion-manad'],
  async run() {
    const fetchedAt = now();

    // --- Helår sedan 1986 (TAB1010) ---
    const year = await fetchPxTable(YEAR_TABLE, {
      Prodslag: ['Tot', 'Imp', ...YEAR_GROUPS.flatMap((g) => g.codes)],
      ContentsCode: ['EN0105A4'], // netto
      Tid: '*',
    });
    const yRecords = jsonStatToRecords(year.data);
    const years = [...new Set(yRecords.map((r) => r.codes.Tid!))].sort();
    const yVal = (code: string, y: string) =>
      yRecords.find((r) => r.codes.Prodslag === code && r.codes.Tid === y)?.value ?? null;
    // Kontroll: produktionen ska vara total tillförsel minus import
    const grouped = groupPeriods(YEAR_GROUPS, years, yVal, {
      label: 'Elproduktion',
      total: (y) => (yVal('Tot', y) ?? 0) - (yVal('Imp', y) ?? 0),
    });

    // --- Månad sedan 2017 (TAB5644) ---
    const month = await fetchPxTable(MONTH_TABLE, {
      Produktionsslag: ['Total', ...MONTH_TYPES.map((t) => t.code)],
      ContentsCode: ['000004DF'],
      Tid: '*',
    });
    const mRecords = jsonStatToRecords(month.data);
    const months = [...new Set(mRecords.map((r) => r.codes.Tid!))].sort();
    const mVal = (type: string, m: string) =>
      mRecords.find((r) => r.codes.Produktionsslag === type && r.codes.Tid === m)?.value ?? null;
    groupPeriods(
      MONTH_TYPES.map((t) => ({ key: t.code, label: t.label, codes: [t.code] })),
      months,
      mVal,
      { label: 'Elproduktion per månad', total: (m) => mVal('Total', m), tolerance: 0.01 },
    );

    // --- Månad per elområde sedan 2021 (TAB78) ---
    const area = await fetchPxTable(AREA_TABLE, {
      ProdAnv: ['Produktion', ...AREA_TYPES.map((t) => t.code)],
      Elomrade: ELOMRADEN.map((e) => e.key),
      ContentsCode: ['00000023'],
      Tid: '*',
    });
    const aRecords = jsonStatToRecords(area.data);
    const aMonths = [...new Set(aRecords.map((r) => r.codes.Tid!))].sort();
    const aIndex = new Map(aRecords.map((r) => [`${r.codes.Elomrade}|${r.codes.ProdAnv}|${r.codes.Tid}`, r.value]));
    const aVal = (se: string, code: string, m: string) => aIndex.get(`${se}|${code}|${m}`) ?? null;
    for (const e of ELOMRADEN) {
      // Kontroll: kraftslagen summerar till områdets produktion (varje kraftslag avrundat till hela GWh)
      groupPeriods(
        AREA_TYPES.map((t) => ({ key: t.key, label: t.label, codes: [t.code] })),
        aMonths,
        (code, m) => aVal(e.key, code, m),
        { label: `Elproduktion ${e.key}`, total: (m) => aVal(e.key, 'Produktion', m), absolute: 3 },
      );
    }
    // Kontroll: elområdena summerar till rikets produktion i TAB5644 för de månader båda tabellerna har
    checkAreasSumToTotal(
      'Elproduktion per elområde',
      ['Produktion'],
      aMonths.filter((m) => months.includes(m)),
      (se, _k, m) => (se === null ? mVal('Total', m) : aVal(se, 'Produktion', m)),
      4,
    );

    return [
      {
        id: 'el-produktion-kraftslag',
        title: 'Elproduktion per kraftslag sedan 1986',
        description: 'Sveriges nettoproduktion av el per år, fördelad på kraftslag.',
        category: 'el',
        unit: 'TWh',
        frequency: 'year',
        source: {
          org: 'SCB',
          producer: 'Energimyndigheten',
          name: 'Eltillförsel i Sverige efter produktionsslag. År 1986–',
          url: scbProductUrl(year.data),
          apiUrl: year.apiUrl,
          tableId: YEAR_TABLE,
          license: SCB_LICENSE,
          updated: year.data.updated,
        },
        fetchedAt,
        chart: { type: 'stacked-bar', yFromZero: true, decimals: 1 },
        notes: [
          'Nettoproduktion (efter kraftverkens egenanvändning), omräknad från GWh till TWh. Import ingår inte.',
          'Vattenkraft inkluderar pumpkraft (nettot av pumpkraft är litet och kan vara negativt).',
          'Kontroll: kraftslagen summerar till källans totala tillförsel minus import för varje år.',
          'Vindkraft redovisas i källan från 1993 och solkraft från 2011; tidigare år saknar uppgift.',
          'Solkraft skattas av SCB/Energimyndigheten utifrån nätbolagens uppgifter och inkluderar beräknad egenanvänd produktion.',
        ],
        series: YEAR_GROUPS.map((g) => ({
          key: g.key,
          label: g.label,
          points: years.map((y) => {
            const v = grouped.get(g.key)!.get(y)!;
            return { t: y, v: v === null ? null : Math.round(v / 100) / 10 };
          }),
        })),
      },
      {
        id: 'el-produktion-manad',
        title: 'Elproduktion per månad',
        description: 'Månatlig nettoproduktion av el per kraftslag. Här syns årstidsvariationen tydligt.',
        category: 'el',
        unit: 'GWh',
        frequency: 'month',
        source: {
          org: 'SCB',
          producer: 'Energimyndigheten',
          name: 'Elproduktion efter produktionsslag. Månad 2017M01–',
          url: scbProductUrl(month.data),
          apiUrl: month.apiUrl,
          tableId: MONTH_TABLE,
          license: SCB_LICENSE,
          updated: month.data.updated,
        },
        fetchedAt,
        chart: { type: 'stacked-area', yFromZero: true },
        notes: [
          'De senaste månaderna kan vara preliminära och revideras av SCB.',
          'Vattenkraft inkluderar pumpkraft. Värmekraft omfattar kraftvärme, industriellt mottryck och kondenskraft.',
          `Elområdena (menyn) kommer från SCB ${AREA_TABLE} och finns från 2021. Där är värmekraften inte uppdelad på förnybar och icke förnybar. Kontroll: kraftslagen summerar till områdets produktion och områdena till rikets produktion i ${MONTH_TABLE}.`,
        ],
        extraSources: [
          {
            org: 'SCB',
            producer: 'Energimyndigheten',
            name: 'Elproduktion och elanvändning efter elområde. Månad 2021M01–',
            url: scbProductUrl(area.data),
            apiUrl: area.apiUrl,
            tableId: AREA_TABLE,
            license: SCB_LICENSE,
            updated: area.data.updated,
          },
        ],
        variants: {
          label: 'Område',
          defaultLabel: 'Hela Sverige',
          options: ELOMRADEN.map((e) => ({
            key: e.key,
            label: e.label,
            note: 'Per elområde finns data från 2021; värmekraften är inte uppdelad på förnybar och icke förnybar.',
            series: AREA_TYPES.map((t) => ({
              key: t.key,
              label: t.label,
              ...(t.colorKey ? { colorKey: t.colorKey } : {}),
              points: aMonths.map((m) => ({ t: normalizePeriod(m), v: aVal(e.key, t.code, m) })),
            })),
          })),
        },
        series: MONTH_TYPES.map((t) => ({
          key: t.code,
          label: t.label,
          points: months.map((m) => ({ t: normalizePeriod(m), v: mVal(t.code, m) })),
        })),
      },
    ];
  },
};
