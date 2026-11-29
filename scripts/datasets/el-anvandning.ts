/**
 * Elanvändning – SCB (Energimyndigheten).
 * - TAB991 "Elanvändning i Sverige efter användningsområde (SNI 2007). År 2008–" → el-anvandning
 * - TAB78  "Elproduktion och elanvändning efter elområde. Månad 2021M01–" → el-omraden (produktion minus
 *   användning per elområde och helår: vilka områden som har överskott och vilka som är beroende av överföring)
 */
import type { Fetcher } from '../lib/fetcher.ts';
import { now } from '../lib/fetcher.ts';
import { completeYears, groupPeriods, type Group } from '../lib/groups.ts';
import { fetchPxTable, jsonStatToRecords, scbProductUrl, SCB_LICENSE } from '../lib/pxweb.ts';

const USE_TABLE = 'TAB991';
const AREA_TABLE = 'TAB78';

/**
 * 44 användningsområden → 8 grupper. Ordning = staplingsordning nerifrån.
 * Vatten/avlopp/avfall redovisas under kod 31–32 eller 33–34 beroende på år (aldrig båda) – samma grupp.
 */
const USE_GROUPS: Group[] = [
  { key: 'industri', label: 'Industri', codes: ['26'] },
  { key: 'bostader', label: 'Bostäder och fritidshus', codes: ['51', '52', '56', '57', '62', '63'] },
  {
    key: 'service',
    label: 'Service, handel och offentlig verksamhet',
    codes: ['14', '15', '16', '35', '36', '37', '38', '42', '43', '44', '45', '46', '47', '48', '49', '50'],
  },
  {
    key: 'energi',
    label: 'El-, värme- och vattenförsörjning',
    codes: ['27', '28', '29', '30', '31', '32', '33', '34'],
  },
  { key: 'transport', label: 'Transporter (främst järnväg)', codes: ['39', '40', '41'] },
  { key: 'jordbruk', label: 'Jord- och skogsbruk', codes: ['24', '25'] },
  { key: 'sol', label: 'Egenanvänd solel', codes: ['Sol'] },
  { key: 'forluster', label: 'Förluster och statistisk differens', codes: ['StamF', 'Överf', 'StDi'] },
];

const AREAS = ['SE1', 'SE2', 'SE3', 'SE4'];

