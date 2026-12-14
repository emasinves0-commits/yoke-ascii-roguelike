// rules.js — YOKE's turn engine: movement, the tactical verbs (strike,
// flank, brace, throw, drop the pack, douse the lamp), the quest, the
// changed pass on the way back, and how a run ends. The pack is the heart:
// gear gates danger, and its weight wakes the pass.

import { BEASTS, GEAR, TILES, REGION_W, REGION_H } from './data.js';
import { tileAt, gateBetween } from './worldgen.js';
import {
  chebyshev, beastPassable, playerPassable, bfsPath,
  computeIntents, executeIntents, beastAt, lineOfSight,
} from './actors.js';
import {
  pushLog, pushLedger, hasGear, usableGear, countGear, armorOf, packWeight,
} from './state.js';

const DIRS8 = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Fill beast HP and telegraph the first intents. Call once per run. */
export function initRun(state) {
  for (const b of state.beasts) b.hp = BEASTS[b.kind].hp;
  updateVisible(state);
  computeIntents(state);
}

/** Sight radius: daylight 7; the cave wants a lamp (6 lit, 2 unlit). */
export function sightRadius(state) {
  const region = state.world.regions[state.player.region];
  if (!region.dark) return 7;
  return state.player.lampOn ? 6 : 2;
}

export function updateVisible(state) {
  const p = state.player;
  const region = state.world.regions[p.region];
  const radius = sightRadius(state);
  const visible = new Set();
  for (let y = Math.max(0, p.y - radius); y <= Math.min(REGION_H - 1, p.y + radius); y++) {
    for (let x = Math.max(0, p.x - radius); x <= Math.min(REGION_W - 1, p.x + radius); x++) {
      if (chebyshev(x, y, p.x, p.y) <= radius && lineOfSight(region, p.x, p.y, x, y)) {
        visible.add(`${x},${y}`);
        state.explored[p.region].add(`${x},${y}`);
      }
    }
  }
  state.visible = visible;
}

function regionOf(state) {
  return state.world.regions[state.player.region];
}

function beastName(beast) {
  return beast.name || BEASTS[beast.kind].name;
}

function removeOne(state, gearId) {
  const i = state.player.carried.indexOf(gearId);
  if (i >= 0) state.player.carried.splice(i, 1);
}

/** Is the player striking from the beast's front (its facing + diagonals)? */
export function isFlank(state, beast) {
  const p = state.player;
  const vx = Math.sign(p.x - beast.x);
  const vy = Math.sign(p.y - beast.y);
  const f = beast.facing;
  const front = (vx === f.dx && vy === f.dy) ||
    (f.dx !== 0 && f.dy === 0 && vx === f.dx) ||
    (f.dy !== 0 && f.dx === 0 && vy === f.dy);
  return !front;
}

function damageBeast(state, beast, amount, rng, cause) {
  beast.hp -= amount;
  if (beast.hp > 0) return false;
  beast.alive = false;
  state.kills++;
  pushLog(state, `The ${beastName(beast)} falls. (${cause})`);
  if (beast.kind === 'beast') {
    state.beastDriven = true;
    pushLog(state, 'The den is empty. Report at the foot cairn.');
    if (state.questState === 'seek') {
      state.questState = 'return';
      triggerReturnPhase(state);
    }
  } else if (rng.chance(0.4)) {
    regionOf(state).items.push({ gear: 'stone', x: beast.x, y: beast.y });
  }
  return true;
}

function strikeBeast(state, beast, rng) {
  const p = state.player;
  const weapon = GEAR[p.weapon] || GEAR.sword;
  let dmg = rng.roll(weapon.dmg[0], weapon.dmg[1]);
  const flank = isFlank(state, beast);
  const notes = [];
  if (flank) { dmg += 2; notes.push('FLANK +2'); }
  if (p.braceCharge) { dmg += 2; notes.push('braced blow +2'); }
  if (tileAt(regionOf(state), p.x, p.y) === '^') { dmg += 1; notes.push('high ground +1'); }
  if (beast.kind === 'brute' && !flank) {
    dmg = Math.max(1, Math.floor(dmg / 2));
    notes.push('front armor halves it');
  }
  pushLog(state, `You strike the ${beastName(beast)} for ${dmg}${notes.length ? ` (${notes.join(', ')})` : ''}.`);
  const charged = p.braceCharge;
  p.braceCharge = false;
  const died = damageBeast(state, beast, dmg, rng, 'your blow');
  if (!died && charged) {
    // Knockback: one tile away; walls and water punish the landing.
    const region = regionOf(state);
    const kx = beast.x + Math.sign(beast.x - p.x);
    const ky = beast.y + Math.sign(beast.y - p.y);
    if (beastPassable(state, region, beast.kind, kx, ky) && !beastAt(state, p.region, kx, ky, beast.id) && !(kx === p.x && ky === p.y)) {
      beast.x = kx;
      beast.y = ky;
      pushLog(state, `Knocked back — the ${beastName(beast)} staggers.`);
      if (tileAt(region, kx, ky) === '~' && beast.kind !== 'snake') damageBeast(state, beast, 2, rng, 'the cold water');
    } else if (tileAt(region, kx, ky) === '#') {
      damageBeast(state, beast, 1, rng, 'the rock');
      pushLog(state, 'It slams into the rock (+1).');
    }
  }
}

