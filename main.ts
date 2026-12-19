// STORM RIDER hand-in program (Node 22, standard library only).
// Copies this repository's game/ and screenshots/ into the output directory
// (MAKEFUN_OUTPUT_DIR outside the grader, /output inside it) and writes
// dossier.json with the vendored make.fun library, so the dossier the judge
// reads is byte-for-byte the one the scorer rebuilds. The output directory
// itself is never removed: it is created if missing, its contents cleared,
// and copied directories are made readable on a best-effort basis, so the
// program also succeeds when the grader mounts /output read-only-owned.

import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync, chmodSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

function clearContents(dir: string): void {
  for (const name of readdirSync(dir)) {
    rmSync(join(dir, name), { recursive: true, force: true });
  }
}

function chmodBestEffort(path: string, mode: number): void {
  try {
    chmodSync(path, mode);
  } catch {
    // Best effort only: a grader-owned mount may refuse chmod, and the copy
    // already carries readable defaults from cpSync.
  }
}

function copyTree(src: string, dst: string): void {
  cpSync(src, dst, { recursive: true });
  chmodBestEffort(dst, 0o755);
}

// Pre-flight: refuse to hand in a broken entry. Checks the pieces the
// scorer requires before anything is copied, so a local run fails loudly
// with the offending path instead of producing an invalid dossier.
function assertEntryValid(root: string): void {
  const index = join(root, 'game', 'index.html');
  if (!existsSync(index) || !statSync(index).isFile()) {
    throw new Error('main.ts: game/index.html is missing');
  }
  const vendor = join(root, 'vendor', 'makefun-game.ts');
  if (!existsSync(vendor) || !statSync(vendor).isFile()) {
    throw new Error('main.ts: vendor/makefun-game.ts is missing');
  }
  const shotsDir = join(root, 'screenshots');
  const shots = existsSync(shotsDir)
    ? readdirSync(shotsDir).filter((n) => !n.startsWith('.')).sort()
    : [];
  if (shots.length < 3 || shots.length > 4) {
    throw new Error(`main.ts: screenshots/ holds ${shots.length} images (need 3 or 4)`);
  }
  for (const name of shots) {
    const path = join(shotsDir, name);
    const bytes = statSync(path).size;
    if (bytes > 262144) {
      throw new Error(`main.ts: screenshots/${name} is ${bytes} bytes (max 262144)`);
    }
    const head = readFileSync(path).subarray(0, 8);
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    const isJpeg = head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
    if (!isPng && !isJpeg) {
      throw new Error(`main.ts: screenshots/${name} is neither PNG nor JPEG`);
    }
  }
}

assertEntryValid(here);

mkdirSync(out, { recursive: true });
clearContents(out);
copyTree(join(here, 'game'), join(out, 'game'));
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
}

// The scorer's caps: only text_max_bytes shapes the dossier bytes; the rest
// refuse an entry the scorer would refuse.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
