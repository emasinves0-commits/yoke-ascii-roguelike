// autopilot.js — a quest-aware player for YOKE's screenshot scenes and
// balance tests. It reads the same state a human sees (plus the world's gear
// placement, as the starter's autopilot read its world), pathfinds across
// regions and gates, fetches gate gear in chain order, and fights with the
// game's own verbs: step off strike tiles, flank, brace, drink. Every
// screenshot is a real run played by these rules.

import { BEASTS, GEAR, REGION_W, REGION_H } from './data.js';
import { tileAt, regionPath, gateBetween } from './worldgen.js';
import { chebyshev, playerPassable, beastAt } from './actors.js';
import { isFlank } from './rules.js';
import { hasGear, countGear } from './state.js';

const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

function strikeTiles(state) {
  const set = new Set();
  for (const b of state.beasts) {
    if (b.alive && b.region === state.player.region && (b.intent.type === 'strike' || b.intent.type === 'windup')) {
      set.add(`${b.intent.tx},${b.intent.ty}`);
    }
  }
  return set;
}

function adjacentBeasts(state) {
  const p = state.player;
  return state.beasts.filter((b) => b.alive && b.region === p.region && chebyshev(b.x, b.y, p.x, p.y) <= 1);
}

function visibleBeasts(state) {
  const p = state.player;
  return state.beasts.filter((b) => b.alive && b.region === p.region && state.visible?.has(`${b.x},${b.y}`));
}

/** Dijkstra over (region, x, y) with a binary heap; returns the full step
 *  list [{region,x,y}, ...] from the player to the target, or null. */
function computePath(state, target) {
  const p = state.player;
  const strikes = strikeTiles(state);
  const startKey = `${p.region},${p.x},${p.y}`;
  const dist = new Map([[startKey, 0]]);
  const prev = new Map();
  const heap = [{ region: p.region, x: p.x, y: p.y, d: 0 }];
  const push = (node) => {
    heap.push(node);
    let i = heap.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (heap[parent].d <= heap[i].d) break;
      [heap[parent], heap[i]] = [heap[i], heap[parent]];
      i = parent;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let i = 0;
      for (;;) {
        const l = i * 2 + 1;
        const r = l + 1;
        let m = i;
        if (l < heap.length && heap[l].d < heap[m].d) m = l;
        if (r < heap.length && heap[r].d < heap[m].d) m = r;
        if (m === i) break;
        [heap[m], heap[i]] = [heap[i], heap[m]];
        i = m;
      }
    }
    return top;
  };
  const isTarget = (n) => n.region === target.region && n.x === target.x && n.y === target.y;
  let found = null;
  while (heap.length) {
    const cur = pop();
    const ck = `${cur.region},${cur.x},${cur.y}`;
    if (cur.d > (dist.get(ck) ?? Infinity)) continue;
    if (isTarget(cur)) { found = cur; break; }
    const region = state.world.regions[cur.region];
    for (const [dx, dy] of DIRS8) {
      const nx = cur.x + dx;
      const ny = cur.y + dy;
      if (nx < 0 || ny < 0 || nx >= REGION_W || ny >= REGION_H) continue;
      const gate = region.gates.find((g) => g.x === nx && g.y === ny);
      let next = null;
      let cost = 1;
      if (gate) {
        if (gate.blocked) continue;
        if (gate.needs && !hasGear(state, gate.needs)) continue;
        const back = state.world.regions[gate.to].gates.find((g) => g.to === cur.region);
        const inward = { E: [-1, 0], W: [1, 0], S: [0, -1], N: [0, 1] }[back.side];
        next = { region: gate.to, x: back.x + inward[0], y: back.y + inward[1] };
        cost = 2;
      } else {
        if (!playerPassable(state, region, nx, ny)) continue;
        const beast = beastAt(state, cur.region, nx, ny);
        const targetBeast = target.beastId && beast?.id === target.beastId;
        if (beast && !targetBeast) continue;
        const ch = tileAt(region, nx, ny);
        if (ch === ':') cost += 3;
        if (ch === '~') cost += 2;
        if (strikes.has(`${nx},${ny}`) && cur.region === p.region) cost += 6;
        next = { region: cur.region, x: nx, y: ny };
        // Ice carries the mover: model the slide so paths land where the
        // body lands, instead of oscillating across a frozen patch.
        if (ch === '=') {
          let sx = nx;
          let sy = ny;
          for (let i = 0; i < 14; i++) {
            const tx = sx + dx;
            const ty = sy + dy;
            if (tileAt(region, tx, ty) !== '=') break;
            if (beastAt(state, cur.region, tx, ty)) break;
            if (region.gates.some((g) => g.x === tx && g.y === ty)) break;
            if (!playerPassable(state, region, tx, ty)) break;
            sx = tx;
            sy = ty;
          }
          next = { region: cur.region, x: sx, y: sy };
          cost += 1;
        }
      }
      const nk = `${next.region},${next.x},${next.y}`;
      const nd = cur.d + cost;
      if (nd < (dist.get(nk) ?? Infinity)) {
        dist.set(nk, nd);
        prev.set(nk, cur);
        push({ ...next, d: nd });
      }
    }
  }
  if (!found) return null;
  const steps = [];
  let cur = found;
  while (cur && `${cur.region},${cur.x},${cur.y}` !== startKey) {
    steps.unshift({ region: cur.region, x: cur.x, y: cur.y });
    cur = prev.get(`${cur.region},${cur.x},${cur.y}`);
  }
  return steps;
}

