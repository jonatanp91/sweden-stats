/**
 * Klient för eSetts öppna data (https://api.opendata.esett.com/). eSett sköter balansavräkningen för Sverige,
 * Finland, Norge och Danmark; Svenska kraftnät hänvisar dit för produktions- och förbrukningsstatistik från
 * 2025-03-18 respektive 2023-01-01 (äldre data finns i Mimer).
 *
 * Värdena är energi per kvart i MWh (kontrollerat mot Mimer, som anger kWh per timme: summan av fyra kvartar
 * hos eSett = Mimers timvärde). Se docs/datakallor.md.
 */
import { fetchWithRetry } from './http.ts';

export const ESETT_API = 'https://api.opendata.esett.com';
export const ESETT_LICENSE = 'Öppna data enligt eSetts användarvillkor (offentliga, ingen behörighet krävs; ingen namngiven licens)';

/** Elområdenas EIC-koder (från /EXP16/MBAOptions). */
export const SE_AREAS: Record<'SE1' | 'SE2' | 'SE3' | 'SE4', string> = {
  SE1: '10Y1001A1001A44P',
  SE2: '10Y1001A1001A45N',
  SE3: '10Y1001A1001A46L',
  SE4: '10Y1001A1001A47J',
};

export interface EsettRow {
  timestampUTC: string;
  [key: string]: string | number | null;
}

/** ISO-tid i eSetts format (yyyy-MM-dd'T'HH:mm:ss.SSSX). */
const iso = (d: Date) => d.toISOString();

export function esettUrl(endpoint: 'EXP16/Volumes' | 'EXP15/Consumption', mba: string, start: Date, end: Date): string {
  return `${ESETT_API}/${endpoint}?start=${iso(start)}&end=${iso(end)}&mba=${mba}`;
}

export async function fetchEsett(url: string): Promise<EsettRow[]> {
  const res = await fetchWithRetry(url);
  const rows = (await res.json()) as EsettRow[];
  if (!Array.isArray(rows)) throw new Error(`Oväntat svar från eSett: ${url}`);
  return rows;
}

/**
 * Summerar kvartsvärden till hela timmar (UTC, "2026-11-20T13:00Z"). Bara timmar där alla fyra kvartar har värde
 * för fältet tas med – annars skulle en halvrapporterad timme se ut som ett ras.
 */
export function toHourly(rows: EsettRow[], field: string): Map<string, number> {
  const sums = new Map<string, { sum: number; n: number }>();
  for (const r of rows) {
    const v = r[field];
    if (typeof v !== 'number') continue;
    const hour = `${r.timestampUTC.slice(0, 13)}:00Z`;
    const cur = sums.get(hour) ?? { sum: 0, n: 0 };
    cur.sum += v;
    cur.n += 1;
    sums.set(hour, cur);
  }
  return new Map([...sums].filter(([, s]) => s.n === 4).map(([h, s]) => [h, s.sum]));
}

/**
 * Timmar (UTC, "2026-11-20T13:00Z") med uppenbart felaktiga kvartsvärden: en enstaka kvart som är mer än `ratio`
 * gånger större (eller mindre) än både kvarten före och kvarten efter. Fångar enstaka fel i källan, t.ex. en kvart
 * med tiofaldig förbrukning. Verkliga förändringar – även snabba trappsteg – påverkas inte, eftersom de har minst
 * en granne på samma nivå. Värden nära noll (grannar med |värde| < `floor`) bedöms inte.
 */
export function findSpikes(rows: EsettRow[], field: string, ratio = 3, floor = 50): Set<string> {
  const pts = rows
    .filter((r) => typeof r[field] === 'number')
    .map((r) => ({ t: r.timestampUTC, v: r[field] as number }))
    .sort((a, b) => a.t.localeCompare(b.t));
  const out = new Set<string>();
  for (let i = 1; i < pts.length - 1; i++) {
    const prev = pts[i - 1]!.v;
    const next = pts[i + 1]!.v;
    const v = pts[i]!.v;
    if (Math.abs(prev) < floor || Math.abs(next) < floor) continue;
    const up = v / prev > ratio && v / next > ratio;
    const down = v / prev < 1 / ratio && v / next < 1 / ratio;
    if (up || down) out.add(`${pts[i]!.t.slice(0, 13)}:00Z`);
  }
  return out;
}
