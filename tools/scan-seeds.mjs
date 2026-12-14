// scan-seeds.mjs — v3 staging scan: find seeds whose REAL autopilot run
// produces screenshot moments that prove the title. The v2 cover showed
// Armor 0 / NOISE 0 under a title promising armor-for-stealth, and a true
// clue saying no gate gear was needed — the sheet contradicted the game.
// A v3 seed must stage: cover with armor>=1, noise>=1 (new thresholds),
// a telegraphed strike, >=2 visible beasts, gate gear in the pack; a clue
// that names gate gear; a return frame with a visible beast; a win.
import { makeRng } from '../game/src/rng.js';
import { buildWorld } from '../game/src/worldgen.js';
import { createState, armorOf, packWeight } from '../game/src/state.js';
import { initRun, doAction } from '../game/src/rules.js';
import { chooseAction } from '../game/src/autopilot.js';
import { chebyshev } from '../game/src/actors.js';

const noise3 = (kg) => (kg >= 7 ? 3 : kg >= 4.5 ? 2 : kg >= 2.5 ? 1 : 0);
const GATE_GEAR = ['lamp', 'pitons', 'rope', 'cloak', 'waders'];

function scan(seed) {
  const world = buildWorld(seed);
  const state = createState(world);
  const rng = makeRng(`${seed}:run`);
  initRun(state);
  state.briefing = false;
  let cover = null;
  let ret = null;
  let returnStart = -1;
  for (let t = 0; t < 3000 && !state.outcome; t++) {
    const p = state.player;
    if (state.returnPhase && returnStart < 0) returnStart = state.turn;
    const vis = state.beasts.filter((b) => b.alive && b.region === p.region && state.visible?.has(`${b.x},${b.y}`));
    const threat = vis.find((b) => chebyshev(b.x, b.y, p.x, p.y) <= 1 && (b.intent.type === 'strike' || b.intent.type === 'windup'));
    if (!cover && threat && vis.length >= 2 && state.visitedRegions.size >= 4 &&
        armorOf(state) >= 1 && noise3(packWeight(state)) >= 1 &&
        p.region !== 2 && threat.kind !== 'moth' &&
        p.carried.some((g) => GATE_GEAR.includes(g)) && p.hp < p.maxHp) {
      cover = { turn: state.turn, region: p.region + 1, kg: packWeight(state), armor: armorOf(state),
        noise: noise3(packWeight(state)), gear: p.carried.join(','), beast: threat.kind, vis: vis.length, hp: p.hp };
    }
    const bannerOn = !!(state.banner && state.turn <= state.banner.untilTurn);
    // Player must not hide under the banner: camera rows 15 of 19, banner
    // covers roughly the top 7 screen rows.
    const oy = Math.max(0, Math.min(19 - 15, p.y - 7));
    const playerRow = p.y - oy;
    if (!ret && state.returnPhase && state.turn - returnStart >= 2 && vis.length >= 1 &&
        vis[0].kind !== 'moth' && chebyshev(vis[0].x, vis[0].y, p.x, p.y) <= 2 &&
        state.explored[p.region].size >= 200 && bannerOn && playerRow >= 8) {
      ret = { turn: state.turn, region: p.region + 1, beast: vis[0].kind, dist: chebyshev(vis[0].x, vis[0].y, p.x, p.y),
        banner: !!(state.banner && state.turn <= state.banner.untilTurn) };
    }
    const action = chooseAction(state);
    if (!action) break;
    doAction(state, action, rng);
  }
  return { seed, quest: world.quest.type, gateLine: world.clue.gateLine, cover, ret,
    win: state.outcome?.win === true, turns: state.turn, regions: state.visitedRegions.size };
}

const words = ['VEYRA', 'CAIRN', 'SCREE', 'TOLL', 'SUMMIT', 'WINDGAP', 'LANTERN', 'FORD', 'YOKE', 'CORV', 'SHRINE', 'ICEWALL'];
const seeds = [];
for (const w of words) for (let n = 1; n <= 40; n++) seeds.push(`${w}-${n * 37 % 900 + 100}`);
let hits = 0;
for (const seed of seeds) {
  const r = scan(seed);
  const clueOk = !/no gate gear/i.test(r.gateLine);
  if (r.cover && r.ret && r.win && clueOk) {
    hits++;
    console.log(JSON.stringify(r));
    if (hits >= 12) break;
  }
}
console.log(`hits=${hits} scanned<=${seeds.length}`);
