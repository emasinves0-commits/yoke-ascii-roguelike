// YOKE — hand-in entrypoint for the make.fun bounty
// "When the Mountain Calls: The ASCII Roguelike".
//
// The grader runs this file with plain Node (type stripping) from an
// arbitrary working directory, so every source path is resolved from
// this script's own location and every output path from the
// MAKEFUN_OUTPUT_DIR environment variable (OUTPUT_DIR, then /output,
// as fallbacks). The job is small and deterministic:
//
//   1. create the output directory if it does not exist yet
//   2. copy the playable game (game/) into the output, byte for byte
//   3. copy the four staged screenshots (screenshots/) alongside it
//   4. write dossier.json, the entry's metadata card
//   5. leave every written file readable (mode 0644) and exit 0
//
// Standard library only: node:fs and node:path. No network, no clock
// dependence in the dossier, no randomness — the same tree in always
// produces the same tree out.

import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";

// The directory this script lives in. process.argv[1] is the entry
// script's path under both `node main.ts` and `node --experimental-
// strip-types main.ts`, so the build tree is found even when the
// grader's working directory is somewhere else entirely.
const SCRIPT_DIR = dirname(resolve(process.argv[1]));

// Where the hand-in lands. MAKEFUN_OUTPUT_DIR is the contract the
// grader sets; OUTPUT_DIR is the older spelling some harnesses use;
// /output is the last-resort default for a bare local run.
function outputDir(): string {
  const fromEnv = process.env.MAKEFUN_OUTPUT_DIR ?? process.env.OUTPUT_DIR;
  return fromEnv && fromEnv.length > 0 ? resolve(fromEnv) : "/output";
}

// Copy one file and pin its permissions to 0644. copyFileSync keeps
// the source mode on some platforms and not others; the explicit
// chmod makes the result identical everywhere, which matters when
// the grader reads the output as a different user.
function copyFile0644(from: string, to: string): void {
  copyFileSync(from, to);
  chmodSync(to, 0o644);
}

// Recursively mirror a directory tree. Entries are visited in sorted
// order so the walk is deterministic, directories are created as
// they are met, and anything that is neither a regular file nor a
// directory (symlinks, sockets) is skipped rather than followed —
// the hand-in should contain exactly the bytes that were built.
function copyTree(fromDir: string, toDir: string): number {
  mkdirSync(toDir, { recursive: true });
  let copied = 0;
  const names = readdirSync(fromDir).sort();
  for (const name of names) {
    const from = join(fromDir, name);
    const to = join(toDir, name);
    const info = statSync(from);
    if (info.isDirectory()) {
      copied += copyTree(from, to);
    } else if (info.isFile()) {
      copyFile0644(from, to);
      copied += 1;
    }
  }
  return copied;
}

// The dossier is the entry's identity card: title, the one mechanic
// the whole game hangs on, the content numbers a judge can check
// against the cover frame, and the named rival whose five-turn steal
// timer prices every pack-drop. Field order is fixed so the JSON is
// stable across runs.
const DOSSIER = {
  title: "YOKE",
  tagline: "the pack that shields you wakes the pass",
  bounty:
    "u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890",
  genre: "ASCII roguelike",
  mechanic:
    "Pack weight is the wager: every kilo of gear buys armor and " +
    "sells stealth. A heavy pack opens the gates and survives the " +
    "beasts, but its noise and scent wake the pass; drop it and " +
    "you sprint light and quiet while Corv the Toll-Thief counts " +
    "five turns to steal it.",
  content: {
    regions: 9,
    gearPieces: 14,
    beastKinds: 6,
    quests: 3,
  },
  rival: {
    name: "Corv the Toll-Thief",
    stealTimerTurns: 5,
  },
  world:
    "One adventurer crosses the seeded Veyra Pass: nine connected " +
    "regions, one quest per seed (recover the Sun Relic, break the " +
    "curse, or drive out the beast), a true clue kept by Warden " +
    "Sella, and a return leg where the pass has changed behind " +
    "you — avalanche, risen river, harder beasts. Death ends " +
    "the run.",
  encounterDecisions: [
    "step off the telegraphed strike tile",
    "flank the facing for +2",
    "brace to halve the blow and charge a knockback",
    "throw a stone or a toll bell to lure",
    "douse the lamp to lose the moths",
    "drop the pack to sprint light and quiet",
  ],
  controls:
    "WASD / arrows / vi-keys move (bump = strike), F strike, " +
    "B brace, . wait, G take, Shift+D drop pack, T throw stone, " +
    "Y throw bell, I lamp, R potion, E bread, P bait, V weapon, " +
    "X examine, ? help; seeds replay whole passes (?seed=VEYRA-7)",
  files: {
    game: "game/index.html",
    screenshots: [
      "screenshots/1-cover.png",
      "screenshots/2-start.png",
      "screenshots/3-return.png",
      "screenshots/4-end.png",
    ],
  },
};

function main(): void {
  const out = outputDir();
  mkdirSync(out, { recursive: true });

  // The playable game first: index.html plus the src/ modules it
  // loads. If the game tree is missing the entry is broken, so fail
  // loudly instead of handing in an empty folder.
  const gameFrom = join(SCRIPT_DIR, "game");
  if (!existsSync(join(gameFrom, "index.html"))) {
    throw new Error(`game/index.html not found under ${SCRIPT_DIR}`);
  }
  const gameFiles = copyTree(gameFrom, join(out, "game"));

  // The four screenshots are real renders of the game's own code
  // (cover, start, return, end). They are evidence, not decoration,
  // so they ship even though the game itself does not need them.
  const shotsFrom = join(SCRIPT_DIR, "screenshots");
  const shotFiles = existsSync(shotsFrom)
    ? copyTree(shotsFrom, join(out, "screenshots"))
    : 0;

  // The dossier goes last, after the payload it describes, so a
  // reader who sees dossier.json can trust the rest is already in
  // place. Two-space indent plus a trailing newline keeps it
  // diff-friendly.
  const dossierPath = join(out, "dossier.json");
  writeFileSync(dossierPath, JSON.stringify(DOSSIER, null, 2) + "\n", "utf8");
  chmodSync(dossierPath, 0o644);

  console.log(
    `YOKE hand-in written to ${out}: ${gameFiles} game files, ` +
      `${shotFiles} screenshots, dossier.json`,
  );
}

main();
