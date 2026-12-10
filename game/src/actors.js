// actors.js — beast thinking for YOKE. Every beast telegraphs its next
// move (its intent) before the player acts, so an ordinary encounter is a
// readable choice: step off the strike tile, flank the facing, brace, douse
// the lamp, drop the pack. This file computes intents and moves beasts;
// rules.js resolves the damage those intents threaten.

import { BEASTS, TILES, REGION_W, REGION_H } from './data.js';
import { tileAt } from './worldgen.js';
import { hasGear, noiseLevel } from './state.js';

export const DIRS8 = [
  [1, 0], [-1, 0], [0, 1], [0, -1],
  [1, 1], [1, -1], [-1, 1], [-1, -1],
];

export function chebyshev(x0, y0, x1, y1) {
  return Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
}

/** Can a beast of `kind` stand on this tile? Snakes own water; wraiths phase. */
export function beastPassable(state, region, kind, x, y) {
  const ch = tileAt(region, x, y);
  const def = BEASTS[kind];
  if (def?.phases) return ch !== ' ';
  if (kind === 'snake') return ch === '~';
  if (ch === '~') return region.ford.has(`${x},${y}`) && !state.riverRisen;
  return TILES[ch]?.pass === true && !TILES[ch]?.gate;
}

/** Can the player stand on this tile (before gate-gear checks)? */
export function playerPassable(state, region, x, y) {
  const ch = tileAt(region, x, y);
  if (ch === '~') {
    if (region.ford.has(`${x},${y}`)) return !state.riverRisen || hasGear(state, 'waders');
    return hasGear(state, 'waders');
  }
  return TILES[ch]?.pass === true;
}

/** Bresenham line of sight between two tiles of one region. */
export function lineOfSight(region, x0, y0, x1, y1) {
  let x = x0;
  let y = y0;
  const dx = Math.abs(x1 - x0);
  const dy = Math.abs(y1 - y0);
  const sx = x0 < x1 ? 1 : -1;
  const sy = y0 < y1 ? 1 : -1;
  let err = dx - dy;
  for (let guard = 0; guard < 200; guard++) {
    if (x === x1 && y === y1) return true;
    if (!(x === x0 && y === y0) && TILES[tileAt(region, x, y)]?.sight) return false;
    const e2 = 2 * err;
    if (e2 > -dy) { err -= dy; x += sx; }
    if (e2 < dx) { err += dx; y += sy; }
  }
  return true;
}

/** BFS path (list of [x,y] steps) for a beast toward a target tile. */
export function bfsPath(state, region, kind, sx, sy, tx, ty, maxSteps = 14) {
  if (sx === tx && sy === ty) return [];
  const prev = new Map([[`${sx},${sy}`, null]]);
  const queue = [[sx, sy]];
  while (queue.length) {
    const [x, y] = queue.shift();
    if (x === tx && y === ty) break;
    for (const [dx, dy] of DIRS8) {
      const nx = x + dx;
      const ny = y + dy;
      const k = `${nx},${ny}`;
      if (prev.has(k)) continue;
      const isTarget = nx === tx && ny === ty;
      if (!isTarget && !beastPassable(state, region, kind, nx, ny)) continue;
      if (isTarget && kind !== 'snake' && tileAt(region, nx, ny) === '~' && !region.ford.has(k)) continue;
      prev.set(k, [x, y]);
      queue.push([nx, ny]);
    }
  }
  if (!prev.has(`${tx},${ty}`)) return null;
  const path = [];
  let cur = [tx, ty];
  while (cur && !(cur[0] === sx && cur[1] === sy)) {
    path.unshift(cur);
    cur = prev.get(`${cur[0]},${cur[1]}`);
  }
  return path.slice(0, maxSteps);
}

/** Effective aggro radius of a beast against the current player stance. */
export function aggroRadius(state, beast) {
  const def = BEASTS[beast.kind];
  const p = state.player;
  if (beast.kind === 'moth') return p.lampOn ? 8 : 1;
  let radius = def.aggro;
  if (p.packState === 'on') radius += noiseLevel(state);
  else radius = Math.min(radius, 2); // light and quiet: the pass loses you
  if (state.carryingQuest && (beast.kind === 'hound' || beast.kind === 'wraith')) radius += 2;
  if (state.returnPhase) radius += 1;
  return radius;
}

/** What a beast is hunting this turn: player, bait, bell, pack, or nothing. */
function beastTarget(state, beast) {
  const p = state.player;
  const region = state.world.regions[beast.region];
  if (beast.kind === 'wraith' && state.carryingQuest && p.packState !== 'on' && p.packDropped) {
    return { type: 'pack', x: p.packDropped.x, y: p.packDropped.y };
  }
  if (state.bell && state.bell.region === beast.region && chebyshev(beast.x, beast.y, state.bell.x, state.bell.y) <= 7) {
    return { type: 'bell', x: state.bell.x, y: state.bell.y };
  }
  if (state.bait && state.bait.region === beast.region && chebyshev(beast.x, beast.y, state.bait.x, state.bait.y) <= 6) {
    return { type: 'bait', x: state.bait.x, y: state.bait.y };
  }
  const dist = chebyshev(beast.x, beast.y, p.x, p.y);
  const radius = aggroRadius(state, beast);
  if (dist > radius) return null;
  const scent = (beast.kind === 'hound' || beast.kind === 'wraith') && dist <= 3;
  if (!scent && !lineOfSight(region, beast.x, beast.y, p.x, p.y)) return null;
  return { type: 'player', x: p.x, y: p.y };
}

