import { describe, expect, it } from 'vitest';
import { isNetworkError } from './http.ts';

const withCause = (cause: Error) => Object.assign(new TypeError('fetch failed'), { cause });

describe('isNetworkError', () => {
  it('känner igen anslutningsfel (som Statskontoret från molnservrar)', () => {
    expect(isNetworkError(withCause(Object.assign(new Error('Connect Timeout Error'), { code: 'UND_ERR_CONNECT_TIMEOUT' })))).toBe(true);
    expect(isNetworkError(withCause(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })))).toBe(true);
  });

  it('känner igen timeout och serverfel efter alla återförsök', () => {
    expect(isNetworkError(Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' }))).toBe(true);
    expect(isNetworkError(new Error('HTTP 503 för https://example.se/'))).toBe(true);
  });

  it('räknar inte datafel eller 4xx som nätverksfel', () => {
    expect(isNetworkError(new Error('Elanvändning 2025: summan av grupperna (1) avviker från källans total (2)'))).toBe(false);
    expect(isNetworkError(new Error('HTTP 404 för https://example.se/'))).toBe(false);
  });
});