function damagePlayer(state, raw, source) {
  const p = state.player;
  let dmg = Math.max(1, raw - armorOf(state));
  if (tileAt(regionOf(state), p.x, p.y) === '^') dmg = Math.max(1, dmg - 1);
  if (p.braced) dmg = Math.max(1, Math.ceil(dmg / 2));
  p.hp -= dmg;
  state.lastDamageFrom = source;
  pushLog(state, `${source} hits you for ${dmg}. HP ${Math.max(0, p.hp)}/${p.maxHp}.`);
  if (p.hp <= 0 && !state.outcome) {
    state.outcome = { win: false, cause: `slain by ${source} in ${regionOf(state).name}` };
    pushLog(state, 'Death ends the run. The pass keeps you.');
  }
}

function gateAt(region, x, y) {
  return region.gates.find((g) => g.x === x && g.y === y) || null;
}

function enterRegion(state, gate) {
  const p = state.player;
  const from = p.region;
  const target = state.world.regions[gate.to];
  const back = target.gates.find((g) => g.to === from);
  p.region = gate.to;
  const inward = { E: [-1, 0], W: [1, 0], S: [0, -1], N: [0, 1] }[back.side];
  p.x = back.x + inward[0];
  p.y = back.y + inward[1];
  if (tileAt(target, p.x, p.y) === '#') { p.x = back.x; p.y = back.y; }
  p.facing = { dx: inward[0], dy: inward[1] };
  state.visitedRegions.add(gate.to);
  pushLog(state, `— ${gate.to + 1} ${target.name} — ${target.blurb || ''}`);
  // The changed pass hunts the relic carrier home.
  if (state.returnPhase && state.carryingQuest && state.world.quest.type === 'relic' && !state.wraithSpawnedFor.has(gate.to)) {
    state.wraithSpawnedFor.add(gate.to);
    const far = target.gates[0];
    const spot = far ? { x: far.x + (far.side === 'E' ? -2 : far.side === 'W' ? 2 : 0), y: far.y + (far.side === 'S' ? -2 : far.side === 'N' ? 2 : 0) } : { x: 5, y: 5 };
    state.beasts.push({
      id: 9000 + gate.to, kind: 'wraith', name: null, region: gate.to,
      x: Math.max(1, Math.min(REGION_W - 2, spot.x)), y: Math.max(1, Math.min(REGION_H - 2, spot.y)),
      hp: BEASTS.wraith.hp, facing: { dx: -1, dy: 0 }, intent: { type: 'wait' },
      alive: true, actClock: 0, slipped: false, luredTurns: 0, lureTarget: null,
    });
    pushLog(state, 'A cairn-wraith rises — it smells the relic.');
  }
  if (state.returnPhase && [1, 4, 7].includes(gate.to) && !state.wraithSpawnedFor.has(100 + gate.to)) {
    state.wraithSpawnedFor.add(100 + gate.to);
    const far = target.gates[target.gates.length - 1];
    if (far) {
      state.beasts.push({
        id: 9100 + gate.to, kind: 'hound', name: null, region: gate.to,
        x: Math.max(1, Math.min(REGION_W - 2, far.x + (far.side === 'E' ? -2 : far.side === 'W' ? 2 : 0))),
        y: Math.max(1, Math.min(REGION_H - 2, far.y + (far.side === 'S' ? -2 : far.side === 'N' ? 2 : 0))),
        hp: BEASTS.hound.hp, facing: { dx: -1, dy: 0 }, intent: { type: 'wait' },
        alive: true, actClock: 0, slipped: false, luredTurns: 0, lureTarget: null,
      });
      pushLog(state, 'The pass remembers: a fresh hound picks up your scent.');
    }
  }
  updateVisible(state);
  computeIntents(state);
}

