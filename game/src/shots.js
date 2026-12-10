// shots.js — the four screenshot scenes behind ?shot=start|cover|return|end.
// Each scene plays the real rules forward with the autopilot from a fresh
// run, so every frame is a moment a player could reach, and the same seed
// always gives the same frame. The cover stops mid-encounter with a strike
// telegraphed; the return stops on the changed pass; the end plays the run
// out to its outcome.

import { chebyshev } from './actors.js';
import { chooseAction } from './autopilot.js';
import { doAction } from './rules.js';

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

function wraithVisible(state) {
  const p = state.player;
  return state.beasts.some((b) => b.alive && b.kind === 'wraith' && b.region === p.region && state.visible?.has(`${b.x},${b.y}`));
}

const CONDITIONS = {
  // The cover: a mid-run encounter on a well-explored map, gear in hand,
  // a strike telegraphed — the whole game in one frame.
  cover: (state) =>
    state.visitedRegions.size >= 4 && adjacentThreat(state) && visibleCount(state) >= 2 &&
    state.player.hp < state.player.maxHp && exploredHere(state) >= 340 && state.player.carried.length >= 5,
  coverFallback: (state) =>
    state.visitedRegions.size >= 3 && adjacentThreat(state) && exploredHere(state) >= 220,
  // The return: the changed pass made visible — banner, rubble gate, risen
  // river or the wraith the relic woke, on a map the run has explored.
  return: (state, ctx) =>
    state.returnPhase && state.turn - ctx.returnStart >= 2 && exploredHere(state) >= 300 &&
    (blockedGateHere(state) || state.player.region === 3 || wraithVisible(state) ||
      (state.banner && state.turn <= state.banner.untilTurn)),
  returnFallback: (state, ctx) => state.returnPhase && state.turn - ctx.returnStart >= 8 && exploredHere(state) >= 260,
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
