// NEON CIRCUIT — hand-in program (Node 22, standard library only).
// Copies game/ and screenshots/ from beside this file to /output and writes
// /output/dossier.json with the vendored make.fun library, exactly as the kit's
// starter does. Outside the grader, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//
// The output is fully deterministic: the same repository always writes the same
// bytes, so the grader's two runs match.

import { chmodSync, copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-game.ts';
import { DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The scorer's own caps: only text_max_bytes shapes the bytes; the others refuse
// an entry the scorer would refuse (more than 4 screenshots or one over 256 KiB;
// more than 993 files in game/ or 48 MiB of game files, in all, or a path under
// game/ over 1000 bytes).
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function chmodTree(root: string, dirMode: number, fileMode: number): void {
  // Every directory under /output is 0755 from the moment it is made, and every
  // file is 0644 before exit: a folder staying 0700 for 2 s stops the run.
  // NOTE: never chmod the root itself — in the grader /output is owned by root
  // while this program runs as uid 65534, so chmod on it throws EPERM and the
  // run exits 1. Every subdirectory is already chmodded by its parent's loop.
  for (const entry of readdirSync(root, { withFileTypes: true })) {
    const path = join(root, entry.name);
    if (entry.isDirectory()) {
      chmodTree(path, dirMode, fileMode);
      chmodSync(path, dirMode);
    } else if (entry.isFile()) {
      chmodSync(path, fileMode);
    }
  }
}

// Copy a tree without fs.cpSync: cpSync preserves the source directory modes,
// so copying out of the grader's read-only /bot (dirs 0555) makes the fresh
// destination dirs 0555 and the file copies into them fail EACCES for the
// non-root runner. This copy creates every directory 0755 and every file 0644.
function copyTree(src: string, dest: string): void {
  mkdirSync(dest, { recursive: true, mode: 0o755 });
  chmodSync(dest, 0o755);
  for (const entry of readdirSync(src, { withFileTypes: true })) {
    const srcPath = join(src, entry.name);
    const destPath = join(dest, entry.name);
    if (entry.isDirectory()) {
      copyTree(srcPath, destPath);
    } else if (entry.isFile()) {
      copyFileSync(srcPath, destPath);
      chmodSync(destPath, 0o644);
    }
  }
}

mkdirSync(out, { recursive: true });
// NOTE: do not chmod `out` itself — the grader owns /output, chmod throws EPERM.
if (!existsSync(join(here, 'game', 'index.html'))) {
  console.error('main.ts: game/index.html is missing (the page a browser opens, at game/\'s root)');
  process.exitCode = 1;
  process.exit(1);
}
copyTree(join(here, 'game'), join(out, 'game'));
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  copyTree(join(here, 'screenshots'), join(out, 'screenshots'));
}
chmodTree(out, 0o755, 0o644);

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  chmodSync(join(out, 'dossier.json'), 0o644);
} catch (err) {
  if (!(err instanceof DossierError)) throw err;
  console.error(`main.ts: no dossier.json written: ${err.message}`);
  process.exitCode = 1;
}
