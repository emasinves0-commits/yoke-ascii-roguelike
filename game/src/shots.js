// shots.js — the four screenshot scenes behind ?shot=start|cover|return|end.
// Each scene plays the real rules forward with the autopilot from a fresh
// run, so every frame is a moment a player could reach, and the same seed
// always gives the same frame. The cover stops mid-encounter with a strike
// telegraphed; the return stops on the changed pass; the end plays the run
// out to its outcome.

import { chebyshev } from './actors.js';
import { chooseAction } from './autopilot.js';
import { doAction } from './rules.js';
import { armorOf, noiseLevel } from './state.js';

const GATE_GEAR = ['lamp', 'pitons', 'rope', 'cloak', 'waders'];

function adjacentThreat(state) {
  const p = state.player;
  return state.beasts.some(
    (b) => b.alive && b.region === p.region && chebyshev(b.x, b.y, p.x, p.y) <= 1 &&
      (b.intent.type === 'strike' || b.intent.type === 'windup'),
  );
}

function visibleCount(state) {
  const p = state.player;
  return state.beasts.filter((b) => b.alive && b.region === p.region && state.visible?.has(`${b.x},${b.y}`)).length;
}

function blockedGateHere(state) {
  return state.world.regions[state.player.region].gates.some((g) => g.blocked);
}

function exploredHere(state) {
  return state.explored[state.player.region].size;
}

function closeBeast(state) {
  const p = state.player;
  return state.beasts.some(
    (b) => b.alive && b.kind !== 'moth' && b.region === p.region &&
      state.visible?.has(`${b.x},${b.y}`) && chebyshev(b.x, b.y, p.x, p.y) <= 2,
  );
}

function wraithVisible(state) {
  const p = state.player;
  return state.beasts.some((b) => b.alive && b.kind === 'wraith' && b.region === p.region && state.visible?.has(`${b.x},${b.y}`));
}

const CONDITIONS = {
  // The cover (v3): the frame must PROVE the title — armor actually worn
  // (armor >= 1), stealth actually sold (noise >= 1), gate gear in the
  // pack, a strike telegraphed, a second beast watching. The v2 cover
  // read Armor 0 / NOISE 0 and contradicted its own name on the sheet.
  cover: (state) =>
    state.visitedRegions.size >= 4 && adjacentThreat(state) && visibleCount(state) >= 2 &&
    state.player.region !== 2 && closeBeast(state) &&
    state.player.hp < state.player.maxHp && exploredHere(state) >= 300 &&
    armorOf(state) >= 1 && noiseLevel(state) >= 1 &&
    state.player.carried.some((g) => GATE_GEAR.includes(g)),
  coverFallback: (state) =>
    state.visitedRegions.size >= 3 && adjacentThreat(state) && exploredHere(state) >= 220 &&
    armorOf(state) >= 1 && noiseLevel(state) >= 1,
  // The return (v3): changed pass AND a beast close enough to price the
  // choice cards honestly — v2 staged a moth at distance 5 under cards
  // telling the player to step off a red tile that did not exist.
  return: (state, ctx) =>
    state.returnPhase && state.turn - ctx.returnStart >= 1 && exploredHere(state) >= 200 &&
    closeBeast(state) && state.banner && state.turn <= state.banner.untilTurn,
  returnFallback: (state, ctx) =>
    state.returnPhase && state.turn - ctx.returnStart >= 8 && exploredHere(state) >= 240 && closeBeast(state),
  end: (state) => state.outcome !== null,
};

/**
 * Stage `name` on a fresh state. Returns a small report {turns, outcome}
 * the screenshot tooling can log; the frame itself is render()'s job.
 */
export function stageShot(name, state, rng) {
  if (name === 'start') {
    state.briefing = true;
    return { turns: 0, outcome: null };
  }
  state.briefing = false;
  const ctx = { returnStart: -1 };
  const primary = CONDITIONS[name] || CONDITIONS.end;
  const fallback = CONDITIONS[`${name}Fallback`] || primary;
  const maxTurns = name === 'cover' ? 700 : 2400;
  let turns = 0;
  while (turns < maxTurns && !state.outcome) {
    if (state.returnPhase && ctx.returnStart < 0) ctx.returnStart = state.turn;
    if (primary(state, ctx)) break;
    if (turns > maxTurns * 0.6 && fallback(state, ctx)) break;
    const action = chooseAction(state);
    if (!action) break;
    doAction(state, action, rng);
    turns++;
  }
  if (name === 'end') {
    let guard = 0;
    while (!state.outcome && guard++ < 2400) {
      const action = chooseAction(state);
      if (!action) break;
      doAction(state, action, rng);
      turns++;
    }
  }
  return { turns, outcome: state.outcome };
}