/** Compute every beast's telegraphed intent for the coming enemy phase. */
export function computeIntents(state) {
  const p = state.player;
  const region = state.world.regions[p.region];
  for (const beast of state.beasts) {
    if (!beast.alive || beast.region !== p.region) continue;
    const def = BEASTS[beast.kind];
    if (beast.slipped) {
      beast.intent = { type: 'wait', note: 'slipped on scree' };
      beast.slipped = false;
      continue;
    }
    // The quest beast flees once wounded past fleeing.
    if (beast.kind === 'beast' && beast.hp !== null && beast.hp <= Math.ceil(def.hp * 0.25)) {
      const den = region.den || { x: beast.x, y: beast.y };
      const away = bfsPath(state, region, beast.kind, beast.x, beast.y, den.x, den.y, 2);
      beast.intent = { type: 'flee', path: away || [], note: 'wounded — fleeing its den' };
      continue;
    }
    const target = beastTarget(state, beast);
    if (!target) {
      beast.intent = { type: 'wander', path: wanderStep(state, region, beast), note: beast.kind === 'moth' && !p.lampOn ? 'lost the light' : 'unaware' };
      continue;
    }
    if (target.type === 'player' && chebyshev(beast.x, beast.y, p.x, p.y) <= 1) {
      beast.facing = { dx: Math.sign(p.x - beast.x), dy: Math.sign(p.y - beast.y) };
      if (beast.kind === 'brute' && !beast.woundUp) {
        beast.woundUp = true;
        beast.intent = { type: 'windup', tx: p.x, ty: p.y, note: 'winds up a heavy blow' };
      } else {
        beast.woundUp = false;
        beast.intent = { type: 'strike', tx: p.x, ty: p.y, note: `strikes ${def.dmg[0]}-${def.dmg[1]}` };
      }
      continue;
    }
    beast.woundUp = false;
    const path = bfsPath(state, region, beast.kind, beast.x, beast.y, target.x, target.y);
    if (!path || !path.length) {
      beast.intent = { type: 'wait', note: 'blocked' };
      continue;
    }
    // Salt keeps a wraith three tiles off the carrier.
    if (beast.kind === 'wraith' && target.type === 'player' && hasGear(state, 'salt')) {
      const trimmed = path.filter(([x, y]) => chebyshev(x, y, p.x, p.y) >= 3);
      beast.intent = trimmed.length
        ? { type: 'chase', path: trimmed.slice(0, def.speed), note: 'hunts the carrier' }
        : { type: 'wait', note: 'kept off by salt' };
      continue;
    }
    const steps = target.type === 'player' ? path.slice(0, -0 || undefined) : path;
    beast.intent = {
      type: 'chase',
      path: (target.type === 'player' ? path.slice(0, Math.max(0, path.length - 1)) : path).slice(0, def.speed),
      note: target.type === 'player' ? 'closing in' : `drawn to the ${target.type}`,
    };
    if (!beast.intent.path.length) beast.intent = { type: 'wait', note: 'waiting' };
    void steps;
  }
}

function wanderStep(state, region, beast) {
  const options = DIRS8.filter(([dx, dy]) => beastPassable(state, region, beast.kind, beast.x + dx, beast.y + dy));
  if (!options.length) return [];
  const [dx, dy] = options[(state.turn + beast.id) % options.length];
  return [[beast.x + dx, beast.y + dy]];
}

/** Tile occupied by a living beast (optionally ignoring one beast). */
export function beastAt(state, regionId, x, y, ignoreId = null) {
  return state.beasts.find((b) => b.alive && b.region === regionId && b.x === x && b.y === y && b.id !== ignoreId) || null;
}

/**
 * Move beasts along their intents. Returns strike events for rules.js to
 * resolve: [{beast, tx, ty}]. Windups become next turn's strikes via
 * computeIntents; a strike lands only if the player still stands on tx,ty.
 */
export function executeIntents(state, rng) {
  const strikes = [];
  const p = state.player;
  const region = state.world.regions[p.region];
  for (const beast of state.beasts) {
    if (!beast.alive || beast.region !== p.region) continue;
    const intent = beast.intent;
    if (intent.type === 'strike') {
      strikes.push({ beast, tx: intent.tx, ty: intent.ty });
      continue;
    }
    if (!intent.path) continue;
    for (const [nx, ny] of intent.path) {
      if (nx === p.x && ny === p.y) break;
      if (beastAt(state, p.region, nx, ny, beast.id)) break;
      if (!beastPassable(state, region, beast.kind, nx, ny)) break;
      beast.facing = { dx: Math.sign(nx - beast.x), dy: Math.sign(ny - beast.y) };
      beast.x = nx;
      beast.y = ny;
      // Ice carries beasts too.
      if (tileAt(region, nx, ny) === '=') {
        let [sx, sy] = [nx, ny];
        for (let i = 0; i < 12; i++) {
          const tx2 = sx + beast.facing.dx;
          const ty2 = sy + beast.facing.dy;
          if (tileAt(region, tx2, ty2) !== '=' || beastAt(state, p.region, tx2, ty2, beast.id) || (tx2 === p.x && ty2 === p.y)) break;
          sx = tx2;
          sy = ty2;
        }
        beast.x = sx;
        beast.y = sy;
      }
      if (tileAt(region, beast.x, beast.y) === ':' && rng.chance(0.25)) {
        beast.slipped = true;
        break;
      }
    }
  }
  return strikes;
}
