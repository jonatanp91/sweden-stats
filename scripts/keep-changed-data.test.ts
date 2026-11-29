import { describe, expect, it } from 'vitest';
import { sameExceptFetchedAt } from './keep-changed-data.mjs';

describe('sameExceptFetchedAt', () => {
  const a = JSON.stringify({ id: 'x', fetchedAt: '2026-11-29T10:00:00Z', series: [{ points: [{ t: '2025', v: 1 }] }] });

  it('ser filer som bara skiljer sig i fetchedAt som lika', () => {
    const b = JSON.stringify({ id: 'x', fetchedAt: '2026-11-30T06:00:00Z', series: [{ points: [{ t: '2025', v: 1 }] }] });
    expect(sameExceptFetchedAt(a, b)).toBe(true);
  });

  it('upptäcker ändrade värden', () => {
    const b = JSON.stringify({ id: 'x', fetchedAt: '2026-11-30T06:00:00Z', series: [{ points: [{ t: '2025', v: 2 }] }] });
    expect(sameExceptFetchedAt(a, b)).toBe(false);
  });

  it('behandlar ogiltig JSON som ändrad', () => {
    expect(sameExceptFetchedAt(a, '{')).toBe(false);
  });
});