/** First step toward the target, following a cached path while it holds. */
function pathStep(state, target) {
  const p = state.player;
  const targetKey = `${target.region},${target.x},${target.y},${target.beastId || ''}`;
  const cache = state._pathCache;
  if (cache && cache.targetKey === targetKey && cache.steps.length) {
    const next = cache.steps[0];
    const here = cache.at;
    if (here.region === p.region && here.x === p.x && here.y === p.y) {
      const blockedHere = next.region === p.region && beastAt(state, p.region, next.x, next.y) && !(target.beastId && beastAt(state, p.region, next.x, next.y)?.id === target.beastId);
      if (!blockedHere) {
        cache.steps.shift();
        cache.at = next;
        return next;
      }
    }
  }
  const steps = computePath(state, target);
  if (!steps || !steps.length) {
    state._pathCache = null;
    return null;
  }
  state._pathCache = { targetKey, steps: steps.slice(1), at: steps[0] };
  return steps[0];
}

function gearSpot(state, gearId) {
  for (const r of state.world.regions) {
    const item = r.items.find((it) => it.gear === gearId);
    if (item) return { region: r.id, x: item.x, y: item.y };
  }
  return null;
}

/** The tile the autopilot is trying to reach this turn. */
function objective(state) {
  const p = state.player;
  const world = state.world;
  // A lost pack outranks everything: gates home may want its gear.
  if (p.packState !== 'on' && p.packDropped && p.packState !== 'carried-by-corv') {
    return { region: p.packDropped.region, x: p.packDropped.x, y: p.packDropped.y };
  }
  let goal;
  if (state.questState === 'return' || state.questState === 'done') {
    const cairn = world.regions[0].cairn;
    goal = { region: 0, x: cairn.x, y: cairn.y };
  } else if (world.quest.type === 'curse' && state.carryingQuest) {
    const altar = world.regions[8].altar;
    goal = { region: 8, x: altar.x, y: altar.y };
  } else if (world.quest.type === 'beast') {
    const beast = state.beasts.find((b) => b.kind === 'beast' && b.alive);
    goal = beast ? { region: beast.region, x: beast.x, y: beast.y, beastId: beast.id } : { region: world.quest.targetRegion, x: 23, y: 9 };
  } else {
    const spot = gearSpot(state, world.quest.type === 'relic' ? 'relic' : 'curse-stone');
    goal = spot || { region: world.quest.targetRegion, x: 23, y: 9 };
  }
  // Gate-gear chain by region reachability: with the gear in hand, which
  // regions can the adventurer actually reach? If the goal region is not
  // among them, the next target is a frontier gear — one lying in a
  // reachable region that opens a gate out of the reachable set. This
  // handles chains (pitons behind the lamp gate) and detours (rope around
  // an avalanche) alike.
  const blocked = new Set();
  for (const r of world.regions) for (const g of r.gates) if (g.blocked) blocked.add(`${Math.min(r.id, g.to)}-${Math.max(r.id, g.to)}`);
  const reachable = new Set([p.region]);
  const queue = [p.region];
  while (queue.length) {
    const cur = queue.shift();
    for (const g of world.regions[cur].gates) {
      if (g.blocked) continue;
      if (g.needs && !hasGear(state, g.needs)) continue;
      if (!reachable.has(g.to)) {
        reachable.add(g.to);
        queue.push(g.to);
      }
    }
  }
  if (!reachable.has(goal.region)) {
    const frontierNeeds = new Set();
    for (const rid of reachable) {
      for (const g of world.regions[rid].gates) {
        if (!g.blocked && g.needs && !reachable.has(g.to)) frontierNeeds.add(g.needs);
      }
    }
    let fallback = null;
    for (const gearId of Object.keys(GEAR)) {
      if (hasGear(state, gearId)) continue;
      const spot = gearSpot(state, gearId);
      if (!spot || !reachable.has(spot.region)) continue;
      if (frontierNeeds.has(gearId)) return spot;
      if (!fallback) fallback = spot;
    }
    if (fallback) return fallback;
  }
  // Opportunistic: spear, armor and potions in the current region. A chosen
  // detour is kept (hysteresis) until taken or clearly out of reach, so the
  // objective never flips back and forth across a distance boundary.
  const region = world.regions[p.region];
  const skip = state._skipGear || new Set();
  if (state._detour) {
    const d = state._detour;
    const item = world.regions[d.region]?.items.find((it) => it.gear === d.gear && it.x === d.x && it.y === d.y);
    if (item && d.region === p.region && chebyshev(item.x, item.y, p.x, p.y) <= 22 && !skip.has(d.gear)) {
      return { region: d.region, x: d.x, y: d.y, gear: d.gear };
    }
    state._detour = null;
  }
  for (const want of ['spear', 'mail', 'helm', 'potion', 'salt', 'bell', 'bait']) {
    if (skip.has(want)) continue;
    if (!hasGear(state, want) || (want === 'potion' && countGear(state, 'potion') < 2)) {
      const item = region.items.find((it) => it.gear === want);
      if (item && chebyshev(item.x, item.y, p.x, p.y) <= 14) {
        state._detour = { gear: want, region: p.region, x: item.x, y: item.y };
        return { region: p.region, x: item.x, y: item.y, gear: want };
      }
    }
  }
  return goal;
}