function triggerReturnPhase(state) {
  if (state.returnPhase) return;
  state.returnPhase = true;
  state.dmgBonus = 1;
  state.riverRisen = true;
  const lines = [];
  const gate = state.world.avalancheGate;
  if (gate) {
    for (const rid of [gate.a, gate.b]) {
      for (const g of state.world.regions[rid].gates) {
        if (gateBetween(gate.a, gate.b) && ((rid === gate.a && g.to === gate.b) || (rid === gate.b && g.to === gate.a))) g.blocked = true;
      }
    }
    state.avalancheDone = true;
    lines.push(`Avalanche: ${gate.label.split(' (')[0]} is buried in rubble. Reroute.`);
    pushLedger(state, `Avalanche buried ${gate.label.split(' (')[0]} (${gate.a + 1}↔${gate.b + 1}).`);
  }
  lines.push('The river has risen: the ford is deep water now. Waders or the north bridge.');
  pushLedger(state, 'River risen: ford deep; bridge or waders.');
  const scree = state.world.regions[1];
  let slid = 0;
  for (let y = 2; y < REGION_H - 2 && slid < 8; y++) {
    for (let x = 2; x < REGION_W - 2 && slid < 8; x++) {
      if (scree.tiles[y][x] === '.' && (x + y) % 5 === 0) { scree.tiles[y][x] = ':'; slid++; }
    }
  }
  lines.push('Scree slid across 2 Scree Steps. Beasts hit harder (+1) — the pass remembers.');
  pushLedger(state, 'Scree slide in region 2; beasts +1 damage.');
  // v3: 12 turns, not 6 — the changed pass is a headline measure and the
  // player needs time to read the reroute while beasts close in.
  state.banner = { title: 'THE PASS HAS CHANGED', lines, untilTurn: state.turn + 12 };
  pushLog(state, 'THE PASS HAS CHANGED. ' + lines.join(' '));
}

function checkWin(state) {
  const p = state.player;
  if (state.outcome || state.questState !== 'return') return;
  const region = regionOf(state);
  if (p.region === 0 && region.cairn && p.x === region.cairn.x && p.y === region.cairn.y) {
    if (state.world.quest.type === 'relic' && !state.carryingQuest) return;
    state.questState = 'done';
    state.outcome = { win: true, cause: 'quest complete' };
    pushLog(state, 'Warden Sella nods. "The pass lets you go." Quest complete.');
  }
}

