import { describe, expect, it } from 'vitest';
import { alignSeries, periodAxis, totalSeries } from './series';
import { axisFormatter, formatNumber, formatPeriod } from './format';
import type { Dataset } from './types';

describe('periodAxis', () => {
  it('fyller luckor mellan år så att kategoriaxeln inte drar ihop dem', () => {
    const axis = periodAxis([{ key: 'a', label: 'A', points: [{ t: '1771', v: 1 }, { t: '1774', v: 2 }] }]);
    expect(axis).toEqual(['1771', '1772', '1773', '1774']);
  });

  it('hanterar timmar i UTC över sommartidsomställningen', () => {
    // Natten till 25 okt 2026 ställs klockan tillbaka – i UTC blir det ändå jämna timsteg utan dubbletter
    const axis = periodAxis([{ key: 'a', label: 'a', points: [{ t: '2026-10-24T23:00Z', v: 1 }, { t: '2026-10-25T02:00Z', v: 2 }] }]);
    expect(axis).toEqual(['2026-10-24T23:00Z', '2026-10-25T00:00Z', '2026-10-25T01:00Z', '2026-10-25T02:00Z']);
  });

  it('hanterar dagar över månadsskifte och sommartid', () => {
    const axis = periodAxis([{ key: 'a', label: 'a', points: [{ t: '2026-03-28', v: 1 }, { t: '2026-04-01', v: 2 }] }]);
    expect(axis).toEqual(['2026-03-28', '2026-03-29', '2026-03-30', '2026-03-31', '2026-04-01']);
  });

  it('hanterar halvår över årsskifte', () => {
    expect(periodAxis([{ key: 'a', label: 'a', points: [{ t: '2014H2', v: 1 }, { t: '2016H1', v: 2 }] }])).toEqual([
      '2014H2',
      '2015H1',
      '2015H2',
      '2016H1',
    ]);
  });

  it('hanterar månader över årsskifte', () => {
    const axis = periodAxis([{ key: 'a', label: 'A', points: [{ t: '2023-11', v: 1 }, { t: '2024-02', v: 2 }] }]);
    expect(axis).toEqual(['2023-11', '2023-12', '2024-01', '2024-02']);
  });

  it('slår ihop perioder från flera serier', () => {
    const axis = periodAxis([
      { key: 'a', label: 'A', points: [{ t: '2000', v: 1 }] },
      { key: 'b', label: 'B', points: [{ t: '2002', v: 1 }] },
    ]);
    expect(axis).toEqual(['2000', '2001', '2002']);
  });
});

describe('alignSeries / totalSeries', () => {
  const ds = {
    series: [
      { key: 'a', label: 'A', points: [{ t: '2000', v: 1 }, { t: '2001', v: 2 }] },
      { key: 'b', label: 'B', points: [{ t: '2001', v: 5 }] },
    ],
  } as Dataset;

  it('lägger ut null där värde saknas', () => {
    expect(alignSeries(ds.series[1]!, ['2000', '2001'])).toEqual([null, 5]);
  });

  it('summerar serier per period', () => {
    expect(totalSeries(ds).points).toEqual([
      { t: '2000', v: 1 },
      { t: '2001', v: 7 },
    ]);
  });
});

describe('format', () => {
  // sv-SE använder hårt mellanslag (U+00A0) som tusentalsavgränsare
  const norm = (s: string) => s.replace(/ /g, ' ').replace(/−/g, '-');

  it('formaterar tal på svenska', () => {
    expect(norm(formatNumber(10605529))).toBe('10 605 529');
    expect(norm(formatNumber(9.87, 1))).toBe('9,9');
  });

  it('formaterar perioder', () => {
    expect(formatPeriod('2024-03')).toBe('mar 2024');
    expect(formatPeriod('2024K2')).toBe('kv2 2024');
    expect(formatPeriod('2014H2')).toBe('jul–dec 2014');
    expect(formatPeriod('2015H1')).toBe('jan–jun 2015');
    expect(formatPeriod('2026-03-05')).toBe('5 mar 2026');
    // UTC → svensk tid (vintertid +1, sommartid +2)
    expect(formatPeriod('2026-11-20T12:00Z')).toBe('20 nov 2026 kl. 13–14');
    expect(formatPeriod('2026-07-01T22:00Z')).toBe('2 jul 2026 kl. 00–01');
    expect(formatPeriod('1990')).toBe('1990');
  });

  it('använder samma stil för hela axeln', () => {
    const f = axisFormatter(12_000_000);
    expect([0, 3e6, 4.5e6, 12e6].map((v) => norm(f(v)))).toEqual(['0', '3 mn', '4,5 mn', '12 mn']);
    const g = axisFormatter(8000);
    expect([0, 5000, 7500].map((v) => norm(g(v)))).toEqual(['0', '5 000', '7 500']);
  });
});
