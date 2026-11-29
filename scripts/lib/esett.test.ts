import { describe, expect, it } from 'vitest';
import { findSpikes, toHourly, type EsettRow } from './esett.ts';

const row = (t: string, wind: number | null): EsettRow => ({ timestampUTC: t, wind });

describe('toHourly', () => {
  it('summerar fyra kvartar till en timme (MWh per kvart → MWh per timme)', () => {
    const h = toHourly(
      [row('2026-11-20T12:00:00Z', 1), row('2026-11-20T12:15:00Z', 2), row('2026-11-20T12:30:00Z', 3), row('2026-11-20T12:45:00Z', 4)],
      'wind',
    );
    expect(h.get('2026-11-20T12:00Z')).toBe(10);
  });

  it('utelämnar timmar där någon kvart saknas', () => {
    const h = toHourly([row('2026-11-20T13:00:00Z', 1), row('2026-11-20T13:15:00Z', null), row('2026-11-20T13:30:00Z', 3)], 'wind');
    expect(h.has('2026-11-20T13:00Z')).toBe(false);
  });
});

describe('findSpikes', () => {
  // Verkligt fall: SE3 2026-11-28, schablonförbrukningen en kvart ≈ 23 gånger högre än grannarna
  const quarters = (vals: number[]) =>
    vals.map((v, i) => ({ timestampUTC: new Date(Date.UTC(2026, 10, 28, 11, i * 15)).toISOString().replace('.000Z', 'Z'), total: v }));

  it('hittar en enstaka kvart som avviker kraftigt', () => {
    const rows = quarters([-2888, -2904, -2910, -2908, -12888, -2875, -2854, -2846, -2850, -2838]);
    expect([...findSpikes(rows, 'total')]).toEqual(['2026-11-28T12:00Z']);
  });

  it('flaggar inte en verklig, varaktig förändring', () => {
    const rows = quarters([100, 110, 120, 400, 420, 430, 440, 450, 460, 470]);
    expect(findSpikes(rows, 'total').size).toBe(0);
  });
});