function tryMove(state, dx, dy, rng) {
  const p = state.player;
  const region = regionOf(state);
  p.facing = { dx, dy };
  const nx = p.x + dx;
  const ny = p.y + dy;
  // Bump Corv.
  const corv = state.corv;
  if (corv.active && corv.region === p.region && corv.x === nx && corv.y === ny) {
    const weapon = GEAR[p.weapon] || GEAR.sword;
    const dmg = rng.roll(weapon.dmg[0], weapon.dmg[1]);
    corv.hp -= dmg;
    pushLog(state, `You strike Corv the Toll-Thief for ${dmg}.`);
    if (p.packState === 'carried-by-corv') {
      p.packState = 'dropped';
      p.packDropped = { region: p.region, x: corv.x, y: corv.y, turns: 0 };
      pushLog(state, 'Corv drops your pack and staggers.');
    }
    if (corv.hp <= 0) {
      corv.active = false;
      corv.mode = 'gone';
      pushLog(state, 'Corv limps off for good. Your pack is safe from him now.');
    } else {
      corv.mode = 'stunned';
      corv.stunTurns = 3;
    }
    return 'turn';
  }
  // Bump a beast: strike it.
  const beast = beastAt(state, p.region, nx, ny);
  if (beast) {
    strikeBeast(state, beast, rng);
    return 'turn';
  }
  const gate = gateAt(region, nx, ny);
  if (gate) {
    if (gate.blocked) {
      pushLog(state, 'Rubble. The avalanche buried this gate — reroute.');
      return 'free';
    }
    if (gate.needs && !hasGear(state, gate.needs)) {
      pushLog(state, `${gate.label}: you need the ${GEAR[gate.needs].name} in your pack.`);
      return 'free';
    }
    p.x = nx;
    p.y = ny;
    enterRegion(state, gate);
    checkWin(state);
    return 'region';
  }
  if (!playerPassable(state, region, nx, ny)) {
    const ch = tileAt(region, nx, ny);
    if (ch === '~') pushLog(state, state.riverRisen ? 'Deep water. Waders, or the north bridge.' : 'Open water. Waders would carry you; the ford is shallow.');
    return 'free';
  }
  p.x = nx;
  p.y = ny;
  // Ice carries you.
  if (tileAt(region, p.x, p.y) === '=') {
    let slid = 0;
    for (let i = 0; i < 14; i++) {
      const tx = p.x + dx;
      const ty = p.y + dy;
      if (tileAt(region, tx, ty) !== '=' || beastAt(state, p.region, tx, ty) || gateAt(region, tx, ty)) break;
      if (!playerPassable(state, region, tx, ty)) break;
      p.x = tx;
      p.y = ty;
      slid++;
    }
    if (slid) pushLog(state, 'The ice carries you.');
  }
  // Scree slips.
  if (tileAt(region, p.x, p.y) === ':' && rng.chance(0.25)) {
    pushLog(state, 'Scree slips underfoot — your turn ends.');
    p.speedLeft = 0;
    checkWin(state);
    return 'turn';
  }
  // Summit altar breaks the curse.
  if (state.world.quest.type === 'curse' && state.carryingQuest && p.region === 8 && region.altar && p.x === region.altar.x && p.y === region.altar.y) {
    state.carryingQuest = false;
    state.curseBroken = true;
    state.questState = 'return';
    pushLog(state, 'The curse-stone cracks on the summit shrine. The curse is broken.');
    pushLedger(state, 'Curse broken at the summit shrine.');
    triggerReturnPhase(state);
  }
  checkWin(state);
  return 'move';
}

function doPickup(state) {
  const p = state.player;
  const region = regionOf(state);
  // Pack first: it is the biggest thing on the tile.
  if ((p.packState === 'dropped' || p.packState === 'stashed') && p.packDropped && p.packDropped.region === p.region && p.packDropped.x === p.x && p.packDropped.y === p.y) {
    p.carried = [...p.carried, ...p.packContents];
    p.packContents = [];
    p.packState = 'on';
    p.packDropped = null;
    pushLog(state, `Pack on. ${packWeight(state)} kg — armor and answers, noise and scent.`);
    return 'turn';
  }
  const idx = region.items.findIndex((it) => it.x === p.x && it.y === p.y);
  if (idx < 0) {
    pushLog(state, 'Nothing to pick up here.');
    return 'free';
  }
  const item = region.items.splice(idx, 1)[0];
  if (item.questItem) {
    state.carryingQuest = true;
    if (item.gear === 'relic') {
      state.questState = 'return';
      pushLog(state, 'You lift the Sun Relic (6 kg). Wraiths will smell it. Carry it home.');
      pushLedger(state, 'Sun Relic taken from the summit altar.');
      triggerReturnPhase(state);
    } else {
      pushLog(state, 'You take the curse-stone (4 kg). It ticks against your ribs. Salt holds it at bay.');
      pushLedger(state, 'Curse-stone taken from the shrine.');
    }
    return 'turn';
  }
  if (item.gear === 'stone') {
    p.stones++;
    pushLog(state, `Stone taken. Stones: ${p.stones}.`);
    return 'turn';
  }
  if (item.gear === 'bell') state.bell = null;
  p.carried.push(item.gear);
  state.gearFound++;
  pushLog(state, `Taken: ${GEAR[item.gear].name} (${GEAR[item.gear].kg} kg) — ${GEAR[item.gear].note}.`);
  return 'turn';
}

function doDropPack(state) {
  const p = state.player;
  if (p.packState !== 'on') {
    pushLog(state, 'Your pack is already off.');
    return 'free';
  }
  p.packContents = p.carried.filter((g) => !GEAR[g]?.hand);
  p.carried = p.carried.filter((g) => GEAR[g]?.hand);
  p.packState = 'dropped';
  p.packDropped = { region: p.region, x: p.x, y: p.y, turns: 0 };
  pushLog(state, `Pack dropped (${p.packContents.length} pieces). LIGHT: sprint 2, stealth, no armor. Corv counts 5 turns.`);
  return 'turn';
}