export const elAnvandning: Fetcher = {
  name: 'el-anvandning',
  produces: ['el-anvandning', 'el-omraden'],
  async run() {
    const fetchedAt = now();

    // --- Elanvändning per användningsområde (TAB991) ---
    const use = await fetchPxTable(USE_TABLE, { AnvOmrade: '*', ContentsCode: ['EN0105B1'], Tid: '*' });
    const uRecords = jsonStatToRecords(use.data);
    const years = [...new Set(uRecords.map((r) => r.codes.Tid!))].sort();
    const uVal = (code: string, y: string) =>
      uRecords.find((r) => r.codes.AnvOmrade === code && r.codes.Tid === y)?.value ?? null;
    const useOnly = USE_GROUPS.filter((g) => g.key !== 'forluster');
    // Kontroll 1: användningsgrupperna = summa slutlig förbrukning exkl. förluster (kod 64)
    groupPeriods(useOnly, years, uVal, { label: 'Elanvändning exkl. förluster', total: (y) => uVal('64', y) });
    // Kontroll 2: alla grupper = summa inkl. förluster och statistisk differens (kod 65)
    const grouped = groupPeriods(USE_GROUPS, years, uVal, { label: 'Elanvändning', total: (y) => uVal('65', y) });

    // --- Produktion och användning per elområde (TAB78) ---
    const area = await fetchPxTable(AREA_TABLE, {
      ProdAnv: ['Produktion', 'Användning'],
      Elomrade: AREAS,
      ContentsCode: ['00000023'],
      Tid: '*',
    });
    const aRecords = jsonStatToRecords(area.data);
    const months = [...new Set(aRecords.map((r) => r.codes.Tid!))].sort();
    const aVal = (kind: string, se: string, m: string) =>
      aRecords.find((r) => r.codes.ProdAnv === kind && r.codes.Elomrade === se && r.codes.Tid === m)?.value ?? null;
    const full = completeYears(months);
    const balance = (se: string, y: string) => {
      const ms = full.get(y)!;
      const prod = ms.reduce((a, m) => a + (aVal('Produktion', se, m) ?? 0), 0);
      const anv = ms.reduce((a, m) => a + (aVal('Användning', se, m) ?? 0), 0);
      return Math.round((prod - anv) / 100) / 10;
    };

    const twh = (v: number | null) => (v === null ? null : Math.round(v / 100) / 10);
    return [
      {
        id: 'el-anvandning',
        title: 'Elanvändning per användningsområde',
        description: 'Hur mycket el som används i Sverige per år och till vad – inklusive förluster i elnätet.',
        category: 'el',
        unit: 'TWh',
        frequency: 'year',
        source: {
          org: 'SCB',
          producer: 'Energimyndigheten',
          name: 'Elanvändning i Sverige efter användningsområde (SNI 2007). År 2008–',
          url: scbProductUrl(use.data),
          apiUrl: use.apiUrl,
          tableId: USE_TABLE,
          license: SCB_LICENSE,
          updated: use.data.updated,
        },
        fetchedAt,
        chart: { type: 'stacked-bar', yFromZero: true, decimals: 1 },
        notes: [
          'Källans 44 användningsområden är sammanslagna till 8 grupper. Export ingår inte.',
          'Kontroll: grupperna summerar till källans "summa slutlig förbrukning" (exkl. förluster) respektive "summa inkl. förluster och statistisk differens" för varje år.',
          'Service m.m. omfattar handel, kontor, fastighetsförvaltning, offentlig förvaltning, vård, skola, kultur och gatubelysning. El-, värme- och vattenförsörjning omfattar bl.a. elpannor och värmepumpar i fjärrvärmen, vattenverk och avfallshantering.',
          'Enligt SCB är fördelningen på förbrukarkategorier osäker; stora skillnader mellan år kan bero på reviderade kundregister.',
          'Egenanvänd solel är modellberäknad och redovisas från 2023, liksom den statistiska differensen.',
        ],
        series: USE_GROUPS.map((g) => ({
          key: g.key,
          label: g.label,
          points: years.map((y) => ({ t: y, v: twh(grouped.get(g.key)!.get(y)!) })),
        })),
      },
      {
        id: 'el-omraden',
        title: 'Elöverskott och elunderskott per elområde',
        description:
          'Elproduktion minus elanvändning i de fyra elområdena. Norra Sverige producerar mer än det använder; södra Sverige är beroende av överföring norrifrån och import.',
        category: 'el',
        unit: 'TWh',
        frequency: 'year',
        source: {
          org: 'SCB',
          producer: 'Energimyndigheten',
          name: 'Elproduktion och elanvändning efter elområde. Månad 2021M01–',
          url: scbProductUrl(area.data),
          apiUrl: area.apiUrl,
          tableId: AREA_TABLE,
          license: SCB_LICENSE,
          updated: area.data.updated,
        },
        fetchedAt,
        chart: { type: 'bar', yFromZero: true, decimals: 1 },
        notes: [
          'Nettoproduktion minus användning (inkl. förluster), summerat över årets tolv månader. Positivt = överskott, negativt = underskott.',
          'Innevarande år visas först när alla tolv månader finns.',
          'Enligt SCB är elanvändningen per elområde i stor utsträckning modellbaserad och ska tolkas med försiktighet.',
          'SE1 = Luleå, SE2 = Sundsvall, SE3 = Stockholm, SE4 = Malmö (Svenska kraftnäts indelning).',
        ],
        series: AREAS.map((se) => ({
          key: se,
          label: se,
          points: [...full.keys()].map((y) => ({ t: y, v: balance(se, y) })),
        })),
      },
    ];
  },
};
