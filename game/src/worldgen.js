// worldgen.js — builds one seeded Veyra Pass: nine connected regions with
// themed tiles, gear-gated gates, a solvable gear chain, one quest and the
// true clue that describes it. Pure logic, no DOM: node can build worlds too.

import { makeRng } from './rng.js';
import { REGIONS, GATES, GEAR, QUESTS, CLUE_WARNINGS, BEAST_NAMES, REGION_W, REGION_H } from './data.js';

const W = REGION_W;
const H = REGION_H;

/** Region-graph neighbours of region id (gate list order). */
export function regionNeighbours(id) {
  const out = [];
  for (const g of GATES) {
    if (g.a === id) out.push({ to: g.b, gate: g });
    if (g.b === id) out.push({ to: g.a, gate: g });
  }
  return out;
}

/** Shortest region path from `from` to `to` (ids, inclusive), or null. */
export function regionPath(from, to, blockedGates = new Set()) {
  const key = (a, b) => `${Math.min(a, b)}-${Math.max(a, b)}`;
  const prev = new Map([[from, null]]);
  const queue = [from];
  while (queue.length) {
    const cur = queue.shift();
    if (cur === to) break;
    for (const { to: nxt, gate } of regionNeighbours(cur)) {
      if (blockedGates.has(key(gate.a, gate.b))) continue;
      if (!prev.has(nxt)) {
        prev.set(nxt, cur);
        queue.push(nxt);
      }
    }
  }
  if (!prev.has(to)) return null;
  const path = [];
  let cur = to;
  while (cur !== null && cur !== undefined) {
    path.unshift(cur);
    cur = prev.get(cur);
  }
  return path;
}

/** The gate record joining regions a and b. */
export function gateBetween(a, b) {
  return GATES.find((g) => (g.a === a && g.b === b) || (g.a === b && g.b === a));
}

function blankRegion(rng, def) {
  const tiles = [];
  for (let y = 0; y < H; y++) {
    const row = [];
    for (let x = 0; x < W; x++) {
      row.push(x === 0 || y === 0 || x === W - 1 || y === H - 1 ? '#' : '.');
    }
    tiles.push(row);
  }
  return {
    id: def.id,
    name: def.name,
    blurb: def.blurb,
    theme: def.theme,
    dark: def.theme === 'cave',
    tiles,
    gates: [], // {x, y, to, needs, label, side}
    items: [], // {gear, x, y}
    spawns: [], // {kind, x, y}
    altar: null,
    cairn: null,
    stash: null,
    den: null,
    ford: new Set(), // "x,y" shallow river tiles (region 3)
    deep: new Set(), // "x,y" deep river tiles after the return rise
  };
}

function setTile(r, x, y, ch) {
  if (x > 0 && y > 0 && x < W - 1 && y < H - 1) r.tiles[y][x] = ch;
}

function scatter(rng, r, ch, count, avoid) {
  for (let i = 0; i < count; i++) {
    const x = rng.int(1, W - 2);
    const y = rng.int(1, H - 2);
    if (avoid.has(`${x},${y}`)) continue;
    if (r.tiles[y][x] === '.') r.tiles[y][x] = ch;
  }
}

/** Carve an L-shaped path of '.' between two points (connectivity glue). */
function carve(r, x0, y0, x1, y1) {
  let x = x0;
  let y = y0;
  const step = (v, t) => (v < t ? 1 : v > t ? -1 : 0);
  while (x !== x1) {
    if (r.tiles[y][x] === '#') r.tiles[y][x] = '.';
    x += step(x, x1);
  }
  while (y !== y1) {
    if (r.tiles[y][x] === '#') r.tiles[y][x] = '.';
    y += step(y, y1);
  }
  if (r.tiles[y][x] === '#') r.tiles[y][x] = '.';
}

function wallClusters(rng, r, count, avoid) {
  for (let i = 0; i < count; i++) {
    const w = rng.int(2, 5);
    const h = rng.int(1, 3);
    const x0 = rng.int(2, W - 3 - w);
    const y0 = rng.int(2, H - 3 - h);
    let ok = true;
    for (let y = y0; y < y0 + h && ok; y++) {
      for (let x = x0; x < x0 + w; x++) {
        if (avoid.has(`${x},${y}`) || r.tiles[y][x] !== '.') ok = false;
      }
    }
    if (!ok) continue;
    for (let y = y0; y < y0 + h; y++) for (let x = x0; x < x0 + w; x++) r.tiles[y][x] = '#';
  }
}