function throwLine(state, dx, dy, range) {
  const p = state.player;
  const region = regionOf(state);
  let x = p.x;
  let y = p.y;
  for (let i = 0; i < range; i++) {
    x += dx;
    y += dy;
    if (TILES[tileAt(region, x, y)]?.sight) return { x: x - dx, y: y - dy, beast: null, blocked: true };
    const beast = beastAt(state, p.region, x, y);
    if (beast) return { x, y, beast, blocked: false };
    if (state.corv.active && state.corv.region === p.region && state.corv.x === x && state.corv.y === y) {
      return { x, y, beast: null, corv: true, blocked: false };
    }
  }
  return { x, y, beast: null, blocked: false };
}

function doThrowStone(state, dx, dy, rng) {
  const p = state.player;
  if (p.stones <= 0) {
    pushLog(state, 'No stones. Pick up throwing stones (*) or slay beasts for more.');
    return 'free';
  }
  p.facing = { dx, dy };
  p.stones--;
  const sling = p.weapon === 'sling';
  const hit = throwLine(state, dx, dy, 4);
  if (hit.beast) {
    const dmg = sling ? rng.roll(2, 4) : rng.roll(1, 3);
    pushLog(state, `Stone hits the ${beastName(hit.beast)} for ${dmg}.`);
    damageBeast(state, hit.beast, dmg, rng, 'a thrown stone');
  } else if (hit.corv) {
    state.corv.hp -= 2;
    pushLog(state, 'Stone clips Corv. He yelps.');
    if (state.corv.hp <= 0) { state.corv.active = false; state.corv.mode = 'gone'; }
  } else {
    regionOf(state).items.push({ gear: 'stone', x: hit.x, y: hit.y });
    pushLog(state, 'The stone clatters away.');
  }
  return 'turn';
}

function doThrowBell(state, dx, dy) {
  const p = state.player;
  if (!hasGear(state, 'bell')) {
    pushLog(state, 'No toll bell in your pack.');
    return 'free';
  }
  p.facing = { dx, dy };
  removeOne(state, 'bell');
  const hit = throwLine(state, dx, dy, 4);
  state.bell = { region: p.region, x: hit.x, y: hit.y, turnsLeft: 3 };
  pushLog(state, 'The toll bell rings out — beasts within earshot turn toward it.');
  return 'turn';
}