function safeMoves(state) {
  const p = state.player;
  const region = state.world.regions[p.region];
  const strikes = strikeTiles(state);
  const moves = [];
  for (const [dx, dy] of DIRS8) {
    const nx = p.x + dx;
    const ny = p.y + dy;
    if (beastAt(state, p.region, nx, ny)) continue;
    const gate = region.gates.find((g) => g.x === nx && g.y === ny);
    if (gate) {
      if (!gate.blocked && (!gate.needs || hasGear(state, gate.needs))) moves.push({ dx, dy, gate: true });
      continue;
    }
    if (!playerPassable(state, region, nx, ny)) continue;
    moves.push({ dx, dy, struck: strikes.has(`${nx},${ny}`), scree: tileAt(region, nx, ny) === ':' });
  }
  return moves;
}

/** One autopilot decision. */
export function chooseAction(state) {
  const p = state.player;
  if (state.outcome) return null;
  const region = state.world.regions[p.region];

  // Free stances first.
  if (region.dark && hasGear(state, 'lamp') && !p.lampOn) return { type: 'lamp' };
  const moths = visibleBeasts(state).filter((b) => b.kind === 'moth');
  if (!region.dark && p.lampOn && moths.length >= 2) return { type: 'lamp' };
  if (hasGear(state, 'spear') && p.weapon !== 'spear' && !adjacentBeasts(state).length) return { type: 'weapon' };

  // Pick up what we stand on.
  const standingItem = region.items.find((it) => it.x === p.x && it.y === p.y);
  const standingPack = (p.packState === 'dropped' || p.packState === 'stashed') && p.packDropped?.region === p.region && p.packDropped.x === p.x && p.packDropped.y === p.y;
  if (standingPack) return { type: 'pickup' };
  if (standingItem) return { type: 'pickup' };

  // Healing.
  if (p.hp <= 7 && countGear(state, 'potion') > 0 && p.packState === 'on') return { type: 'potion' };
  if (p.hp <= 5 && countGear(state, 'bread') > 0 && p.packState === 'on') return { type: 'bread' };

  // Combat: a strike is coming at the tile we stand on.
  const strikes = strikeTiles(state);
  const threatened = strikes.has(`${p.x},${p.y}`);
  const adjacent = adjacentBeasts(state);
  const weapon = GEAR[p.weapon] || GEAR.sword;
  if (threatened) {
    const attacker = adjacent.find((b) => b.intent.type === 'strike' || b.intent.type === 'windup');
    if (attacker && attacker.hp <= weapon.dmg[0] + (isFlank(state, attacker) ? 2 : 0) + (p.braceCharge ? 2 : 0)) {
      return { type: 'move', dx: Math.sign(attacker.x - p.x), dy: Math.sign(attacker.y - p.y) };
    }
    const moves = safeMoves(state).filter((m) => !m.struck);
    // Dodge streak: dodging is a tactic, not a home. After three dodges
    // the autopilot answers — braced if hurt, striking if charged.
    state._dodgeStreak = (state._dodgeStreak || 0) + 1;
    if (state._dodgeStreak >= 3 && adjacent.length) {
      const target = adjacent.slice().sort((a, b) => (b.kind === 'beast') - (a.kind === 'beast') || a.hp - b.hp)[0];
      if (p.braceCharge || p.hp > 10) {
        state._dodgeStreak = 0;
        return { type: 'move', dx: Math.sign(target.x - p.x), dy: Math.sign(target.y - p.y) };
      }
      return { type: 'brace' };
    }
    // Against a brute, dodging onto its flank beats dodging along the route.
    if (attacker?.kind === 'brute') {
      const flankMove = moves.find((m) => {
        if (chebyshev(p.x + m.dx, p.y + m.dy, attacker.x, attacker.y) > 1) return false;
        const vx = Math.sign(p.x + m.dx - attacker.x);
        const vy = Math.sign(p.y + m.dy - attacker.y);
        const f = attacker.facing;
        return !(vx === f.dx && vy === f.dy) && !(f.dx !== 0 && f.dy === 0 && vx === f.dx) && !(f.dy !== 0 && f.dx === 0 && vy === f.dy);
      });
      if (flankMove) return { type: 'move', dx: flankMove.dx, dy: flankMove.dy };
      if (p.hp <= 12 && attacker.intent.type === 'windup' && !p.braceCharge) return { type: 'brace' };
    }
    // Dodge along the route first: a step that dodges AND progresses.
    const goal = objective(state);
    const step = pathStep(state, goal);
    if (step && step.region === p.region) {
      const progress = moves.find((m) => p.x + m.dx === step.x && p.y + m.dy === step.y);
      if (progress) return { type: 'move', dx: progress.dx, dy: progress.dy };
    }
    if (step && step.region !== p.region) {
      const gateMove = moves.find((m) => m.gate);
      if (gateMove) return { type: 'move', dx: gateMove.dx, dy: gateMove.dy };
    }
    // No progressing dodge: trade blows while healthy instead of dancing
    // in place — a hound re-telegraphs every turn and must be answered.
    if (attacker && (p.hp > 10 || isFlank(state, attacker))) {
      state._dodgeStreak = 0;
      return { type: 'move', dx: Math.sign(attacker.x - p.x), dy: Math.sign(attacker.y - p.y) };
    }
    if (moves.length) {
      moves.sort((a, b) => {
        const da = attacker ? -chebyshev(p.x + a.dx, p.y + a.dy, attacker.x, attacker.y) : 0;
        const db = attacker ? -chebyshev(p.x + b.dx, p.y + b.dy, attacker.x, attacker.y) : 0;
        return da - db || (a.scree ? 1 : 0) - (b.scree ? 1 : 0);
      });
      return { type: 'move', dx: moves[0].dx, dy: moves[0].dy };
    }
    return { type: 'brace' };
  }
  if (adjacent.length) {
    state._dodgeStreak = 0;
    const beast = adjacent.sort((a, b) => (b.kind === 'beast') - (a.kind === 'beast') || a.hp - b.hp)[0];
    const flank = isFlank(state, beast);
    if (!flank && beast.kind === 'brute') {
      // Step to a flank tile: adjacent to the beast, outside its facing.
      const moves = safeMoves(state).filter((m) => !m.struck && chebyshev(p.x + m.dx, p.y + m.dy, beast.x, beast.y) <= 1);
      const flankMove = moves.find((m) => {
        const vx = Math.sign(p.x + m.dx - beast.x);
        const vy = Math.sign(p.y + m.dy - beast.y);
        const f = beast.facing;
        return !(vx === f.dx && vy === f.dy) && !(f.dx !== 0 && f.dy === 0 && vx === f.dx) && !(f.dy !== 0 && f.dx === 0 && vy === f.dy);
      });
      if (flankMove) return { type: 'move', dx: flankMove.dx, dy: flankMove.dy };
    }
    if (p.hp <= 6 && beast.intent.type === 'windup') return { type: 'brace' };
    return { type: 'move', dx: Math.sign(beast.x - p.x), dy: Math.sign(beast.y - p.y) };
  }
  // Spear work at reach 2.
  if (weapon.reach >= 2) {
    const target = visibleBeasts(state).find((b) => chebyshev(b.x, b.y, p.x, p.y) === 2 && Math.abs(b.x - p.x) !== 1 || (chebyshev(b.x, b.y, p.x, p.y) === 2 && (b.x === p.x || b.y === p.y)));
    if (target && (target.x === p.x || target.y === p.y || Math.abs(target.x - p.x) === Math.abs(target.y - p.y))) {
      return { type: 'strike' };
    }
  }

  // Travel.
  const goal = objective(state);
  if (goal.region === p.region && goal.x === p.x && goal.y === p.y) return { type: 'wait' };
  const step = pathStep(state, goal);
  if (!step) {
    // An unreachable opportunistic detour is dropped, never chased forever.
    if (goal.gear) {
      state._skipGear = state._skipGear || new Set();
      state._skipGear.add(goal.gear);
      return chooseAction(state);
    }
    // Stall-breaker: head for the gate that leads toward the goal region,
    // or any safe step — waiting forever helps no one.
    const blockedSet = new Set();
    for (const r of state.world.regions) for (const g of r.gates) if (g.blocked) blockedSet.add(`${Math.min(r.id, g.to)}-${Math.max(r.id, g.to)}`);
    const path = regionPath(p.region, goal.region, blockedSet) || regionPath(p.region, goal.region) || [p.region];
    const nextRegion = path.length > 1 ? path[1] : p.region;
    const gate = region.gates.find((g) => g.to === nextRegion && !g.blocked && (!g.needs || hasGear(state, g.needs)))
      || region.gates.find((g) => !g.blocked && (!g.needs || hasGear(state, g.needs)));
    if (gate) {
      const near = { region: p.region, x: gate.x === 0 ? 1 : gate.x === REGION_W - 1 ? REGION_W - 2 : gate.x, y: gate.y === 0 ? 1 : gate.y === REGION_H - 1 ? REGION_H - 2 : gate.y };
      const gateStep = pathStep(state, near);
      if (gateStep && gateStep.region === p.region) return { type: 'move', dx: Math.sign(gateStep.x - p.x), dy: Math.sign(gateStep.y - p.y) };
      if (chebyshev(gate.x, gate.y, p.x, p.y) <= 1 && (!gate.needs || hasGear(state, gate.needs))) {
        return { type: 'move', dx: Math.sign(gate.x - p.x), dy: Math.sign(gate.y - p.y) };
      }
    }
    const moves = safeMoves(state);
    if (moves.length) return { type: 'move', dx: moves[state.turn % moves.length].dx, dy: moves[state.turn % moves.length].dy };
    return { type: 'wait' };
  }
  if (step.region !== p.region) {
    // Step onto the gate that leads there.
    const gate = region.gates.find((g) => g.to === step.region);
    if (gate) {
      if (chebyshev(gate.x, gate.y, p.x, p.y) <= 1) return { type: 'move', dx: Math.sign(gate.x - p.x), dy: Math.sign(gate.y - p.y) };
      const gateStep = pathStep(state, { region: p.region, x: gate.x === 0 ? 1 : gate.x === REGION_W - 1 ? REGION_W - 2 : gate.x, y: gate.y === 0 ? 1 : gate.y === REGION_H - 1 ? REGION_H - 2 : gate.y });
      if (gateStep && gateStep.region === p.region) return { type: 'move', dx: Math.sign(gateStep.x - p.x), dy: Math.sign(gateStep.y - p.y) };
      return { type: 'wait' };
    }
    return { type: 'wait' };
  }
  return { type: 'move', dx: Math.sign(step.x - p.x), dy: Math.sign(step.y - p.y) };
}
