// YOKE — hand-in entrypoint for the make.fun bounty
// "When the Mountain Calls: The ASCII Roguelike" (revision v2).
//
// Why v2 exists: the v1 entrypoint hand-wrote its own dossier.json
// instead of calling the kit library. The gate rebuilds the dossier
// with buildDossier and compares byte for byte, so the v1 entry failed
// dossier_matches, was never judged, and ranked 7404/7490 with score
// n/a in round 1. This entrypoint follows the kit starter exactly:
// copy game/ and screenshots/ to the output, then write dossier.json
// with buildDossier from vendor/makefun-game.ts, unchanged.
//
// Node 22 standard library only (node:fs, node:path, node:url); also
// runs under bun. Deterministic: same tree in, same bytes out.

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR ?? '/output';

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

// The scorer's own caps: only text_max_bytes shapes the bytes; the
// others refuse an entry the scorer would refuse.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log(`YOKE hand-in written to ${out}: game/, screenshots/, dossier.json (buildDossier)`);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`dossier refused: ${err.message}`);
  process.exitCode = 1;
}
