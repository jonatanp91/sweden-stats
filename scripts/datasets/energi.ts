/**
 * Energi – Energimyndighetens statistikdatabas (årlig energibalans, EN0202).
 * - EN0202_A "Energibalans, 2005–" → energi-balans (Sankey: tillförsel per energivara → användning)
 * - EN0202_1 "Total energitillförsel per energivara fr.o.m. 1970" → energi-tillforsel
 * - EN0202_7 "Slutlig energianvändning per sektor fr.o.m. 1970" → energi-slutlig-sektor
 */
import type { FlowYear } from '../../src/lib/types.ts';
import type { Fetcher } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { BASE_NODES, buildEnergyBalance, ROW, TOP_LEVEL_CARRIERS } from '../lib/energibalans.ts';
import { EM_LICENSE, fetchEmTable } from '../lib/energimyndigheten.ts';
import { groupPeriods, type Group } from '../lib/groups.ts';
import { jsonStatToRecords } from '../lib/pxweb.ts';

const BALANCE = 'Officiell_energistatistik/Arlig_energibalans/Balanser/EN0202_A.px';
const SUPPLY = 'Officiell_energistatistik/Arlig_energibalans/Total_tillforsel_och_total_anvandning_av_energi/EN0202_1.px';
const FINAL = 'Officiell_energistatistik/Arlig_energibalans/Total_slutlig_energianvandning/EN0202_7.px';
const GWH = '1'; // variabeln Enhet i EN0202_A

/** EN0202_1: 12 energivaror → 8 serier. Ordning = staplingsordning nerifrån. Summan = Totalt (kod 11). */
const SUPPLY_GROUPS: Group[] = [
  { key: 'karn', label: 'Kärnbränsle', codes: ['5'] },
  { key: 'olja', label: 'Råolja och oljeprodukter', codes: ['2'] },
  { key: 'bio', label: 'Biobränslen', codes: ['0'] },
  { key: 'vatten', label: 'Vattenkraft', codes: ['7'] },
  { key: 'vindsol', label: 'Vind- och solkraft', codes: ['8', '9'] },
  { key: 'kolgas', label: 'Kol, koks och naturgas', codes: ['1', '3'] },
  { key: 'ovrigt', label: 'Övriga bränslen och primär värme', codes: ['4', '6'] },
  { key: 'el', label: 'Elimport minus elexport', codes: ['10'] },
];

const SECTORS = [
  { code: '0', key: 'industri', label: 'Industri' },
  { code: '1', key: 'transport', label: 'Transporter' },
  { code: '2', key: 'bostader', label: 'Bostäder, service m.m.' },
];

const twh = (v: number | null, d = 1) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);

