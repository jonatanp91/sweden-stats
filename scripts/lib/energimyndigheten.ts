/**
 * Klient för Energimyndighetens statistikdatabas (PxWeb, API v1):
 * https://pxexternal.energimyndigheten.se/api/v1/sv/Energimyndighetens_statistikdatabas/
 *
 * Frågor skickas som POST med urval per variabel och svaret hämtas som JSON-stat 2.0, som tolkas med samma
 * funktion som SCB:s (jsonStatToRecords). Variabel- och värdekoder är löpnummer ("0", "1" …) – etiketterna
 * finns i svaret. Servern skickar inte hela certifikatkedjan; se scripts/lib/certs.ts.
 */
import { fetchWithRetry } from './http.ts';
import type { JsonStat2 } from './pxweb.ts';

export const EM_API = 'https://pxexternal.energimyndigheten.se/api/v1/sv/Energimyndighetens_statistikdatabas';
export const EM_WEB = 'https://pxexternal.energimyndigheten.se/pxweb/sv/Energimyndighetens_statistikdatabas';
/** Ingen licens anges i statistikdatabasen eller tabellernas metadata (kontrollerat 2026-11-29). */
export const EM_LICENSE = 'Ingen licens angiven i källan (Energimyndighetens statistikdatabas)';

/** Urval per variabel: lista med värdekoder eller '*' för alla. */
export type EmSelection = Record<string, string[] | '*'>;

/** Hämtar en tabell. `path` är sökvägen under databasen, t.ex. "Officiell_energistatistik/.../EN0202_A.px". */
export async function fetchEmTable(path: string, selection: EmSelection): Promise<{ data: JsonStat2; apiUrl: string; webUrl: string }> {
  const apiUrl = `${EM_API}/${path}`;
  const body = {
    query: Object.entries(selection).map(([code, values]) => ({
      code,
      selection: values === '*' ? { filter: 'all', values: ['*'] } : { filter: 'item', values },
    })),
    response: { format: 'json-stat2' },
  };
  const res = await fetchWithRetry(apiUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const data = (await res.json()) as JsonStat2;
  if (data.class !== 'dataset') throw new Error(`Oväntat svar från Energimyndigheten för ${path}`);
  return { data, apiUrl, webUrl: `${EM_WEB}/${path}/` };
}
