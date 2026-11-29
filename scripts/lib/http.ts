/** Gemensam HTTP-hjälpare: identifierande User-Agent, timeout och återförsök vid 429/5xx. */

const USER_AGENT = 'sweden-stats/0.1 (öppen statistikvisualisering)';

export async function fetchWithRetry(url: string, init: RequestInit = {}, attempts = 4): Promise<Response> {
  let lastError: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        ...init,
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json, text/csv, */*', ...init.headers },
        signal: AbortSignal.timeout(60_000),
      });
      if (res.ok) return res;
      if (res.status === 429 || res.status >= 500) {
        lastError = new Error(`HTTP ${res.status} för ${url}`);
      } else {
        const body = await res.text().catch(() => '');
        throw new Error(`HTTP ${res.status} för ${url}\n${body.slice(0, 500)}`);
      }
    } catch (e) {
      lastError = e;
      if (e instanceof Error && /HTTP 4\d\d/.test(e.message) && !e.message.includes('429')) throw e;
    }
    await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
  }
  throw lastError;
}

/** Felkoder som betyder att källan inte gick att nå (inte att datan var fel). */
const NETWORK_CODES = new Set([
  'UND_ERR_CONNECT_TIMEOUT',
  'UND_ERR_HEADERS_TIMEOUT',
  'UND_ERR_BODY_TIMEOUT',
  'UND_ERR_SOCKET',
  'ECONNRESET',
  'ECONNREFUSED',
  'ETIMEDOUT',
  'ENOTFOUND',
  'EAI_AGAIN',
  'EHOSTUNREACH',
  'ENETUNREACH',
]);

/**
 * Sant om felet beror på att källan inte gick att nå: anslutning, DNS, timeout eller serverfel (5xx/429) efter alla
 * återförsök. Fel i själva datan (summakontroller, oväntat format, HTTP 4xx) räknas inte hit.
 */
export function isNetworkError(e: unknown): boolean {
  if (e instanceof Error && /^HTTP (5\d\d|429) för /.test(e.message)) return true;
  // Gå igenom orsakskedjan: fetch → "fetch failed" → t.ex. ConnectTimeoutError (code UND_ERR_CONNECT_TIMEOUT)
  for (let cur: unknown = e, depth = 0; cur instanceof Error && depth < 5; cur = cur.cause, depth++) {
    const code = (cur as Error & { code?: string }).code;
    if (code && NETWORK_CODES.has(code)) return true;
    if (['TimeoutError', 'AbortError', 'ConnectTimeoutError'].includes(cur.name)) return true;
  }
  return false;
}