export const energi: Fetcher = {
  name: 'energi',
  produces: ['energi-balans', 'energi-tillforsel', 'energi-slutlig-sektor'],
  async run() {
    const fetchedAt = now();

    // --- Energibalans (EN0202_A) ---
    const rows = Object.values(ROW);
    const bal = await fetchEmTable(BALANCE, {
      År: '*',
      Balansrad: rows,
      Energivara: ['0', ...TOP_LEVEL_CARRIERS],
      Enhet: [GWH],
    });
    const bRecords = jsonStatToRecords(bal.data);
    const balYears = [...new Set(bRecords.map((r) => r.labels['År']!))].sort();
    const bIndex = new Map(bRecords.map((r) => [`${r.labels['År']}|${r.codes.Balansrad}|${r.codes.Energivara}`, r.value]));
    const yearData: FlowYear[] = [];
    const extraNodes = new Map<string, (typeof BASE_NODES)[number]>();
    for (const y of balYears) {
      const res = buildEnergyBalance((row, c) => {
        const gwh = bIndex.get(`${y}|${row}|${c}`);
        return gwh === null || gwh === undefined ? null : gwh / 1000;
      }, y);
      for (const n of res.extraNodes) extraNodes.set(n.id, n);
      const round = (x: number) => Math.round(x * 1000) / 1000;
      yearData.push({
        year: y,
        values: { SE: Object.fromEntries(Object.entries(res.values).map(([k, x]) => [k, round(x)])) },
        keyFigures: {
          SE: {
            tillforsel: round(res.figures.tillforsel),
            slutlig: round(res.figures.slutlig),
            forluster: round(res.figures.forluster),
            elnetto: round(res.figures.elnetto),
          },
        },
      });
    }
    // Tillkomna noder (nettoexport av el, statistisk differens) placeras sist på sin sida
    const nodes = [...BASE_NODES, ...extraNodes.values()];
    const balSource = {
      org: 'Energimyndigheten',
      name: 'Energibalans, 2005– (EN0202_A)',
      url: bal.webUrl,
      apiUrl: bal.apiUrl,
      tableId: 'EN0202_A',
      license: EM_LICENSE,
      updated: bal.data.updated,
    };

    // --- Tillförsel per energivara sedan 1970 (EN0202_1) ---
    const sup = await fetchEmTable(SUPPLY, { År: '*', Energivara: '*' });
    const sRecords = jsonStatToRecords(sup.data);
    const supYears = [...new Set(sRecords.map((r) => r.labels['År']!))].sort();
    const sIndex = new Map(sRecords.map((r) => [`${r.labels['År']}|${r.codes.Energivara}`, r.value]));
    const sVal = (c: string, y: string) => sIndex.get(`${y}|${c}`) ?? null;
    const supply = groupPeriods(SUPPLY_GROUPS, supYears, sVal, {
      label: 'Energitillförsel',
      total: (y) => sVal('11', y),
      absolute: 0.01,
    });

    // --- Slutlig användning per sektor sedan 1970 (EN0202_7) ---
    const fin = await fetchEmTable(FINAL, { År: '*', Sektor: '*' });
    const fRecords = jsonStatToRecords(fin.data);
    const finYears = [...new Set(fRecords.map((r) => r.labels['År']!))].sort();
    const fIndex = new Map(fRecords.map((r) => [`${r.labels['År']}|${r.codes.Sektor}`, r.value]));
    const fVal = (c: string, y: string) => fIndex.get(`${y}|${c}`) ?? null;
    groupPeriods(
      SECTORS.map((s) => ({ key: s.key, label: s.label, codes: [s.code] })),
      finYears,
      fVal,
      { label: 'Slutlig energianvändning', total: (y) => fVal('3', y), absolute: 0.01 },
    );

    const latest = balYears[balYears.length - 1]!;
    const sourceNotes = (data: { note?: string[] }) =>
      (data.note ?? []).flatMap((n) => n.split(/\r?\n/)).map((n) => n.trim()).filter(Boolean).map((n) => `Energimyndigheten: ${n}`);

    return [
      {
        output: 'flow',
        meta: {
          kind: 'flow',
          id: 'energi-balans',
          title: 'Sveriges energibalans: varifrån energin kommer och vart den tar vägen',
          description:
            'Till vänster all energi som tillförs Sverige under ett år, per energivara. Till höger hur den används – i industri, transporter och bostäder – och hur mycket som går förlorat på vägen.',
          category: 'energi',
          source: balSource,
          fetchedAt,
          notes: [
            'Total tillförsel = tillförsel av primär energi i Sverige + import − export − bunkring för utrikes sjöfart och luftfart ± lagerförändringar (Energimyndighetens definition).',
            `Elen redovisas som import minus export. När Sverige nettoexporterar el (${latest}: ${twh(yearData.at(-1)!.keyFigures!.SE!.elnetto!)} TWh) blir posten negativ och visas i stället till höger som "Nettoexport av el". Summan i diagrammets mitt är därför tillförseln före nettoexporten och större än Energimyndighetens totala tillförsel.`,
            'Råolja och petroleumprodukter visas som ett netto: Sverige importerar råolja och exporterar en stor del som raffinerade produkter.',
            'Förluster m.m. = total energianvändning − slutlig användning − icke energiändamål. Den största delen, omkring 70–75 procent åren 2005–2025, är värme från kärnkraftverken som inte tas tillvara (insatt kärnbränsle minus producerad el i energibalansen).',
            'Bostäder, service m.m. omfattar byggverksamhet och "övriga" sektorer i energibalansen (hushåll, offentlig verksamhet, övrig service, jord- och skogsbruk, fiske).',
            'Kontroll: energivarorna summerar till total tillförsel och sektorerna till total slutlig användning för varje år.',
            ...sourceNotes(bal.data),
          ],
          unit: 'TWh',
          sideLabels: { in: 'Tillförsel', out: 'Användning och förluster', balance: 'Statistisk differens' },
          entityLabel: 'Land',
          entityParam: 'energi',
          entities: [{ code: 'SE', name: 'Sverige' }],
          defaultEntity: 'SE',
          years: balYears,
          nodes,
          keyFigures: [
            { key: 'tillforsel', label: 'Total tillförsel', unit: 'TWh', decimals: 0 },
            { key: 'slutlig', label: 'Slutlig användning', unit: 'TWh', decimals: 0 },
            { key: 'forluster', label: 'Omvandlings- och överföringsförluster m.m.', unit: 'TWh', decimals: 0 },
            { key: 'elnetto', label: 'Nettoexport av el', unit: 'TWh', decimals: 1 },
          ],
          dataPath: 'data/energi-balans',
        },
        years: yearData,
      },
      {
        id: 'energi-tillforsel',
        title: 'Energitillförsel per energivara sedan 1970',
        description: 'All energi som tillförs Sverige varje år. Oljan har minskat kraftigt sedan 1970-talet, medan kärnkraft, biobränslen och vindkraft har vuxit.',
        category: 'energi',
        unit: 'TWh',
        frequency: 'year',
        source: {
          org: 'Energimyndigheten',
          name: 'Total energitillförsel per energivara fr.o.m. 1970, TWh (EN0202_1)',
          url: sup.webUrl,
          apiUrl: sup.apiUrl,
          tableId: 'EN0202_1',
          license: EM_LICENSE,
          updated: sup.data.updated,
        },
        fetchedAt,
        chart: { type: 'stacked-bar', yFromZero: true, decimals: 1 },
        notes: [
          'Källans 11 energivaror är sammanslagna till 8 grupper. Kontroll: grupperna summerar till källans total för varje år.',
          'Elimport minus elexport är negativ de år Sverige nettoexporterar el och visas då under nollinjen.',
          'Tabellen är en sammanställning ur energibalanserna och är inte själv märkt som officiell statistik i Energimyndighetens databas.',
          ...sourceNotes(sup.data),
        ],
        series: SUPPLY_GROUPS.map((g) => ({
          key: g.key,
          label: g.label,
          points: supYears.map((y) => ({ t: y, v: twh(supply.get(g.key)!.get(y)!) })),
        })),
      },
      {
        id: 'energi-slutlig-sektor',
        title: 'Slutlig energianvändning per sektor sedan 1970',
        description: 'Energin som används av slutanvändarna – industri, transporter samt bostäder och service – efter omvandling och förluster.',
        category: 'energi',
        unit: 'TWh',
        frequency: 'year',
        source: {
          org: 'Energimyndigheten',
          name: 'Slutlig energianvändning per sektor fr.o.m. 1970, TWh (EN0202_7)',
          url: fin.webUrl,
          apiUrl: fin.apiUrl,
          tableId: 'EN0202_7',
          license: EM_LICENSE,
          updated: fin.data.updated,
        },
        fetchedAt,
        chart: { type: 'stacked-area', yFromZero: true, decimals: 1 },
        notes: [
          'Kontroll: sektorerna summerar till källans total för varje år.',
          'Utrikes sjöfart och luftfart (bunkring) ingår inte.',
          'Tabellen är en sammanställning ur energibalanserna och är inte själv märkt som officiell statistik i Energimyndighetens databas.',
          ...sourceNotes(fin.data),
        ],
        series: SECTORS.map((s) => ({
          key: s.key,
          label: s.label,
          points: finYears.map((y) => ({ t: y, v: twh(fVal(s.code, y)) })),
        })),
      },
    ];
  },
};