/** BFS over passable tiles; returns the set of reachable "x,y" keys. */
export function reachableTiles(r, passable) {
  const seen = new Set();
  const queue = [];
  for (let y = 1; y < H - 1; y++) {
    for (let x = 1; x < W - 1; x++) {
      if (passable(r.tiles[y][x])) {
        queue.push([x, y]);
        break;
      }
    }
    if (queue.length) break;
  }
  while (queue.length) {
    const [x, y] = queue.shift();
    const k = `${x},${y}`;
    if (seen.has(k)) continue;
    seen.add(k);
    for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
      const nx = x + dx;
      const ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      if (!seen.has(`${nx},${ny}`) && passable(r.tiles[ny][nx])) queue.push([nx, ny]);
    }
  }
  return seen;
}

const layoutPassable = (ch) => ch !== '#' && ch !== 'R' && ch !== ' ';

/** Theme dressing + key points for one region. Returns key points to connect. */
function dressRegion(rng, r, questType) {
  const avoid = new Set();
  const keys = [];
  const mark = (x, y, ch) => {
    setTile(r, x, y, ch);
    avoid.add(`${x},${y}`);
    keys.push([x, y]);
  };

  if (r.theme === 'cairn') {
    scatter(rng, r, ',', 90, avoid);
    r.cairn = { x: 8, y: 9 };
    mark(8, 9, '&');
    r.sella = { x: 9, y: 9 };
    avoid.add('9,9');
    keys.push([9, 9]);
  } else if (r.theme === 'scree') {
    for (let i = 0; i < 5; i++) {
      const y = rng.int(3, H - 4);
      for (let x = rng.int(4, 12); x < W - rng.int(4, 12); x++) setTile(r, x, y, ':');
    }
    scatter(rng, r, '^', 10, avoid);
    scatter(rng, r, ',', 30, avoid);
  } else if (r.theme === 'cave') {
    wallClusters(rng, r, 14, avoid);
    scatter(rng, r, ':', 24, avoid);
  } else if (r.theme === 'river') {
    // A vertical river with a shallow ford and a plank bridge up north.
    for (let y = 1; y < H - 1; y++) {
      for (const x of [22, 23, 24]) {
        r.tiles[y][x] = '~';
        avoid.add(`${x},${y}`);
      }
    }
    for (const y of [9, 10]) {
      for (const x of [22, 23, 24]) r.ford.add(`${x},${y}`);
    }
    for (const x of [22, 23, 24]) r.tiles[3][x] = '.';
    keys.push([21, 9], [25, 9], [21, 3], [25, 3]);
    scatter(rng, r, ',', 70, avoid);
    scatter(rng, r, '^', 6, avoid);
  } else if (r.theme === 'hollow') {
    scatter(rng, r, ',', 50, avoid);
    scatter(rng, r, '^', 8, avoid);
    r.stash = { x: 38, y: 4 };
    mark(38, 4, '&');
  } else if (r.theme === 'ice') {
    for (let i = 0; i < 6; i++) {
      const x0 = rng.int(6, W - 14);
      const y0 = rng.int(3, H - 6);
      for (let y = y0; y < y0 + rng.int(2, 3); y++) {
        for (let x = x0; x < x0 + rng.int(5, 9); x++) setTile(r, x, y, '=');
      }
    }
    scatter(rng, r, ':', 16, avoid);
  } else if (r.theme === 'shrine') {
    r.altar = { x: 23, y: 9 };
    mark(23, 9, '*');
    for (let y = 13; y < 16; y++) for (let x = 8; x < 13; x++) r.tiles[y][x] = '~';
    scatter(rng, r, ',', 40, avoid);
    scatter(rng, r, '^', 6, avoid);
    if (questType === 'beast') {
      r.den = { x: 36, y: 5 };
      keys.push([36, 5]);
    }
  } else if (r.theme === 'wind') {
    scatter(rng, r, '^', 26, avoid);
    scatter(rng, r, ':', 30, avoid);
    if (questType === 'beast') {
      r.den = { x: 10, y: 5 };
      keys.push([10, 5]);
    }
  } else if (r.theme === 'summit') {
    r.altar = { x: 23, y: 6 };
    mark(23, 6, '*');
    r.cairn = { x: 23, y: 13 };
    mark(23, 13, '&');
    scatter(rng, r, '=', 20, avoid);
    scatter(rng, r, '^', 10, avoid);
  }

  wallClusters(rng, r, r.theme === 'cave' ? 4 : 7, avoid);
  return { keys, avoid };
}

