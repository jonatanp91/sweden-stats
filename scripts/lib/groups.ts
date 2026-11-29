/**
 * Slår ihop detaljposter till grupper (≤ 8 serier per diagram, se CLAUDE.md) och kontrollerar att grupperna
 * summerar till källans egen total, så att ingen post tappas bort eller räknas två gånger.
 */

export interface Group {
  key: string;
  label: string;
  /** Värdekoder i källan som ingår i gruppen. */
  codes: string[];
}

/**
 * Summerar grupperna per period. `val(code, period)` ska ge källans värde. Saknade värden räknas som 0 i summan
 * (SCB:s ".." för poster som inte finns ett visst år), men saknas alla gruppens poster blir gruppen null
 * ("uppgift saknas" – inte noll).
 * Kastar fel om summan av grupperna avviker från `total(period)` med mer än `tolerance` (andel) och mer än
 * `absolute` (samma enhet som värdena, standard 1 – t.ex. avrundning av varje post till heltal i källan).
 */
export function groupPeriods(
  groups: Group[],
  periods: string[],
  val: (code: string, period: string) => number | null | undefined,
  check?: { total: (period: string) => number | null | undefined; tolerance?: number; absolute?: number; label: string },
): Map<string, Map<string, number | null>> {
  const out = new Map<string, Map<string, number | null>>();
  const seen = new Set<string>();
  for (const g of groups) {
    for (const c of g.codes) {
      if (seen.has(c)) throw new Error(`Koden ${c} ingår i flera grupper`);
      seen.add(c);
    }
    out.set(
      g.key,
      new Map(
        periods.map((p) => {
          const vs = g.codes.map((c) => val(c, p));
          return [p, vs.every((v) => v === null || v === undefined) ? null : vs.reduce<number>((a, v) => a + (v ?? 0), 0)];
        }),
      ),
    );
  }
  if (check) {
    const tol = check.tolerance ?? 0.005;
    for (const p of periods) {
      const total = check.total(p);
      if (total === null || total === undefined) continue;
      const sum = groups.reduce((a, g) => a + (out.get(g.key)!.get(p) ?? 0), 0);
      if (Math.abs(sum - total) > Math.max(Math.abs(total) * tol, check.absolute ?? 1)) {
        throw new Error(`${check.label} ${p}: summan av grupperna (${sum}) avviker från källans total (${total})`);
      }
    }
  }
  return out;
}

/** Perioder (t.ex. "2024M03") grupperade per år; bara år där alla `n` perioder finns (12 månader). */
export function completeYears(periods: string[], n = 12): Map<string, string[]> {
  const byYear = new Map<string, string[]>();
  for (const p of [...periods].sort()) byYear.set(p.slice(0, 4), [...(byYear.get(p.slice(0, 4)) ?? []), p]);
  return new Map([...byYear].filter(([, ps]) => ps.length === n));
}