/** One player action. Returns after any enemy phase the action triggered. */
export function doAction(state, action, rng) {
  if (state.outcome) return;
  state.briefing = false;
  const p = state.player;
  let result = 'free';
  switch (action.type) {
    case 'move': {
      result = tryMove(state, action.dx, action.dy, rng);
      if (result === 'move') {
        p.speedLeft--;
        if (p.speedLeft <= 0) result = 'turn';
        else { updateVisible(state); return; }
      }
      break;
    }
    case 'strike': {
      const weapon = GEAR[p.weapon] || GEAR.sword;
      if (weapon.ranged) {
        result = doThrowStone(state, p.facing.dx, p.facing.dy, rng);
        break;
      }
      let beast = beastAt(state, p.region, p.x + p.facing.dx, p.y + p.facing.dy);
      if (!beast && weapon.reach >= 2) beast = beastAt(state, p.region, p.x + p.facing.dx * 2, p.y + p.facing.dy * 2);
      if (beast) {
        strikeBeast(state, beast, rng);
        result = 'turn';
      } else if (state.corv.active && state.corv.region === p.region && state.corv.x === p.x + p.facing.dx && state.corv.y === p.y + p.facing.dy) {
        result = tryMove(state, p.facing.dx, p.facing.dy, rng);
      } else {
        pushLog(state, 'You strike empty air.');
        result = 'turn';
      }
      break;
    }
    case 'brace':
      p.braced = true;
      p.braceCharge = true;
      pushLog(state, 'You brace: incoming damage halved, next blow +2 with knockback.');
      result = 'turn';
      break;
    case 'wait':
      pushLog(state, 'You wait, watching the intents.');
      result = 'turn';
      break;
    case 'pickup':
      result = doPickup(state);
      break;
    case 'dropPack':
      result = doDropPack(state);
      break;
    case 'throwStone':
      result = doThrowStone(state, action.dx, action.dy, rng);
      break;
    case 'throwBell':
      result = doThrowBell(state, action.dx, action.dy);
      break;
    case 'lamp':
      if (hasGear(state, 'lamp')) {
        p.lampOn = !p.lampOn;
        pushLog(state, p.lampOn ? 'Lamp lit. Moths will come.' : 'Lamp doused. The dark hides you.');
        updateVisible(state);
      } else pushLog(state, 'No lamp in hand.');
      result = 'free';
      break;
    case 'potion':
      if (countGear(state, 'potion') > 0 && p.packState === 'on') {
        removeOne(state, 'potion');
        p.hp = Math.min(p.maxHp, p.hp + 8);
        pushLog(state, `Red potion: +8 HP. HP ${p.hp}/${p.maxHp}.`);
        result = 'turn';
      } else pushLog(state, 'No potion reachable (potions ride in the pack).');
      break;
    case 'bread':
      if (countGear(state, 'bread') > 0 && p.packState === 'on') {
        removeOne(state, 'bread');
        p.hp = Math.min(p.maxHp, p.hp + 3);
        pushLog(state, `Trail bread: +3 HP. HP ${p.hp}/${p.maxHp}.`);
        result = 'turn';
      } else pushLog(state, 'No bread reachable.');
      break;
    case 'bait':
      if (countGear(state, 'bait') > 0 && p.packState === 'on') {
        removeOne(state, 'bait');
        state.bait = { region: p.region, x: p.x, y: p.y, turnsLeft: 5 };
        pushLog(state, 'Bait placed. Beasts within 6 tiles will come to it.');
        result = 'turn';
      } else pushLog(state, 'No bait meat in the pack.');
      break;
    case 'weapon': {
      const weapons = usableGear(state).filter((g) => GEAR[g]?.dmg);
      if (weapons.length > 1) {
        const i = weapons.indexOf(p.weapon);
        p.weapon = weapons[(i + 1) % weapons.length];
        pushLog(state, `Weapon: ${GEAR[p.weapon].name} — ${GEAR[p.weapon].note}.`);
      }
      result = 'free';
      break;
    }
    case 'examine': {
      const region = regionOf(state);
      const near = state.beasts.filter((b) => b.alive && b.region === p.region && state.visible?.has(`${b.x},${b.y}`));
      if (near.length) {
        const b = near.sort((a, c) => chebyshev(a.x, a.y, p.x, p.y) - chebyshev(c.x, c.y, p.x, p.y))[0];
        pushLog(state, `${beastName(b)}: HP ${b.hp}/${BEASTS[b.kind].hp}, intent ${b.intent.type}. Answer: ${BEASTS[b.kind].answer}.`);
      } else {
        pushLog(state, `${p.region + 1} ${region.name}. ${state.world.clue.questLine}`);
      }
      result = 'free';
      break;
    }
    default:
      result = 'free';
  }
  if (result === 'turn') endTurn(state, rng);
  else if (result === 'region') {
    state.turn++;
    p.speedLeft = p.packState === 'on' ? 1 : 2;
    p.braced = false;
    updateVisible(state);
  } else {
    updateVisible(state);
  }
}

function corvAct(state) {
  const p = state.player;
  const corv = state.corv;
  if (corv.mode === 'gone') return;
  // Activation: five turns of a dropped pack in the player's sight.
  if (!corv.active && p.packState === 'dropped' && p.packDropped && p.packDropped.region === p.region && p.packDropped.turns >= 5) {
    const region = regionOf(state);
    const gate = region.gates[0];
    corv.active = true;
    corv.region = p.region;
    corv.x = gate ? gate.x + (gate.side === 'E' ? -2 : gate.side === 'W' ? 2 : 0) : 3;
    corv.y = gate ? gate.y + (gate.side === 'S' ? -2 : gate.side === 'N' ? 2 : 0) : 3;
    corv.mode = 'steal';
    pushLog(state, 'Corv the Toll-Thief slips in — he has counted your pack\'s five turns!');
  }
  if (!corv.active || corv.region !== p.region) return;
  const region = regionOf(state);
  if (corv.mode === 'stunned') {
    corv.stunTurns--;
    if (corv.stunTurns <= 0) corv.mode = 'flee';
    return;
  }
  if (corv.mode === 'steal') {
    if (!p.packDropped || p.packState !== 'dropped') { corv.mode = 'flee'; return; }
    const path = bfsPath(state, region, 'hound', corv.x, corv.y, p.packDropped.x, p.packDropped.y);
    if (path) {
      for (const [nx, ny] of path.slice(0, 2)) {
        if (nx === p.x && ny === p.y) break;
        corv.x = nx;
        corv.y = ny;
      }
    }
    if (corv.x === p.packDropped.x && corv.y === p.packDropped.y) {
      p.packState = 'carried-by-corv';
      corv.mode = 'flee';
      pushLog(state, 'Corv grabs your pack! Bump him before he reaches a gate!');
    }
    return;
  }
  if (corv.mode === 'flee') {
    const gates = region.gates;
    if (!gates.length) return;
    const target = gates.slice().sort((a, b) => chebyshev(corv.x, corv.y, a.x, a.y) - chebyshev(corv.x, corv.y, b.x, b.y))[0];
    const path = bfsPath(state, region, 'hound', corv.x, corv.y, target.x, target.y);
    if (path) {
      for (const [nx, ny] of path.slice(0, 2)) {
        if (nx === p.x && ny === p.y) break;
        corv.x = nx;
        corv.y = ny;
      }
    }
    if (corv.x === target.x && corv.y === target.y) {
      if (p.packState === 'carried-by-corv') {
        const stashRegion = state.world.regions[4];
        p.packState = 'stashed';
        p.packDropped = { region: 4, x: stashRegion.stash.x, y: stashRegion.stash.y, turns: 0 };
        pushLog(state, 'Corv is gone — your pack is stashed in 5 Toll Hollow. Go and take it back.');
        pushLedger(state, 'Corv stashed the pack in Toll Hollow.');
      }
      corv.active = false;
      corv.mode = 'idle';
    }
  }
}

