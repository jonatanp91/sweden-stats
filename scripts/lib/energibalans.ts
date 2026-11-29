/**
 * Energibalans (Energimyndigheten EN0202_A) → Sankey-flöde: tillförsel per energivara → Sverige → användning.
 *
 * Vänster: total tillförsel per energivara (balansrad 1), förnybart och fossilt som mellansteg.
 * Höger: slutlig användning per sektor (mellansteg "Slutlig användning"), användning för icke energiändamål och
 * "Omvandlings- och överföringsförluster m.m." = total energianvändning − slutlig användning − icke energiändamål.
 * Statistisk differens (tillförsel − användning) balanserar flödet: nod `diff-out` när den är positiv, `diff-in`
 * när den är negativ.
 * Negativa poster flyttas till motsatt sida (nod-id `<id>-motsatt`): framför allt elen, där tillförseln är import
 * minus export och därmed negativ när Sverige nettoexporterar.
 */
import type { FlowNode } from '../../src/lib/types.ts';

/** Energivaror (EN0202_A, variabeln Energivara) per nod. Alla huvudposter i tabellen måste ingå (kontrolleras). */
export const CARRIERS: { id: string; label: string; codes: string[]; parent?: string; negativeLabel?: string; description?: string }[] = [
  { id: 'bio', label: 'Biobränslen', codes: ['1'], parent: 'g-fornybart' },
  { id: 'vatten', label: 'Vattenkraft', codes: ['40'], parent: 'g-fornybart' },
  { id: 'vind', label: 'Vindkraft', codes: ['41'], parent: 'g-fornybart' },
  { id: 'sol', label: 'Solkraft', codes: ['42'], parent: 'g-fornybart' },
  {
    id: 'olja',
    label: 'Olja (netto)',
    codes: ['21', '22'],
    parent: 'g-fossilt',
    description: 'Råolja och petroleumprodukter: import och egen tillförsel minus export av oljeprodukter och bunkring.',
  },
  { id: 'kol', label: 'Kol och koks', codes: ['19', '20', '34'], parent: 'g-fossilt', description: 'Inklusive masugns-, koksugns- och LD-gas.' },
  { id: 'gas', label: 'Naturgas', codes: ['31'], parent: 'g-fossilt', description: 'Natur- och stadsgas.' },
  {
    id: 'karn',
    label: 'Kärnbränsle',
    codes: ['36'],
    description: 'Energin i kärnbränslet. Ungefär en tredjedel blir el; resten är värme som inte tas tillvara.',
  },
  { id: 'ovriga', label: 'Övriga bränslen', codes: ['35'] },
  { id: 'varme', label: 'Primär värme', codes: ['37'] },
  { id: 'el', label: 'Nettoimport av el', codes: ['43'], negativeLabel: 'Nettoexport av el' },
];

/** Huvudposter i EN0202_A:s variabel Energivara (summan av dem = Total, kod 0). */
export const TOP_LEVEL_CARRIERS = ['1', '19', '20', '21', '22', '31', '34', '35', '36', '37', '40', '41', '42', '43'];

/** Balansrader (EN0202_A, variabeln Balansrad). */
export const ROW = {
  tillforsel: '0',
  diff: '8',
  anvandning: '9',
  icke: '63',
  slutlig: '64',
  industri: '65',
  bygg: '83',
  transport: '84',
  ovriga: '89',
} as const;

export const BASE_NODES: FlowNode[] = [
  { id: 'g-fornybart', label: 'Förnybart', side: 'in', role: 'group' },
  { id: 'g-fossilt', label: 'Fossilt', side: 'in', role: 'group' },
  ...CARRIERS.map((c): FlowNode => ({ id: c.id, label: c.label, side: 'in', parent: c.parent, description: c.description })),
  { id: 'g-slutlig', label: 'Slutlig användning', side: 'out', role: 'group' },
  { id: 'industri', label: 'Industri', side: 'out', parent: 'g-slutlig' },
  { id: 'transport', label: 'Transporter', side: 'out', parent: 'g-slutlig', description: 'Inrikes transporter (väg, bana, sjöfart, flyg).' },
  {
    id: 'bostader',
    label: 'Bostäder, service m.m.',
    side: 'out',
    parent: 'g-slutlig',
    description: 'Hushåll, offentlig verksamhet, övrig service, jord- och skogsbruk, fiske och byggverksamhet.',
  },
  {
    id: 'icke',
    label: 'Icke energiändamål',
    side: 'out',
    description: 'Energivaror som inte används för sitt energiinnehåll, t.ex. som råvara.',
  },
  {
    id: 'forluster',
    label: 'Omvandlings- och överföringsförluster m.m.',
    side: 'out',
    description:
      'Total energianvändning minus slutlig användning och icke energiändamål: förluster när energi omvandlas (t.ex. i kärnkraftverk), förluster i el- och fjärrvärmenäten och energisektorns egen användning.',
  },
];

