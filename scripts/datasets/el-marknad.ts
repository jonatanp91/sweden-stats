/**
 * Elpriser och installerad effekt – SCB (Energimyndigheten).
 * - TAB4310 "Priser på el för hushåll efter förbrukarkategori. Halvår 2014H2–" → el-pris-hushall (prisets delar),
 *   el-pris-kategori (totalpris per förbrukarkategori)
 * - TAB4063 "Bruttoproduktion, installerad effekt samt antal anläggningar fördelat på elområde. År 2015–"
 *   → el-effekt (installerad effekt per kraftslag)
 */
import type { Fetcher } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { checkAreasSumToTotal, ELOMRADEN } from '../lib/elomraden.ts';
import { groupPeriods } from '../lib/groups.ts';
import { fetchPxTable, jsonStatToRecords, scbProductUrl, SCB_LICENSE } from '../lib/pxweb.ts';

const PRICE_TABLE = 'TAB4310';
const POWER_TABLE = 'TAB4063';

/** Prisets delar (öre/kWh). Ordning = staplingsordning nerifrån. Summan = totalpris. */
const PARTS = [
  { code: '000006WO', key: 'handel', label: 'Elhandelspris' },
  { code: '000006WP', key: 'nat', label: 'Elnätspris' },
  { code: '0000070Q', key: 'skatt', label: 'Energiskatt på el' },
  { code: '000006WR', key: 'moms', label: 'Moms' },
];
const TOTAL = '000006WS';
/** Kategorin vars prisdelar visas (årlig förbrukning). */
const MAIN_CATEGORY = 'DD';
/** Kategorier i jämförelsen. "Mindre än 1 000 kWh" utelämnas: SCB varnar för missvisande högt pris per kWh. */
const CATEGORIES = [
  { code: 'DB', label: '1 000–2 499 kWh/år' },
  { code: 'DC', label: '2 500–4 999 kWh/år' },
  { code: 'DD', label: '5 000–14 999 kWh/år' },
  { code: 'DE', label: '15 000 kWh/år eller mer' },
];

const POWER_TYPES = [
  { code: 'Vattenkraft', label: 'Vattenkraft' },
  { code: 'Karnkraft', label: 'Kärnkraft' },
  { code: 'Vind', label: 'Vindkraft' },
  { code: 'sol', label: 'Solkraft' },
  { code: 'Konv', label: 'Värmekraft' },
];