function endTurn(state, rng) {
  const p = state.player;
  state.turn++;
  const strikes = executeIntents(state, rng);
  for (const s of strikes) {
    if (state.outcome) break;
    if (s.tx === p.x && s.ty === p.y) {
      const def = BEASTS[s.beast.kind];
      damagePlayer(state, rng.roll(def.dmg[0], def.dmg[1]) + state.dmgBonus, `The ${beastName(s.beast)}`);
    } else {
      pushLog(state, `The ${beastName(s.beast)} strikes where you stood — missed.`);
    }
  }
  p.braced = false;
  if (state.outcome) { updateVisible(state); return; }

  corvAct(state);
  if (p.packState === 'dropped' && p.packDropped && p.packDropped.region === p.region) p.packDropped.turns++;

  // Bell and bait clocks.
  if (state.bell) {
    state.bell.turnsLeft--;
    if (state.bell.turnsLeft <= 0) {
      state.world.regions[state.bell.region].items.push({ gear: 'bell', x: state.bell.x, y: state.bell.y });
      state.bell = null;
      pushLog(state, 'The bell falls silent.');
    }
  }
  if (state.bait) {
    state.bait.turnsLeft--;
    if (state.bait.turnsLeft <= 0) {
      state.bait = null;
      pushLog(state, 'The bait is gone.');
    }
  }

  // Quest beast: fleeing arrival or bait-lured abandonment drives it out.
  if (state.world.quest.type === 'beast' && !state.beastDriven) {
    const beast = state.beasts.find((b) => b.kind === 'beast' && b.alive);
    if (beast) {
      const region = state.world.regions[beast.region];
      const den = region.den;
      const wounded = beast.hp <= Math.ceil(BEASTS.beast.hp * 0.25);
      const luredOff = state.bait && state.bait.region === beast.region && den && chebyshev(beast.x, beast.y, den.x, den.y) > 10 && chebyshev(beast.x, beast.y, state.bait.x, state.bait.y) <= 1;
      if ((wounded && den && beast.x === den.x && beast.y === den.y) || luredOff) {
        beast.alive = false;
        state.beastDriven = true;
        state.questState = 'return';
        pushLog(state, `${state.world.beastName} is driven out! The den stands empty.`);
        pushLedger(state, `${state.world.beastName} driven out.`);
        triggerReturnPhase(state);
      }
    }
  }

  // The curse ticks against the carrier.
  if (state.world.quest.type === 'curse' && state.carryingQuest && !state.curseBroken) {
    state.curseClock++;
    if (state.curseClock >= 12) {
      state.curseClock = 0;
      if (hasGear(state, 'salt')) pushLog(state, 'The curse stirs — your salt holds it at bay.');
      else damagePlayer(state, 1 + armorOf(state), 'The curse');
    }
  }

  p.speedLeft = p.packState === 'on' ? 1 : 2;
  updateVisible(state);
  computeIntents(state);
  checkWin(state);
}

export { DIRS8 };