/** Place the gates of region r on its borders. */
function placeGates(rng, r, gateYs, gateXs) {
  for (const { to, gate } of regionNeighbours(r.id)) {
    const sameRow = Math.floor(r.id / 3) === Math.floor(to / 3);
    let x;
    let y;
    let side;
    if (sameRow) {
      const key = `${Math.min(r.id, to)}-${Math.max(r.id, to)}`;
      y = gateYs.get(key);
      side = to > r.id ? 'E' : 'W';
      x = side === 'E' ? W - 1 : 0;
    } else {
      const key = `${Math.min(r.id, to)}-${Math.max(r.id, to)}`;
      x = gateXs.get(key);
      side = to > r.id ? 'S' : 'N';
      y = side === 'S' ? H - 1 : 0;
    }
    r.tiles[y][x] = '+';
    r.gates.push({ x, y, to, needs: gate.needs, label: gate.label, side });
  }
}

function findFreeTile(rng, r, avoid, minGateDist = 4) {
  for (let tries = 0; tries < 300; tries++) {
    const x = rng.int(2, W - 3);
    const y = rng.int(2, H - 3);
    // No items or dens on ice: a slide never stops mid-patch, so gear there
    // could never be stood on and taken.
    if (!layoutPassable(r.tiles[y][x]) || r.tiles[y][x] === '~' || r.tiles[y][x] === '=') continue;
    if (avoid.has(`${x},${y}`)) continue;
    let ok = true;
    for (const g of r.gates) {
      if (Math.abs(g.x - x) + Math.abs(g.y - y) < minGateDist) ok = false;
    }
    if (ok) return { x, y };
  }
  return { x: 5, y: 5 };
}

