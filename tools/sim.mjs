// sim.mjs — headless balance + solvability harness for LOADSTONE.
// Runs the autopilot across seeds and reports wins, deaths, stalls and
// whether the screenshot conditions trigger. Node only; not shipped in game/.
import { makeRng } from '../game/src/rng.js';
import { buildWorld } from '../game/src/worldgen.js';
import { createState } from '../game/src/state.js';
import { initRun, doAction } from '../game/src/rules.js';
import { chooseAction } from '../game/src/autopilot.js';
import { chebyshev } from '../game/src/actors.js';

function adjacentThreat(state) {
  const p = state.player;
  return state.beasts.some((b) => b.alive && b.region === p.region && chebyshev(b.x, b.y, p.x, p.y) <= 1 && (b.intent.type === 'strike' || b.intent.type === 'windup'));
}
function visibleCount(state) {
  const p = state.player;
  return state.beasts.filter((b) => b.alive && b.region === p.region && state.visible?.has(`${b.x},${b.y}`)).length;
}

function runSeed(seed, maxTurns = 3000) {
  const world = buildWorld(seed);
  const state = createState(world);
  const rng = makeRng(`${seed}:run`);
  initRun(state);
  state.briefing = false;
  let coverAt = -1;
  let returnAt = -1;
  let returnStart = -1;
  let lastProgress = 0;
  let lastKey = '';
  for (let t = 0; t < maxTurns; t++) {
    if (state.returnPhase && returnStart < 0) returnStart = state.turn;
    if (coverAt < 0 && state.visitedRegions.size >= 4 && adjacentThreat(state) && visibleCount(state) >= 2 && state.player.hp < state.player.maxHp) coverAt = state.turn;
    if (returnAt < 0 && state.returnPhase && state.turn - returnStart >= 3 && (state.world.regions[state.player.region].gates.some((g) => g.blocked) || state.player.region === 3)) returnAt = state.turn;
    if (state.outcome) break;
    const key = `${state.player.region},${state.player.x},${state.player.y},${state.questState},${state.player.hp}`;
    if (key !== lastKey) { lastKey = key; lastProgress = t; }
    const action = chooseAction(state);
    if (!action) break;
    doAction(state, action, rng);
  }
  return {
    seed,
    quest: world.quest.type,
    win: state.outcome?.win === true,
    dead: state.outcome ? !state.outcome.win : false,
    cause: state.outcome?.cause || 'no outcome (stall/timeout)',
    turns: state.turn,
    regions: state.visitedRegions.size,
    kills: state.kills,
    hp: state.player.hp,
    coverAt,
    returnAt,
    stalled: !state.outcome,
  };
}

const seeds = process.argv.slice(2).length ? process.argv.slice(2) : ['VEYRA-7', 'CAIRN-101', 'SCREE-202', 'TOLL-303', 'SUMMIT-404', 'WINDGAP-505', 'LANTERN-606', 'FORD-707', 'VEYRA-808', 'CAIRN-909', 'SCREE-111', 'TOLL-222'];
let wins = 0;
for (const seed of seeds) {
  const r = runSeed(seed);
  if (r.win) wins++;
  console.log(`${r.seed} quest=${r.quest} win=${r.win} dead=${r.dead} turns=${r.turns} regions=${r.regions} kills=${r.kills} hp=${r.hp} cover@${r.coverAt} return@${r.returnAt} :: ${r.cause}`);
}
console.log(`WINS ${wins}/${seeds.length}`);
