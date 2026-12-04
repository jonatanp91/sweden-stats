/**
 * Timvis elproduktion och elförbrukning per elområde – eSett Open Data (EXP16 produktion, EXP15 förbrukning).
 * Svenska kraftnät publicerar inte längre denna statistik i Mimer utan hänvisar till eSett.
 * Producerar: el-timvis-produktion (hela Sverige per kraftslag), el-timvis-omraden (produktion minus förbrukning
 * per elområde). Båda visar de senaste 14 hela dygnen vid hämtningen.
 */
import type { Fetcher } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { esettUrl, ESETT_LICENSE, fetchEsett, findSpikes, SE_AREAS, toHourly } from '../lib/esett.ts';
import { formatPeriod } from '../../src/lib/format.ts';
import { ELOMRADEN } from '../lib/elomraden.ts';

const DAYS = 14;
const HOURS = DAYS * 24;

/** eSetts produktionsfält → serier. Ordning = staplingsordning nerifrån. Summan ska vara fältet total. */
const TYPES = [
  { key: 'vatten', label: 'Vattenkraft', fields: ['hydro'] },
  { key: 'karn', label: 'Kärnkraft', fields: ['nuclear'] },
  { key: 'vind', label: 'Vindkraft', fields: ['wind', 'windOffshore'] },
  { key: 'sol', label: 'Solkraft', fields: ['solar'] },
  { key: 'varme', label: 'Värmekraft', fields: ['thermal'] },
  { key: 'ovrigt', label: 'Övrigt (inkl. energilager)', fields: ['other', 'energyStorage'] },
];
const AREAS = Object.keys(SE_AREAS) as (keyof typeof SE_AREAS)[];