/** Build the whole world for a seed. */
export function buildWorld(seedText) {
  const rng = makeRng(seedText);
  const questType = rng.pick(['relic', 'curse', 'beast']);
  const quest = { type: questType, ...QUESTS[questType] };
  const beastName = rng.pick(BEAST_NAMES);

  // Shared gate coordinates so both sides of a border agree.
  const gateYs = new Map();
  const gateXs = new Map();
  for (const g of GATES) {
    const key = `${g.a}-${g.b}`;
    if (Math.floor(g.a / 3) === Math.floor(g.b / 3)) gateYs.set(key, rng.int(4, H - 5));
    else gateXs.set(key, rng.int(6, W - 7));
  }

  const regions = REGIONS.map((def) => blankRegion(rng, def));
  for (const r of regions) {
    const { keys, avoid } = dressRegion(rng, r, questType);
    placeGates(rng, r, gateYs, gateXs);
    // Connect every gate and key point so the region always plays through.
    const points = [...r.gates.map((g) => [g.x === 0 ? 1 : g.x === W - 1 ? W - 2 : g.x, g.y === 0 ? 1 : g.y === H - 1 ? H - 2 : g.y]), ...keys];
    for (let i = 1; i < points.length; i++) {
      carve(r, points[i - 1][0], points[i - 1][1], points[i][0], points[i][1]);
    }
    if (points.length) carve(r, points[0][0], points[0][1], 23, 9);
    // Final guarantee: anything still walled off gets a carved line.
    const seen = reachableTiles(r, layoutPassable);
    for (const [x, y] of points) {
      if (!seen.has(`${x},${y}`)) carve(r, 23, 9, x, y);
    }
    r.avoid = avoid;
  }

  // ---------------------------------------------------------- gear chain
  // Every gate's gear sits in a region reachable before that gate, so every
  // seed is solvable. Pools are shuffled per seed; placement is recorded so
  // the autopilot (and the clue) can point at real gear.
  const placement = {};
  const placeGear = (gearId, regionIds) => {
    const rid = rng.pick(regionIds);
    const r = regions[rid];
    const spot = findFreeTile(rng, r, r.avoid);
    r.items.push({ gear: gearId, x: spot.x, y: spot.y });
    r.avoid.add(`${spot.x},${spot.y}`);
    placement[gearId] = { region: rid, x: spot.x, y: spot.y };
  };
  placeGear('lamp', [0, 1]);
  placeGear('pitons', [2, 4]);
  placeGear('waders', [3, 0]);
  placeGear('rope', [3, 4]);
  placeGear('cloak', [5, 7]);
  placeGear('salt', [3, 6]);
  placeGear('bait', [1, 4]);
  placeGear('spear', [4]);
  placeGear('sling', [1]);
  placeGear('helm', [5]);
  placeGear('mail', [7]);
  placeGear('bell', [4]);
  placeGear('potion', [1, 3]);
  placeGear('potion', [5, 7]);
  placeGear('bread', [0, 2]);
  placeGear('bread', [4, 6]);
  for (let i = 0; i < 6; i++) placeGear('stone', [0, 1, 3, 4, 6, 7]);

  // ------------------------------------------------------------- quest
  const targetRegion = questType === 'beast' ? rng.pick([6, 7]) : quest.targetRegion;
  quest.targetRegion = targetRegion;
  if (questType === 'relic') {
    const r = regions[8];
    r.items.push({ gear: 'relic', x: r.altar.x, y: r.altar.y, questItem: true });
  } else if (questType === 'curse') {
    const r = regions[6];
    r.items.push({ gear: 'curse-stone', x: r.altar.x, y: r.altar.y, questItem: true });
  } else {
    const r = regions[targetRegion];
    if (!r.den) r.den = { x: 36, y: 5 };
    r.spawns.push({ kind: 'beast', x: r.den.x, y: r.den.y, name: beastName });
  }

  // ------------------------------------------------------------- beasts
  const spawnPlan = {
    1: ['hound', 'hound'],
    2: ['moth', 'moth', 'moth'],
    3: ['snake', 'snake', 'hound'],
    4: ['brute', 'hound'],
    5: ['hound', 'moth'],
    6: ['hound'],
    7: ['hound', 'brute'],
    8: ['moth'],
  };
  for (const [ridText, kinds] of Object.entries(spawnPlan)) {
    const r = regions[Number(ridText)];
    for (const kind of kinds) {
      let spot;
      if (kind === 'snake') {
        const waters = [];
        for (let y = 1; y < H - 1; y++) for (let x = 1; x < W - 1; x++) if (r.tiles[y][x] === '~') waters.push({ x, y });
        spot = waters.length ? rng.pick(waters) : findFreeTile(rng, r, r.avoid);
      } else {
        spot = findFreeTile(rng, r, r.avoid, 6);
      }
      r.spawns.push({ kind, x: spot.x, y: spot.y });
    }
  }

  // ---------------------------------------------------------- true clue
  const path = regionPath(0, targetRegion) || [0, targetRegion];
  const gateGear = [];
  for (let i = 1; i < path.length; i++) {
    const g = gateBetween(path[i - 1], path[i]);
    if (g && g.needs) gateGear.push(`${GEAR[g.needs].name} for ${g.label.split(' (')[0]}`);
  }
  let warning;
  if (path.includes(2)) warning = CLUE_WARNINGS[0];
  else if (path.includes(4)) warning = CLUE_WARNINGS[1];
  else if (path.includes(3)) warning = CLUE_WARNINGS[3];
  else warning = rng.pick(CLUE_WARNINGS);
  const targetName = `${targetRegion + 1} ${REGIONS[targetRegion].name}`;
  const questLine =
    questType === 'relic'
      ? `Recover the Sun Relic from ${targetName}.`
      : questType === 'curse'
        ? `Take the curse-stone from ${targetName} to the summit shrine.`
        : `Drive ${beastName} out of ${targetName}.`;
  const clue = {
    questLine,
    gateLine: gateGear.length ? `The way wants: ${gateGear.join('; ')}.` : 'The way is open — no gate gear needed.',
    warning,
    pathText: path.map((id) => `${id + 1} ${REGIONS[id].name}`).join(' → '),
  };

  // ------------------------------------------------------ return plan
  // The avalanche blocks one gate on a return route whose loss still leaves
  // a way home — the pass changes, it never soft-locks.
  const homePath = regionPath(8, 0) || [];
  const avalancheCandidates = [];
  for (let i = 1; i < homePath.length; i++) {
    const g = gateBetween(homePath[i - 1], homePath[i]);
    if (!g) continue;
    const blocked = new Set([`${g.a}-${g.b}`]);
    if (regionPath(8, 0, blocked)) avalancheCandidates.push(g);
  }
  const avalancheGate = avalancheCandidates.length ? rng.pick(avalancheCandidates) : null;

  const startRegion = regions[0];
  return {
    seed: String(seedText),
    quest,
    beastName,
    clue,
    regions,
    placement,
    avalancheGate,
    start: { region: 0, x: startRegion.cairn.x + 2, y: startRegion.cairn.y },
  };
}

/** Tile char at a region position ('#' outside). */
export function tileAt(region, x, y) {
  if (x < 0 || y < 0 || x >= W || y >= H) return '#';
  return region.tiles[y][x];
}
