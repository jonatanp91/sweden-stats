/**
 * Efter en hämtning: återställ datafiler där inget annat än hämtningstiden (`fetchedAt`) har ändrats.
 * Varje hämtning skriver om `fetchedAt` i alla dataset; utan detta steg skulle den schemalagda uppdateringen
 * (.github/workflows/data-update.yml) checka in alla filer varje dygn trots att källorna inte ändrats.
 * Följd: "Hämtad" under ett diagram anger senaste hämtning som gav ny eller ändrad data.
 *
 *   node scripts/keep-changed-data.mjs   → skriver ut vilka filer som behålls respektive återställs
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const DATA_DIRS = ['src/data/datasets', 'public/data', 'public/geo'];

/** Tar bort `fetchedAt` (på alla nivåer) så att två versioner kan jämföras. */
export function withoutFetchedAt(value) {
  if (Array.isArray(value)) return value.map(withoutFetchedAt);
  if (value && typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => k !== 'fetchedAt')
        .map(([k, v]) => [k, withoutFetchedAt(v)]),
    );
  }
  return value;
}

/** Sant om två JSON-texter är lika bortsett från `fetchedAt`. */
export function sameExceptFetchedAt(a, b) {
  try {
    return JSON.stringify(withoutFetchedAt(JSON.parse(a))) === JSON.stringify(withoutFetchedAt(JSON.parse(b)));
  } catch {
    return false; // inte JSON – behandla som ändrad
  }
}

function main() {
  const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });
  const changed = git('diff', '--name-only', '--', ...DATA_DIRS).split('\n').filter(Boolean);
  let kept = 0;
  for (const file of changed) {
    const before = git('show', `HEAD:${file}`);
    const after = readFileSync(file, 'utf8');
    if (file.endsWith('.json') && sameExceptFetchedAt(before, after)) {
      git('checkout', '--', file);
      console.log(`  oförändrad (bara fetchedAt): ${file}`);
    } else {
      kept++;
      console.log(`✓ ändrad: ${file}`);
    }
  }
  const added = git('ls-files', '--others', '--exclude-standard', '--', ...DATA_DIRS).split('\n').filter(Boolean);
  for (const file of added) console.log(`✓ ny: ${file}`);
  console.log(`${kept} ändrade och ${added.length} nya datafiler; ${changed.length - kept} återställda.`);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