export const elTimvis: Fetcher = {
  name: 'el-timvis',
  produces: ['el-timvis-produktion', 'el-timvis-omraden'],
  async run() {
    const end = new Date();
    const start = new Date(end.getTime() - (DAYS + 3) * 86_400_000);
    start.setUTCHours(0, 0, 0, 0);

    const prodUrls: string[] = [];
    const prod = new Map<string, Map<string, Map<string, number>>>(); // område → fält → timme → MWh
    const cons = new Map<string, Map<string, number>>(); // område → timme → MWh (positiv)
    // Timmar med uppenbart felaktiga kvartsvärden i källan (se findSpikes) – visas som "saknas"
    const badProd = new Map<string, Set<string>>();
    const badCons = new Map<string, Set<string>>();
    for (const se of AREAS) {
      const pUrl = esettUrl('EXP16/Volumes', SE_AREAS[se], start, end);
      prodUrls.push(pUrl);
      const pRows = await fetchEsett(pUrl);
      const fields = new Map<string, Map<string, number>>();
      const bad = new Set<string>();
      for (const f of ['total', ...TYPES.flatMap((t) => t.fields)]) {
        fields.set(f, toHourly(pRows, f));
        for (const h of findSpikes(pRows, f)) bad.add(h);
      }
      prod.set(se, fields);
      badProd.set(se, bad);
      const cRows = await fetchEsett(esettUrl('EXP15/Consumption', SE_AREAS[se], start, end));
      badCons.set(se, findSpikes(cRows, 'total'));
      // Förbrukningen redovisas som negativ energi (uttag ur nätet)
      cons.set(se, new Map([...toHourly(cRows, 'total')].map(([h, v]) => [h, -v])));
    }

    // Timmar där produktion och förbrukning finns för alla elområden; de senaste 14 dygnen
    const all = [...prod.get('SE1')!.get('total')!.keys()]
      .filter((h) => AREAS.every((se) => prod.get(se)!.get('total')!.has(h) && cons.get(se)!.has(h)))
      .sort();
    if (all.length < HOURS) throw new Error(`eSett: bara ${all.length} kompletta timmar, behöver ${HOURS}`);
    const hours = all.slice(-HOURS);

    const fieldSum = (se: string, fields: string[], h: string) =>
      fields.reduce((a, f) => a + (prod.get(se)!.get(f)!.get(h) ?? 0), 0);
    // Kontroll: kraftslagen summerar till eSetts total för varje område och timme
    for (const se of AREAS) {
      for (const h of hours) {
        const sum = TYPES.reduce((a, t) => a + fieldSum(se, t.fields, h), 0);
        const total = prod.get(se)!.get('total')!.get(h)!;
        if (Math.abs(sum - total) > Math.max(Math.abs(total) * 0.001, 0.5)) {
          throw new Error(`eSett ${se} ${h}: kraftslagen (${sum}) avviker från total (${total})`);
        }
      }
    }

    const r = (v: number) => Math.round(v);
    const prodBad = (h: string) => AREAS.some((se) => badProd.get(se)!.has(h));
    const areaBad = (se: string, h: string) => badProd.get(se)!.has(h) || badCons.get(se)!.has(h);
    const excluded = AREAS.flatMap((se) =>
      hours
        .filter((h) => areaBad(se, h))
        .map((h) => `${se} ${formatPeriod(h)} (${badProd.get(se)!.has(h) ? 'produktion' : 'förbrukning'})`),
    );
    const excludedNote = excluded.length
      ? [
          `Uppenbart felaktiga värden i källan har sorterats bort och visas som saknade: ${excluded.join('; ')}. En timme sorteras bort när en kvart är mer än tre gånger större eller mindre än både kvarten före och kvarten efter. eSett kan rätta sådana fel i efterhand.`,
        ]
      : ['Hämtaren sorterar bort timmar med uppenbart felaktiga kvartsvärden (en kvart som är mer än tre gånger större eller mindre än båda grannkvartarna); vid den senaste hämtningen fanns inga.'];
    const source = {
      org: 'eSett',
      name: 'eSett Open Data – produktion per elområde och kraftslag (EXP16)',
      url: 'https://opendata.esett.com/production',
      apiUrl: prodUrls[0]!,
      license: ESETT_LICENSE,
    };
    const consSource = {
      org: 'eSett',
      name: 'eSett Open Data – förbrukning per elområde (EXP15)',
      url: 'https://opendata.esett.com/consumption',
      apiUrl: esettUrl('EXP15/Consumption', SE_AREAS.SE3, start, end),
      license: ESETT_LICENSE,
    };
    const fetchedAt = now();
    const common = [
      `Avräknad energi per timme (summa av fyra kvartsvärden) för de senaste ${DAYS} hela dygnen när datan hämtades. MWh per timme motsvarar medeleffekten i MW.`,
      'Tidsaxeln visar svensk tid.',
      'Sajten hämtar ny data automatiskt en gång per dygn (på morgonen); "Hämtad" visar senaste hämtningen.',
    ];

    return [
      {
        id: 'el-timvis-produktion',
        title: 'Elproduktion timme för timme',
        description: `Sveriges elproduktion per kraftslag under de senaste ${DAYS} dygnen. Här syns hur vind- och solkraft varierar över dygnet och mellan dagar.`,
        category: 'el',
        unit: 'MWh per timme',
        frequency: 'hour',
        source,
        fetchedAt,
        chart: { type: 'stacked-area', yFromZero: true },
        notes: [
          ...common,
          'Hela Sverige = summan av elområdena SE1–SE4; välj ett elområde i menyn. Kontroll: kraftslagen summerar till eSetts total för varje område och timme.',
          'Övrigt omfattar ospecificerad produktion och energilager (t.ex. batterier).',
          ...excludedNote,
        ],
        variants: {
          label: 'Område',
          defaultLabel: 'Hela Sverige',
          options: ELOMRADEN.map((e) => ({
            key: e.key,
            label: e.label,
            series: TYPES.map((t) => ({
              key: t.key,
              label: t.label,
              points: hours.map((h) => ({ t: h, v: badProd.get(e.key)!.has(h) ? null : r(fieldSum(e.key, t.fields, h)) })),
            })),
          })),
        },
        series: TYPES.map((t) => ({
          key: t.key,
          label: t.label,
          points: hours.map((h) => ({
            t: h,
            v: prodBad(h) ? null : r(AREAS.reduce((a, se) => a + fieldSum(se, t.fields, h), 0)),
          })),
        })),
      },
      {
        id: 'el-timvis-omraden',
        title: 'Elöverskott och elunderskott per elområde, timme för timme',
        description:
          'Produktion minus förbrukning i varje elområde. Över noll producerar området mer än det förbrukar; under noll behöver det el från andra områden eller länder.',
        category: 'el',
        unit: 'MWh per timme',
        frequency: 'hour',
        source,
        extraSources: [consSource],
        fetchedAt,
        chart: { type: 'line' },
        notes: [
          ...common,
          'Förbrukningen är eSetts avräknade förbrukning (timmätt och schablonavräknad). Skillnaden ska läsas som ett ungefärligt över- eller underskott – den är inte exakt lika med överföringen mellan områden.',
          ...excludedNote,
        ],
        series: AREAS.map((se) => ({
          key: se,
          label: se,
          points: hours.map((h) => ({
            t: h,
            v: areaBad(se, h) ? null : r(prod.get(se)!.get('total')!.get(h)! - cons.get(se)!.get(h)!),
          })),
        })),
      },
    ];
  },
};