export interface BalanceResult {
  /** Nod-id → TWh (positiva; tomma utelämnas). */
  values: Record<string, number>;
  /** Noder som tillkommit för negativa poster eller statistisk differens. */
  extraNodes: FlowNode[];
  figures: { tillforsel: number; slutlig: number; forluster: number; elnetto: number; fornybart: number };
}

/**
 * Bygger ett års flöde. `v(row, carrier)` ger värdet i TWh (null = saknas = 0). Kastar fel om huvudposterna
 * inte summerar till total tillförsel eller om sektorerna inte summerar till slutlig användning.
 */
export function buildEnergyBalance(v: (row: string, carrier: string) => number | null, year: string): BalanceResult {
  const n = (row: string, carrier: string) => v(row, carrier) ?? 0;
  const tol = (total: number) => Math.max(Math.abs(total) * 0.005, 0.05);

  const tillforsel = n(ROW.tillforsel, '0');
  const topSum = TOP_LEVEL_CARRIERS.reduce((a, c) => a + n(ROW.tillforsel, c), 0);
  if (Math.abs(topSum - tillforsel) > tol(tillforsel)) {
    throw new Error(`Energibalans ${year}: energivarorna summerar till ${topSum} TWh, total tillförsel är ${tillforsel}`);
  }
  const mapped = new Set(CARRIERS.flatMap((c) => c.codes));
  const missing = TOP_LEVEL_CARRIERS.filter((c) => !mapped.has(c));
  if (missing.length) throw new Error(`Energibalans: energivaror utan nod: ${missing.join(', ')}`);

  const slutlig = n(ROW.slutlig, '0');
  const sectors = {
    industri: n(ROW.industri, '0'),
    transport: n(ROW.transport, '0'),
    bostader: n(ROW.bygg, '0') + n(ROW.ovriga, '0'),
  };
  const sectorSum = sectors.industri + sectors.transport + sectors.bostader;
  if (Math.abs(sectorSum - slutlig) > tol(slutlig)) {
    throw new Error(`Energibalans ${year}: sektorerna summerar till ${sectorSum} TWh, slutlig användning är ${slutlig}`);
  }
  const icke = n(ROW.icke, '0');
  const anvandning = n(ROW.anvandning, '0');
  const forluster = anvandning - slutlig - icke;
  const diff = tillforsel - anvandning;

  const values: Record<string, number> = {};
  const extraNodes: FlowNode[] = [];
  const put = (id: string, x: number) => {
    if (Math.abs(x) > 1e-9) values[id] = (values[id] ?? 0) + x;
  };
  for (const c of CARRIERS) {
    const x = c.codes.reduce((a, code) => a + n(ROW.tillforsel, code), 0);
    if (x >= 0) put(c.id, x);
    else {
      put(`${c.id}-motsatt`, -x);
      extraNodes.push({ id: `${c.id}-motsatt`, label: c.negativeLabel ?? `${c.label} (netto utflöde)`, side: 'out' });
    }
  }
  for (const [id, x] of Object.entries({ ...sectors, icke, forluster })) {
    if (x >= 0) put(id, x);
    else throw new Error(`Energibalans ${year}: ${id} är negativ (${x})`);
  }
  if (Math.abs(diff) > 1e-9) {
    // Alla år delar noderna, och differensen kan byta tecken mellan år – därför ett id per sida
    const side = diff > 0 ? 'out' : 'in';
    put(`diff-${side}`, Math.abs(diff));
    extraNodes.push({ id: `diff-${side}`, label: 'Statistisk differens', side, role: 'balance' });
  }

  const el = CARRIERS.find((c) => c.id === 'el')!.codes.reduce((a, code) => a + n(ROW.tillforsel, code), 0);
  const fornybart = CARRIERS.filter((c) => c.parent === 'g-fornybart').reduce(
    (a, c) => a + c.codes.reduce((b, code) => b + n(ROW.tillforsel, code), 0),
    0,
  );
  return { values, extraNodes, figures: { tillforsel, slutlig, forluster, elnetto: -el, fornybart } };
}
