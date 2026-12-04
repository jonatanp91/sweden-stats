/** Sveriges fyra elområden (Svenska kraftnäts indelning) – etiketter för menyer och diagram. */
export const ELOMRADEN = [
  { key: 'SE1', label: 'SE1 – Luleå' },
  { key: 'SE2', label: 'SE2 – Sundsvall' },
  { key: 'SE3', label: 'SE3 – Stockholm' },
  { key: 'SE4', label: 'SE4 – Malmö' },
] as const;

export type Elomrade = (typeof ELOMRADEN)[number]['key'];

/**
 * Kontroll: elområdenas värden summerar till rikets. `tolerance` i samma enhet som värdena (avrundning per
 * område). Värden som saknas för riket hoppas över. `known` = kända avvikelser i källan, `"<nyckel>|<period>"` →
 * exakt avvikelse (summa − riket); de godtas bara om avvikelsen är exakt densamma och ska redovisas i noterna.
 */
export function checkAreasSumToTotal(
  label: string,
  keys: string[],
  periods: string[],
  val: (area: string | null, key: string, period: string) => number | null | undefined,
  tolerance: number,
  known: Record<string, number> = {},
): void {
  for (const k of keys) {
    for (const p of periods) {
      const total = val(null, k, p);
      if (total === null || total === undefined) continue;
      const sum = ELOMRADEN.reduce((a, e) => a + (val(e.key, k, p) ?? 0), 0);
      const expected = known[`${k}|${p}`] ?? 0;
      if (Math.abs(sum - total - expected) > tolerance) {
        throw new Error(`${label} ${k} ${p}: elområdena summerar till ${sum}, riket är ${total}`);
      }
    }
  }
}
