/**
 * Elhandel med andra länder – SCB TAB5930 "Bruttoöverföring av el till och från andra länder. Månad 2019M01–"
 * (statistiken tas fram av Energimyndigheten).
 * Producerar: el-handel-land (nettoexport per land och år), el-handel-manad (import och export per månad)
 */
import type { Fetcher } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { completeYears, groupPeriods } from '../lib/groups.ts';
import { fetchPxTable, jsonStatToRecords, normalizePeriod, scbProductUrl, SCB_LICENSE } from '../lib/pxweb.ts';

const TABLE = 'TAB5930';
const COUNTRIES = [
  { key: 'Norge', label: 'Norge' },
  { key: 'Finland', label: 'Finland' },
  { key: 'Danmark', label: 'Danmark' },
  { key: 'Tyskland', label: 'Tyskland' },
  { key: 'Polen', label: 'Polen' },
  { key: 'Litauen', label: 'Litauen' },
];

export const elHandel: Fetcher = {
  name: 'el-handel',
  produces: ['el-handel-land', 'el-handel-manad'],
  async run() {
    const { data, apiUrl } = await fetchPxTable(TABLE, { Land: '*', ContentsCode: ['000005J8'], Tid: '*' });
    const records = jsonStatToRecords(data);
    const months = [...new Set(records.map((r) => r.codes.Tid!))].sort();
    const val = (code: string, m: string) => records.find((r) => r.codes.Land === code && r.codes.Tid === m)?.value ?? null;

    // Kontroll: länderna summerar till total import respektive export varje månad. Varje land är avrundat till
    // hela GWh i källan, så summan kan avvika med upp till 6 × 0,5 = 3 GWh.
    for (const dir of ['Import', 'Export'] as const) {
      groupPeriods(
        COUNTRIES.map((c) => ({ key: c.key, label: c.label, codes: [`${dir}${c.key}`] })),
        months,
        val,
        { label: `El${dir.toLowerCase()}`, total: (m) => val(dir === 'Import' ? 'totimp' : 'totexp', m), absolute: 3 },
      );
    }

    const full = completeYears(months);
    const yearSum = (code: string, y: string) => full.get(y)!.reduce((a, m) => a + (val(code, m) ?? 0), 0);
    const twh = (gwh: number) => Math.round(gwh / 100) / 10;

    const source = {
      org: 'SCB',
      producer: 'Energimyndigheten',
      name: 'Bruttoöverföring av el till och från andra länder. Månad 2019M01–',
      url: scbProductUrl(data),
      apiUrl,
      tableId: TABLE,
      license: SCB_LICENSE,
      updated: data.updated,
    };
    const fetchedAt = now();
    const common = [
      'Import och export inkluderar transitering genom Sverige (t.ex. el från Norge som går vidare till Finland); slingkraft är exkluderad.',
    ];

    return [
      {
        id: 'el-handel-land',
        title: 'Nettoexport av el per land',
        description: 'Export minus import av el per land och år. Positivt värde = Sverige exporterar mer än det importerar.',
        category: 'el',
        unit: 'TWh',
        frequency: 'year',
        source,
        fetchedAt,
        chart: { type: 'stacked-bar', yFromZero: true, decimals: 1 },
        notes: [
          'Export minus import, summerat över årets tolv månader. Innevarande år visas först när alla månader finns.',
          'Staplarna summerar till Sveriges totala nettoexport (negativa delar räknas av).',
          ...common,
        ],
        series: COUNTRIES.map((c) => ({
          key: c.key,
          label: c.label,
          points: [...full.keys()].map((y) => ({ t: y, v: twh(yearSum(`Export${c.key}`, y) - yearSum(`Import${c.key}`, y)) })),
        })),
      },
      {
        id: 'el-handel-manad',
        title: 'Import och export av el per månad',
        description: 'Hur mycket el Sverige exporterar respektive importerar varje månad.',
        category: 'el',
        unit: 'GWh',
        frequency: 'month',
        source,
        fetchedAt,
        chart: { type: 'line', yFromZero: true },
        notes: ['De senaste månaderna kan vara preliminära och revideras.', ...common],
        series: [
          { key: 'export', label: 'Export', points: months.map((m) => ({ t: normalizePeriod(m), v: val('totexp', m) })) },
          { key: 'import', label: 'Import', points: months.map((m) => ({ t: normalizePeriod(m), v: val('totimp', m) })) },
        ],
      },
    ];
  },
};
