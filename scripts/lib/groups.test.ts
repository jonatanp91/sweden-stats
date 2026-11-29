import { describe, expect, it } from 'vitest';
import { completeYears, groupPeriods } from './groups.ts';

const data: Record<string, Record<string, number | null>> = {
  a: { '2024': 1, '2025': 2 },
  b: { '2024': 3, '2025': null },
  c: { '2024': 5, '2025': 5 },
  tot: { '2024': 9, '2025': 7 },
};
const val = (c: string, p: string) => data[c]?.[p];

describe('groupPeriods', () => {
  it('summerar grupper och räknar saknade värden som 0', () => {
    const g = groupPeriods(
      [
        { key: 'x', label: 'X', codes: ['a', 'b'] },
        { key: 'y', label: 'Y', codes: ['c'] },
      ],
      ['2024', '2025'],
      val,
      { total: (p) => val('tot', p), label: 'test' },
    );
    expect(g.get('x')!.get('2024')).toBe(4);
    expect(g.get('x')!.get('2025')).toBe(2);
    expect(g.get('y')!.get('2025')).toBe(5);
  });

  it('ger null när alla gruppens poster saknas', () => {
    const g = groupPeriods([{ key: 'b', label: 'B', codes: ['b'] }], ['2025'], val);
    expect(g.get('b')!.get('2025')).toBeNull();
  });

  it('stoppar när grupperna inte summerar till totalen', () => {
    expect(() =>
      groupPeriods([{ key: 'x', label: 'X', codes: ['a'] }], ['2024'], val, { total: (p) => val('tot', p), label: 'test' }),
    ).toThrow(/avviker/);
  });

  it('stoppar när en kod ingår i två grupper', () => {
    expect(() =>
      groupPeriods(
        [
          { key: 'x', label: 'X', codes: ['a'] },
          { key: 'y', label: 'Y', codes: ['a'] },
        ],
        ['2024'],
        val,
      ),
    ).toThrow(/flera grupper/);
  });
});

describe('completeYears', () => {
  it('tar bara med år där alla månader finns', () => {
    const months = [...Array.from({ length: 12 }, (_, i) => `2024M${String(i + 1).padStart(2, '0')}`), '2025M01', '2025M02'];
    expect([...completeYears(months).keys()]).toEqual(['2024']);
  });
});
