// state.js — one run of YOKE: the adventurer, the beasts, the pack,
// the quest and the ledger the run ends with. Creation only; the turn rules
// that change this state live in rules.js, beast thinking in actors.js.

import { GEAR } from './data.js';

export const PLAYER_MAX_HP = 20;

let nextId = 1;

/** A fresh beast instance from a worldgen spawn. */
export function makeBeast(spawn, regionId) {
  return {
    id: nextId++,
    kind: spawn.kind,
    name: spawn.name || null,
    region: regionId,
    x: spawn.x,
    y: spawn.y,
    hp: null, // filled from BEASTS by rules on first use
    facing: { dx: -1, dy: 0 },
    intent: { type: 'wait' },
    alive: true,
    actClock: 0,
    slipped: false,
    luredTurns: 0,
    lureTarget: null,
  };
}

/** Create the run state for a built world. */
export function createState(world) {
  const beasts = [];
  for (const r of world.regions) {
    for (const s of r.spawns) beasts.push(makeBeast(s, r.id));
  }
  const state = {
    world,
    turn: 0,
    player: {
      region: world.start.region,
      x: world.start.x,
      y: world.start.y,
      hp: PLAYER_MAX_HP,
      maxHp: PLAYER_MAX_HP,
      facing: { dx: 1, dy: 0 },
      carried: ['sword', 'bread'], // gear ids in hand + pack together
      weapon: 'sword',
      lampOn: false,
      braced: false,
      speedLeft: 1,
      packDropped: null, // {region, x, y, turns}
      packContents: [], // gear ids riding in a dropped/stashed pack
      packState: 'on', // 'on' | 'dropped' | 'carried-by-corv' | 'stashed'
      stones: 2,
    },
    beasts,
    corv: {
      active: false,
      region: 4,
      x: 38,
      y: 6,
      hp: 8,
      alive: true,
      mode: 'idle', // idle | steal | flee | stunned
      stunTurns: 0,
      intent: { type: 'wait' },
      facing: { dx: -1, dy: 0 },
    },
    questState: 'seek', // seek | return | done
    carryingQuest: false,
    curseBroken: false,
    beastDriven: false,
    curseClock: 0,
    returnPhase: false,
    riverRisen: false,
    avalancheDone: false,
    dmgBonus: 0,
    bell: null, // {region, x, y, turnsLeft}
    bait: null, // {region, x, y, turnsLeft}
    explored: world.regions.map(() => new Set()),
    visitedRegions: new Set([0]),
    kills: 0,
    gearFound: 2,
    log: [],
    ledger: [], // return-phase changes + quest milestones, with turn numbers
    banner: null, // {title, lines, untilTurn}
    outcome: null, // {win, cause}
    lastDamageFrom: null,
    wraithSpawnedFor: new Set(),
    helpOpen: false,
    briefing: true,
  };
  pushLog(state, `Seed ${world.seed}. ${world.clue.questLine}`);
  pushLog(state, `TRUE CLUE: ${world.clue.gateLine} ${world.clue.warning}`);
  pushLog(state, 'Warden Sella: "The pack that saves you wakes the pass. Mind its weight."');
  return state;
}

export function pushLog(state, text) {
  state.log.push(text);
  if (state.log.length > 40) state.log.splice(0, state.log.length - 40);
}

export function pushLedger(state, text) {
  state.ledger.push({ turn: state.turn, text });
}

/** Gear ids currently usable: carried gear counts only while the pack is on,
 *  except hand gear (weapon, lamp), which stays with the adventurer. */
export function usableGear(state) {
  const p = state.player;
  if (p.packState === 'on') return p.carried.slice();
  return p.carried.filter((g) => GEAR[g] && GEAR[g].hand);
}

export function hasGear(state, gearId) {
  return usableGear(state).includes(gearId);
}

export function countGear(state, gearId) {
  return state.player.carried.filter((g) => g === gearId).length;
}

/** Total carried weight in kg (pack contents included while the pack is on). */
export function packWeight(state) {
  const p = state.player;
  let kg = 0;
  for (const g of p.carried) kg += GEAR[g] ? GEAR[g].kg : 0;
  kg += p.stones * GEAR.stone.kg;
  if (state.carryingQuest) kg += state.world.quest.itemKg || 0;
  return Math.round(kg * 10) / 10;
}

/** Noise 0..3 from weight: the pass hears a heavy pack coming.
 * v3 thresholds (2.5/4.5/7 kg): the v2 ladder (5/9/14) sat above every
 * pack a normal run carries, so the title's trade — armor bought with
 * stealth — never fired: the R2 cover frame read NOISE 0/3 at 3.6 kg.
 * Now sword+bread alone is silent (1.6 kg), one gate tool is audible,
 * a full gate kit is loud, and carrying the 6 kg Sun Relic home is
 * NOISE 3 — every beast's scent radius grows by the noise level. */
export function noiseLevel(state) {
  if (state.player.packState !== 'on') return 0;
  const kg = packWeight(state);
  if (kg >= 7) return 3;
  if (kg >= 4.5) return 2;
  if (kg >= 2.5) return 1;
  return 0;
}

/** Armor from carried gear; a dropped pack takes its armor with it. */
export function armorOf(state) {
  let armor = 0;
  for (const g of usableGear(state)) armor += GEAR[g]?.armor || 0;
  return armor;
}

/** Live score: quest, ground covered, beasts felled, gear found, time. */
export function scoreOf(state) {
  let score = state.visitedRegions.size * 40 + state.kills * 20 + state.gearFound * 15 - state.turn;
  if (state.outcome?.win) score += 1000 + state.player.hp * 5;
  if (state.questState === 'return') score += 300;
  return Math.max(0, score);
}

/** The run's outcome ledger, shown at death or victory. */
export function outcomeLedger(state) {
  const p = state.player;
  const lines = [
    `Seed ${state.world.seed} · Quest: ${state.world.quest.verb}`,
    `Turns ${state.turn} · Regions ${state.visitedRegions.size}/9 · Beasts felled ${state.kills}`,
    `Gear found ${state.gearFound} · Pack ${packWeight(state)} kg · HP ${Math.max(0, p.hp)}/${p.maxHp}`,
  ];
  if (state.outcome) {
    lines.push(state.outcome.win ? 'Outcome: the pass let you go.' : `Outcome: death — ${state.outcome.cause}.`);
  }
  lines.push(`Score ${scoreOf(state)}`);
  return lines;
}
