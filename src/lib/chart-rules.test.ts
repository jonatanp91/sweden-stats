/**
 * Visualiseringsregler som gäller alla tidsseriedataset (CLAUDE.md § Principer 6 och docs/beslut.md B-026):
 * - Sammansättning över tid: staplade staplar för år/halvår, staplad yta för månad/timme/dag. Undantag: diagram med
 *   valbar tidsupplösning (`resolutions`) är alltid staplad yta, så att de ser likadana ut i alla lägen (B-027).
 * - Högst 8 färger per diagram – även räknat över alla varianter (t.ex. elområden), eftersom färgen följer serienyckeln.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { colorKeys, DatasetSchema, ResolutionDataSchema } from './types';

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
      // Diagram med valbar tidsupplösning har samma utseende i alla lägen: staplad yta (B-027)
      if (ds.resolutions) {
        expect(ds.chart.type).toBe('stacked-area');
        return;
      }
      if (ds.chart.type === 'stacked-area') expect(COARSE.has(ds.frequency), 'staplad yta bara för månad/timme/dag').toBe(false);
      if (ds.chart.type === 'stacked-bar') expect(COARSE.has(ds.frequency), 'staplade staplar bara för år/halvår/kvartal').toBe(true);
    });

    it(`${ds.id}: högst 8 färger, även över varianter`, () => {
      expect(colorKeys(ds).length).toBeLessThanOrEqual(8);
    });

    if (ds.resolutions) {
      it(`${ds.id}: tidsupplösningarnas filer följer schemat och använder den fasta färgordningen`, () => {
        for (const o of ds.resolutions!.options) {
          const file = new URL(`../../public/${o.dataPath}`, import.meta.url);
          const data = ResolutionDataSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
          const keys = colorKeys({ ...data, colorKeys: ds.colorKeys });
          expect(keys.length, o.key).toBeLessThanOrEqual(8);
          // Alla nycklar ska finnas i datasetets fasta ordning – annars kan samma kraftslag byta färg mellan lägen
          if (ds.colorKeys) expect(keys.filter((k) => !ds.colorKeys!.includes(k)), o.key).toEqual([]);
        }
      });
    }
  }
});