export const elMarknad: Fetcher = {
  name: 'el-marknad',
  produces: ['el-pris-hushall', 'el-pris-kategori', 'el-effekt'],
  async run() {
    const fetchedAt = now();

    // --- Elpriser för hushåll (TAB4310) ---
    const price = await fetchPxTable(PRICE_TABLE, {
      Kategorikwh: CATEGORIES.map((c) => c.code),
      ContentsCode: [...PARTS.map((p) => p.code), TOTAL],
      Tid: '*',
    });
    const pRecords = jsonStatToRecords(price.data);
    const halves = [...new Set(pRecords.map((r) => r.codes.Tid!))].sort();
    const pVal = (cat: string, content: string, t: string) =>
      pRecords.find((r) => r.codes.Kategorikwh === cat && r.codes.ContentsCode === content && r.codes.Tid === t)?.value ?? null;
    // Kontroll: delarna summerar till totalpriset i varje kategori (delarna är avrundade till två decimaler)
    for (const c of CATEGORIES) {
      groupPeriods(
        PARTS.map((p) => ({ key: p.key, label: p.label, codes: [p.code] })),
        halves,
        (code, t) => pVal(c.code, code, t),
        { label: `Elpris ${c.label}`, total: (t) => pVal(c.code, TOTAL, t), absolute: 0.05 },
      );
    }
    const priceSource = {
      org: 'SCB',
      producer: 'Energimyndigheten',
      name: 'Priser på el för hushåll efter förbrukarkategori. Halvår 2014H2–',
      url: scbProductUrl(price.data),
      apiUrl: price.apiUrl,
      tableId: PRICE_TABLE,
      license: SCB_LICENSE,
      updated: price.data.updated,
    };
    const priceNotes = [
      'Genomsnittspriser per halvår i öre/kWh enligt SCB:s prisstatistik.',
      'Från 2020 viktar SCB priserna efter företagens storlek; jämförelser före och efter 2020 ska göras med försiktighet.',
    ];

    // --- Installerad effekt (TAB4063) ---
    const power = await fetchPxTable(POWER_TABLE, {
      Elomrade: ['00', ...ELOMRADEN.map((e) => e.key)],
      Kraftslag: POWER_TYPES.map((t) => t.code),
      ContentsCode: ['000006HP'],
      Tid: '*',
    });
    const wRecords = jsonStatToRecords(power.data);
    const years = [...new Set(wRecords.map((r) => r.codes.Tid!))].sort();
    const wVal = (type: string, y: string, area = '00') =>
      wRecords.find((r) => r.codes.Elomrade === area && r.codes.Kraftslag === type && r.codes.Tid === y)?.value ?? null;
    // Kontroll: elområdena summerar till riket (varje område avrundat till hela MW). Känd avvikelse i SCB:s tabell:
    // värmekraft 2015 summerar till 7 751 MW i områdena men 7 551 MW för riket (redovisas i noterna).
    checkAreasSumToTotal('Installerad effekt', POWER_TYPES.map((t) => t.code), years, (a, k, y) => wVal(k, y, a ?? '00'), 2, {
      'Konv|2015': 200,
    });
    const gw = (mw: number | null) => (mw === null ? null : Math.round(mw / 100) / 10);

    return [
      {
        id: 'el-pris-hushall',
        title: 'Vad hushållens elpris består av',
        description:
          'Genomsnittligt elpris för hushåll som använder 5 000–14 999 kWh per år, uppdelat på elhandel, elnät, energiskatt och moms.',
        category: 'el',
        unit: 'öre/kWh',
        frequency: 'halfyear',
        source: priceSource,
        fetchedAt,
        chart: { type: 'stacked-bar', yFromZero: true, decimals: 1 },
        notes: [
          ...priceNotes,
          'Kontroll: delarna summerar till SCB:s totalpris för varje halvår.',
          'Elhandelspriset betalas till elhandlaren och elnätspriset till nätägaren; energiskatt och moms går till staten.',
        ],
        series: PARTS.map((p) => ({
          key: p.key,
          label: p.label,
          points: halves.map((t) => ({ t, v: pVal(MAIN_CATEGORY, p.code, t) })),
        })),
      },
      {
        id: 'el-pris-kategori',
        title: 'Elpris för hushåll efter förbrukning',
        description: 'Totalpris (inkl. nät, skatt och moms) per kWh för hushåll med olika stor årlig elförbrukning.',
        category: 'el',
        unit: 'öre/kWh',
        frequency: 'halfyear',
        source: priceSource,
        fetchedAt,
        chart: { type: 'line', yFromZero: true, decimals: 1 },
        notes: [
          ...priceNotes,
          'Kategorin "mindre än 1 000 kWh" visas inte: den innehåller anläggningar med ingen eller mycket låg förbrukning, vilket enligt SCB ger ett missvisande högt pris per kWh. Den finns i SCB:s tabell.',
        ],
        series: CATEGORIES.map((c) => ({
          key: c.code,
          label: c.label,
          points: halves.map((t) => ({ t, v: pVal(c.code, TOTAL, t) })),
        })),
      },
      {
        id: 'el-effekt',
        title: 'Installerad effekt per kraftslag',
        description: 'Den samlade generatoreffekten i Sveriges kraftverk – hur mycket el som kan produceras samtidigt.',
        category: 'el',
        unit: 'GW',
        frequency: 'year',
        source: {
          org: 'SCB',
          producer: 'Energimyndigheten',
          name: 'Bruttoproduktion, installerad effekt samt antal anläggningar fördelat på elområde. År 2015–',
          url: scbProductUrl(power.data),
          apiUrl: power.apiUrl,
          tableId: POWER_TABLE,
          license: SCB_LICENSE,
          updated: power.data.updated,
        },
        fetchedAt,
        chart: { type: 'stacked-bar', yFromZero: true, decimals: 1 },
        notes: [
          'Installerad generatoreffekt, omräknad från MW till GW.',
          'Effekt är inte produktion: vind- och solkraft producerar bara när det blåser eller är soligt, så deras andel av effekten är större än av den producerade elen.',
          'Vattenkraft inkluderar pumpkraft. Värmekraft omfattar industriellt mottryck, kraftvärme, kondenskraft och gasturbiner.',
          'Solkraft saknar uppgift för 2015 i källan.',
          'Välj elområde i menyn. Kontroll: elområdena summerar till riket för varje kraftslag och år (±2 MW avrundning). Undantag i källan: värmekraft 2015 är 7 551 MW för riket men 7 751 MW summerat över elområdena.',
        ],
        variants: {
          label: 'Område',
          defaultLabel: 'Hela Sverige',
          options: ELOMRADEN.map((e) => ({
            key: e.key,
            label: e.label,
            series: POWER_TYPES.map((t) => ({
              key: t.code,
              label: t.label,
              points: years.map((y) => ({ t: y, v: gw(wVal(t.code, y, e.key)) })),
            })),
          })),
        },
        series: POWER_TYPES.map((t) => ({
          key: t.code,
          label: t.label,
          points: years.map((y) => ({ t: y, v: gw(wVal(t.code, y)) })),
        })),
      },
    ];
  },
};
