/**
 * Visualiseringsregler som gäller alla tidsseriedataset (CLAUDE.md § Principer 6 och docs/beslut.md B-026):
 * - Sammansättning över tid: staplade staplar för år/halvår, staplad yta för månad/timme/dag.
 * - Högst 8 färger per diagram – även räknat över alla varianter (t.ex. elområden), eftersom färgen följer serienyckeln.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colorKeys, DatasetSchema } from './types';

const dir = new URL('../data/datasets/', import.meta.url);
const timeseries = readdirSync(dir)
  .filter((f) => f.endsWith('.json'))
  .map((f) => JSON.parse(readFileSync(new URL(f, dir), 'utf8')) as { kind?: string; id: string })
  .filter((d) => (d.kind ?? 'timeseries') === 'timeseries')
  .map((d) => DatasetSchema.parse(d));

const COARSE = new Set(['year', 'halfyear', 'quarter']);

describe('diagramregler för alla tidsseriedataset', () => {
  it('hittar dataset att kontrollera', () => {
    expect(timeseries.length).toBeGreaterThan(10);
  });

  for (const ds of timeseries) {
    it(`${ds.id}: rätt typ av staplat diagram för ${ds.frequency}`, () => {
      if (ds.chart.type === 'stacked-area') expect(COARSE.has(ds.frequency), 'staplad yta bara för månad/timme/dag').toBe(false);
      if (ds.chart.type === 'stacked-bar') expect(COARSE.has(ds.frequency), 'staplade staplar bara för år/halvår/kvartal').toBe(true);
    });

    it(`${ds.id}: högst 8 färger, även över varianter`, () => {
      expect(colorKeys(ds).length).toBeLessThanOrEqual(8);
    });
  }
});
