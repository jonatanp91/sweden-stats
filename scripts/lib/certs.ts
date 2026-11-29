/**
 * Extra mellancertifikat för källor vars servrar inte skickar med hela certifikatkedjan.
 *
 * pxexternal.energimyndigheten.se skickar bara sitt eget certifikat, inte GlobalSigns mellancertifikat.
 * Webbläsare hämtar det saknade certifikatet själva, men Node gör det inte, så anropen misslyckas med
 * "unable to get local issuer certificate". Lösningen är att lägga till mellancertifikatet (som är utfärdat av
 * GlobalSign Root R46, ett rotcertifikat som redan är betrott) – TLS-verifieringen är fortfarande påslagen.
 * Certifikaten ligger i scripts/certs/ med ursprung och fingeravtryck. Se docs/datakallor.md.
 */
import { readFileSync, readdirSync } from 'node:fs';
import tls from 'node:tls';

const CERT_DIR = new URL('../certs/', import.meta.url);

function extraCertificates(): string[] {
  return readdirSync(CERT_DIR)
    .filter((f) => f.endsWith('.pem'))
    .flatMap((f) => readFileSync(new URL(f, CERT_DIR), 'utf8').match(/-----BEGIN CERTIFICATE-----[\s\S]+?-----END CERTIFICATE-----/g) ?? []);
}

let done = false;

/** Lägger till mellancertifikaten i Nodes betrodda certifikat (påverkar även global fetch). Körs en gång. */
export function trustExtraIntermediates(): void {
  if (done) return;
  done = true;
  const extra = extraCertificates();
  const t = tls as typeof tls & {
    setDefaultCACertificates?: (certs: string[]) => void;
    getCACertificates?: (type?: 'default' | 'system' | 'bundled' | 'extra') => string[];
  };
  if (typeof t.setDefaultCACertificates === 'function' && typeof t.getCACertificates === 'function') {
    t.setDefaultCACertificates([...t.getCACertificates('default'), ...extra]);
    return;
  }
  console.warn(
    'Varning: den här Node-versionen kan inte lägga till certifikat under körning. Hämtningar från ' +
      'Energimyndigheten kan misslyckas – uppgradera Node (22.19+) eller kör med ' +
      'NODE_EXTRA_CA_CERTS=scripts/certs/globalsign-gcc-r46-ov-tls-ca-2025.pem.',
  );
}
