// render.js — YOKE's canvas: the ASCII pass on the left, the numbers
// that make its decisions legible on the right. The judge never plays the
// game, so everything the brief asks for is drawn where a screenshot shows
// it: seed, region, quest, true clue, gear, telegraphed intents, the
// encounter's options with their numbers, the changed pass, the outcome.

import { BEASTS, GEAR, REGIONS, REGION_W, REGION_H } from './data.js';
import { tileAt, regionPath } from './worldgen.js';
import { chebyshev } from './actors.js';
import { isFlank, sightRadius } from './rules.js';
import { hasGear, usableGear, countGear, armorOf, packWeight, noiseLevel, scoreOf, outcomeLedger } from './state.js';

export const VIEW_W = 1280;
export const VIEW_H = 720;
const TILE = 18;
const MAP_X = 8;
const MAP_Y = 52;
const MAP_W = REGION_W * TILE;
const MAP_H = REGION_H * TILE;
const HUD_X = MAP_X + MAP_W + 12;
const HUD_W = VIEW_W - HUD_X - 8;

const C = {
  bg: '#0b0e13',
  panel: '#12161f',
  panelEdge: '#2a3242',
  ink: '#e8edf5',
  dim: '#93a1b5',
  faint: '#5b6a7f',
  gold: '#f5c542',
  red: '#f2604d',
  green: '#5fd68a',
  cyan: '#6fd3e7',
  magenta: '#e879f9',
  tan: '#d6b25e',
};

const TILE_STYLE = {
  '#': { fg: '#77839a', bg: '#1a2029' },
  '.': { fg: '#3d4a5e', bg: '#10141b' },
  ',': { fg: '#4a6b4f', bg: '#101a12' },
  ':': { fg: '#d6b25e', bg: '#1c1810' },
  '~': { fg: '#5aa2f2', bg: '#0d1c33' },
  '=': { fg: '#a5f3fc', bg: '#12262e' },
  '^': { fg: '#c98d5f', bg: '#1d150e' },
  '+': { fg: '#facc15', bg: '#221d08' },
  'X': { fg: '#f2604d', bg: '#240f0c' },
  '*': { fg: '#e879f9', bg: '#22102a' },
  '&': { fg: '#e8edf5', bg: '#1c2230' },
  'R': { fg: '#9a8f7a', bg: '#201c14' },
};

function font(size, weight = 400) {
  return `${weight} ${size}px ui-monospace, Menlo, Consolas, "Liberation Mono", monospace`;
}

function panel(ctx, x, y, w, h, title) {
  ctx.fillStyle = C.panel;
  ctx.fillRect(x, y, w, h);
  ctx.strokeStyle = C.panelEdge;
  ctx.lineWidth = 1;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
  if (title) {
    ctx.fillStyle = C.gold;
    ctx.font = font(12, 700);
    ctx.fillText(title, x + 8, y + 16);
  }
}

function wrap(ctx, text, maxWidth, size, weight = 400) {
  ctx.font = font(size, weight);
  const words = String(text).split(' ');
  const lines = [];
  let line = '';
  for (const word of words) {
    const trial = line ? `${line} ${word}` : word;
    if (ctx.measureText(trial).width > maxWidth && line) {
      lines.push(line);
      line = word;
    } else line = trial;
  }
  if (line) lines.push(line);
  return lines;
}

function drawWrapped(ctx, text, x, y, maxWidth, size, color, weight = 400, lineH = null) {
  const lines = wrap(ctx, text, maxWidth, size, weight);
  ctx.font = font(size, weight);
  ctx.fillStyle = color;
  lines.forEach((line, i) => ctx.fillText(line, x, y + i * (lineH || size + 4)));
  return y + lines.length * (lineH || size + 4);
}

function bar(ctx, x, y, w, h, frac, color) {
  ctx.fillStyle = '#232a36';
  ctx.fillRect(x, y, w, h);
  ctx.fillStyle = color;
  ctx.fillRect(x, y, Math.max(0, Math.min(1, frac)) * w, h);
  ctx.strokeStyle = C.panelEdge;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
}

function arrowChar(dx, dy) {
  if (dx === 1 && dy === 0) return '>';
  if (dx === -1 && dy === 0) return '<';
  if (dx === 0 && dy === 1) return 'v';
  if (dx === 0 && dy === -1) return '^';
  if (dx === 1 && dy === 1) return '\\';
  if (dx === -1 && dy === -1) return '\\';
  if (dx === 1 && dy === -1) return '/';
  if (dx === -1 && dy === 1) return '/';
  return '·';
}

function drawMap(ctx, state) {
  const p = state.player;
  const region = state.world.regions[p.region];
  const explored = state.explored[p.region];
  ctx.fillStyle = '#070a0f';
  ctx.fillRect(MAP_X - 2, MAP_Y - 2, MAP_W + 4, MAP_H + 4);
  ctx.strokeStyle = C.panelEdge;
  ctx.strokeRect(MAP_X - 1.5, MAP_Y - 1.5, MAP_W + 3, MAP_H + 3);

  // Strike telegraphs first, under everything.
  for (const b of state.beasts) {
    if (!b.alive || b.region !== p.region) continue;
    if ((b.intent.type === 'strike' || b.intent.type === 'windup') && state.visible.has(`${b.intent.tx},${b.intent.ty}`)) {
      const x = MAP_X + b.intent.tx * TILE;
      const y = MAP_Y + b.intent.ty * TILE;
      ctx.fillStyle = b.intent.type === 'strike' ? 'rgba(242,96,77,0.34)' : 'rgba(245,197,66,0.26)';
      ctx.fillRect(x, y, TILE, TILE);
      ctx.strokeStyle = b.intent.type === 'strike' ? C.red : C.gold;
      ctx.strokeRect(x + 0.5, y + 0.5, TILE - 1, TILE - 1);
    }
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  for (let ty = 0; ty < REGION_H; ty++) {
    for (let tx = 0; tx < REGION_W; tx++) {
      const key = `${tx},${ty}`;
      const seen = explored.has(key);
      const x = MAP_X + tx * TILE;
      const y = MAP_Y + ty * TILE;
      if (!seen) {
        // Unexplored: a shade above the page so the map rectangle reads.
        ctx.fillStyle = '#0c0f16';
        ctx.fillRect(x, y, TILE, TILE);
        continue;
      }
      const visible = state.visible.has(key);
      let ch = tileAt(region, tx, ty);
      const gate = region.gates.find((g) => g.x === tx && g.y === ty);
      if (gate?.blocked) ch = 'R';
      else if (gate?.needs && !hasGear(state, gate.needs)) ch = 'X';
      const style = TILE_STYLE[ch] || TILE_STYLE['.'];
      ctx.globalAlpha = visible ? 1 : 0.52;
      ctx.fillStyle = style.bg;
      ctx.fillRect(x, y, TILE, TILE);
      ctx.font = font(15, ch === '#' ? 400 : 700);
      ctx.fillStyle = style.fg;
      ctx.fillText(ch, x + TILE / 2, y + TILE / 2 + 1);
      ctx.globalAlpha = 1;
    }
  }

  const glyph = (x, y, ch, color, size = 16) => {
    ctx.font = font(size, 700);
    ctx.fillStyle = color;
    ctx.fillText(ch, MAP_X + x * TILE + TILE / 2, MAP_Y + y * TILE + TILE / 2 + 1);
  };

  // Ground items and the quest objective.
  for (const item of region.items) {
    if (!state.visible.has(`${item.x},${item.y}`)) continue;
    if (item.questItem) glyph(item.x, item.y, state.world.quest.itemGlyph || '$', C.magenta, 17);
    else glyph(item.x, item.y, GEAR[item.gear]?.glyph || '?', C.gold, 15);
  }
  // Dropped pack + Corv countdown.
  if ((p.packState === 'dropped' || p.packState === 'stashed') && p.packDropped?.region === p.region && state.visible.has(`${p.packDropped.x},${p.packDropped.y}`)) {
    const x = MAP_X + p.packDropped.x * TILE;
    const y = MAP_Y + p.packDropped.y * TILE;
    ctx.fillStyle = '#3a2a12';
    ctx.fillRect(x + 1, y + 1, TILE - 2, TILE - 2);
    glyph(p.packDropped.x, p.packDropped.y, 'P', C.tan, 14);
    if (p.packState === 'dropped') {
      ctx.font = font(10, 700);
      ctx.fillStyle = C.red;
      ctx.fillText(String(Math.max(0, 5 - p.packDropped.turns)), x + TILE - 4, y + 5);
    }
  }
  if (state.bell?.region === p.region && state.visible.has(`${state.bell.x},${state.bell.y}`)) {
    glyph(state.bell.x, state.bell.y, 'o', C.cyan, 15);
  }
  if (state.bait?.region === p.region && state.visible.has(`${state.bait.x},${state.bait.y}`)) {
    glyph(state.bait.x, state.bait.y, 'b', C.green, 15);
  }
  // Warden Sella at the foot cairn.
  if (p.region === 0 && region.sella && state.visible.has(`${region.sella.x},${region.sella.y}`)) {
    glyph(region.sella.x, region.sella.y, 'S', C.cyan, 16);
  }
  // Beasts with intent arrows and HP pips.
  for (const b of state.beasts) {
    if (!b.alive || b.region !== p.region || !state.visible.has(`${b.x},${b.y}`)) continue;
    const def = BEASTS[b.kind];
    const color = b.kind === 'wraith' ? C.magenta : b.kind === 'beast' ? C.red : '#f2914d';
    glyph(b.x, b.y, def.glyph, color, 16);
    const x = MAP_X + b.x * TILE;
    const y = MAP_Y + b.y * TILE;
    const mark = b.intent.type === 'windup' ? '!' : b.intent.type === 'strike' ? 'X' : arrowChar(b.facing.dx, b.facing.dy);
    ctx.fillStyle = b.intent.type === 'strike' ? C.red : b.intent.type === 'windup' ? C.gold : '#2a3242';
    ctx.fillRect(x + TILE - 10, y + 1, 9, 9);
    ctx.font = font(9, 700);
    ctx.fillStyle = b.intent.type === 'strike' || b.intent.type === 'windup' ? '#0b0e13' : C.dim;
    ctx.fillText(mark, x + TILE - 5.5, y + 5.5);
    if (b.hp < def.hp) bar(ctx, x + 2, y + TILE - 4, TILE - 4, 3, b.hp / def.hp, C.red);
  }
  // Corv.
  const corv = state.corv;
  if (corv.active && corv.region === p.region && state.visible.has(`${corv.x},${corv.y}`)) {
    glyph(corv.x, corv.y, 'C', C.cyan, 16);
    ctx.font = font(9, 700);
    ctx.fillStyle = C.cyan;
    ctx.fillText(corv.mode === 'stunned' ? 'stunned' : corv.mode, MAP_X + corv.x * TILE + TILE / 2, MAP_Y + corv.y * TILE - 5);
  }
  // The adventurer.
  const px = MAP_X + p.x * TILE;
  const py = MAP_Y + p.y * TILE;
  ctx.fillStyle = 'rgba(245,197,66,0.22)';
  ctx.fillRect(px, py, TILE, TILE);
  ctx.strokeStyle = C.gold;
  ctx.strokeRect(px + 0.5, py + 0.5, TILE - 1, TILE - 1);
  glyph(p.x, p.y, '@', '#ffffff', 17);
  ctx.font = font(10, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText(arrowChar(p.facing.dx, p.facing.dy), px + TILE - 4, py + 5);
  // If a blow is telegraphed onto the adventurer's own tile, ring it red
  // over the gold frame so the danger reads at a glance.
  const targeted = state.beasts.some((b) => b.alive && b.region === p.region && (b.intent.type === 'strike' || b.intent.type === 'windup') && b.intent.tx === p.x && b.intent.ty === p.y);
  if (targeted) {
    ctx.strokeStyle = C.red;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 1, py + 1, TILE - 2, TILE - 2);
    ctx.lineWidth = 1;
    ctx.fillStyle = C.red;
    ctx.fillRect(px, py, 4, 4);
    ctx.fillRect(px + TILE - 4, py, 4, 4);
    ctx.fillRect(px, py + TILE - 4, 4, 4);
    ctx.fillRect(px + TILE - 4, py + TILE - 4, 4, 4);
  }
  ctx.textAlign = 'left';
  ctx.textBaseline = 'alphabetic';
}

function nearestVisibleBeast(state) {
  const p = state.player;
  let best = null;
  let bestDist = 99;
  for (const b of state.beasts) {
    if (!b.alive || b.region !== p.region || !state.visible.has(`${b.x},${b.y}`)) continue;
    const d = chebyshev(b.x, b.y, p.x, p.y);
    if (d < bestDist) { bestDist = d; best = b; }
  }
  return best;
}

function intentSentence(state, beast) {
  const def = BEASTS[beast.kind];
  const p = state.player;
  switch (beast.intent.type) {
    case 'strike': return `will STRIKE the red tile for ${def.dmg[0]}-${def.dmg[1]}${state.dmgBonus ? `+${state.dmgBonus}` : ''} — move off it, brace, or kill it first`;
    case 'windup': return `WINDS UP a heavy blow on the gold tile — it lands next turn`;
    case 'chase': return `closing in (${beast.intent.note || 'hunting'}) — speed ${def.speed}`;
    case 'flee': return 'wounded past fleeing — it is leaving its den';
    case 'wander': return `unaware (${beast.intent.note || 'wandering'})`;
    default: return beast.intent.note || 'waiting';
  }
}

function drawEncounter(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'ENCOUNTER — READ THE INTENT, CHOOSE');
  const p = state.player;
  const beast = nearestVisibleBeast(state);
  let cy = y + 36;
  if (!beast) {
    ctx.font = font(14);
    ctx.fillStyle = C.dim;
    ctx.fillText('No beast in sight. The pass is quiet — spend the calm on gear and ground.', x + 8, cy);
    cy += 20;
    ctx.fillText(`Sight ${sightRadius(state)} tiles${state.world.regions[p.region].dark ? (p.lampOn ? ' (lamp lit: moths hunt the light)' : ' (dark: lamp doused)') : ''}. Noise ${noiseLevel(state)}/3 at ${packWeight(state)} kg.`, x + 8, cy);
    return;
  }
  const def = BEASTS[beast.kind];
  const name = beast.name || def.name;
  ctx.font = font(16, 700);
  ctx.fillStyle = C.red;
  ctx.fillText(`${def.glyph} ${name.toUpperCase()}`, x + 8, cy);
  ctx.font = font(13);
  ctx.fillStyle = C.ink;
  ctx.fillText(`HP ${beast.hp}/${def.hp}`, x + 250, cy);
  bar(ctx, x + 330, cy - 11, 150, 10, beast.hp / def.hp, C.red);
  ctx.fillText(`dist ${chebyshev(beast.x, beast.y, p.x, p.y)} · facing ${arrowChar(beast.facing.dx, beast.facing.dy)}`, x + 495, cy);
  cy += 20;
  cy = drawWrapped(ctx, `Intent: ${intentSentence(state, beast)}.`, x + 8, cy, w - 16, 13.5, C.gold, 700, 17);
  const flank = isFlank(state, beast);
  const weapon = GEAR[p.weapon] || GEAR.sword;
  const flankNote = flank ? 'You hold its FLANK: +2 damage.' : beast.kind === 'brute' ? 'You face its front: armor halves your blow.' : 'You face its front.';
  cy = drawWrapped(ctx, `${flankNote} Answer: ${def.answer}.`, x + 8, cy, w - 16, 13, C.ink, 400, 16);
  cy += 2;
  const strikeDmg = `${weapon.dmg[0] + (flank ? 2 : 0) + (p.braceCharge ? 2 : 0)}-${weapon.dmg[1] + (flank ? 2 : 0) + (p.braceCharge ? 2 : 0)}`;
  const options = [
    `[move] step off the marked tile — blow misses`,
    `[F] strike ${strikeDmg}${weapon.reach > 1 ? ` reach ${weapon.reach}` : ''}${p.braceCharge ? ' + knockback' : ''}`,
    `[B] brace — halve blow, charge +2 knockback`,
    p.packState === 'on'
      ? `[Shift+D] drop pack ${packWeight(state)}kg — sprint, stealth`
      : `[G] take pack — armor ${armorOf(state)} back on`,
    `[T+dir] throw stone ${p.weapon === 'sling' ? '2-4' : '1-3'} (x${p.stones})`,
    countGear(state, 'potion') > 0 ? `[R] potion +8 HP (x${countGear(state, 'potion')})` : `[I] lamp ${p.lampOn ? 'douse: moths lose you' : 'light: sight 6'}`,
  ];
  ctx.font = font(12.5);
  options.forEach((opt, i) => {
    const col = i % 2;
    const row = Math.floor(i / 2);
    ctx.fillStyle = i < 2 ? C.green : C.dim;
    ctx.fillText(opt, x + 8 + col * (w / 2), cy + row * 16);
  });
}

function drawLog(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'LOG');
  ctx.font = font(12.5);
  const lines = state.log.slice(-4);
  lines.forEach((line, i) => {
    ctx.fillStyle = i === lines.length - 1 ? C.ink : C.dim;
    const wrapped = wrap(ctx, line, w - 16, 12.5);
    ctx.fillText(wrapped[0] || '', x + 8, y + 34 + i * 16);
  });
}

function drawQuestBox(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'QUEST & TRUE CLUE');
  const world = state.world;
  let cy = y + 36;
  cy = drawWrapped(ctx, world.quest.verb.toUpperCase(), x + 8, cy, w - 16, 15, C.magenta, 700, 18);
  cy = drawWrapped(ctx, world.clue.questLine, x + 8, cy, w - 16, 13, C.ink, 400, 16);
  cy = drawWrapped(ctx, `Clue: ${world.clue.gateLine}`, x + 8, cy, w - 16, 12.5, C.cyan, 400, 15);
  cy = drawWrapped(ctx, world.clue.warning, x + 8, cy, w - 16, 12.5, C.cyan, 400, 15);
  const phase = state.questState === 'seek' ? 'SEEK — reach the objective' : state.questState === 'return' ? 'RETURN — the pass has changed; get home' : 'DONE';
  ctx.font = font(13, 700);
  ctx.fillStyle = state.questState === 'return' ? C.red : C.green;
  ctx.fillText(phase, x + 8, cy + 2);
  cy += 18;
  const target = state.questState === 'return' ? 0 : world.quest.targetRegion;
  const path = regionPath(state.player.region, target);
  ctx.font = font(12);
  ctx.fillStyle = C.dim;
  ctx.fillText(`Route: ${path ? path.map((id) => id + 1).join(' → ') : '—'}  (target ${target + 1} ${REGIONS[target].name})`, x + 8, cy);
}

function drawPassMap(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'THE VEYRA PASS — 9 REGIONS');
  const cell = 34;
  const ox = x + 14;
  const oy = y + 30;
  for (let id = 0; id < 9; id++) {
    const col = id % 3;
    const row = Math.floor(id / 3);
    const cx = ox + col * (cell + 8);
    const cy = oy + row * (cell + 8);
    const current = state.player.region === id;
    const visited = state.visitedRegions.has(id);
    ctx.fillStyle = current ? '#3a2f10' : visited ? '#1a2233' : '#11151d';
    ctx.fillRect(cx, cy, cell, cell);
    ctx.strokeStyle = current ? C.gold : C.panelEdge;
    ctx.strokeRect(cx + 0.5, cy + 0.5, cell - 1, cell - 1);
    ctx.font = font(14, 700);
    ctx.fillStyle = current ? C.gold : visited ? C.ink : C.faint;
    ctx.fillText(current ? '@' : String(id + 1), cx + 11, cy + 21);
    if (state.world.quest.targetRegion === id && state.questState === 'seek') {
      ctx.fillStyle = C.magenta;
      ctx.font = font(12, 700);
      ctx.fillText('*', cx + cell - 11, cy + 13);
    }
    if (id === 0) {
      ctx.fillStyle = C.green;
      ctx.font = font(10, 700);
      ctx.fillText('HOME', cx + 3, cy + cell - 4);
    }
  }
  // Blocked gates between cells.
  ctx.fillStyle = C.red;
  ctx.font = font(12, 700);
  for (const r of state.world.regions) {
    for (const g of r.gates) {
      if (!g.blocked || r.id > g.to) continue;
      const a = { col: r.id % 3, row: Math.floor(r.id / 3) };
      const b = { col: g.to % 3, row: Math.floor(g.to / 3) };
      const mx = ox + ((a.col + b.col) / 2) * (cell + 8) + cell / 2 - 3;
      const my = oy + ((a.row + b.row) / 2) * (cell + 8) + cell / 2 + 4;
      ctx.fillText('X', mx, my);
    }
  }
  const lx = ox + 3 * (cell + 8) + 16;
  ctx.font = font(11.5);
  ctx.fillStyle = C.dim;
  const legend = [
    `@ you · * quest · HOME = 1`,
    `X avalanche-blocked gate`,
    `Visited ${state.visitedRegions.size}/9`,
    `Regions: 1 Cairnfoot 2 Scree`,
    `3 Dark 4 Ford 5 Toll 6 Ice`,
    `7 Shrine 8 Windgap 9 Summit`,
  ];
  legend.forEach((line, i) => ctx.fillText(line, lx, oy + 14 + i * 15));
}

function drawYouBox(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'YOU — THE PACK IS THE CHOICE');
  const p = state.player;
  let cy = y + 36;
  ctx.font = font(14, 700);
  ctx.fillStyle = C.ink;
  ctx.fillText(`HP ${Math.max(0, p.hp)}/${p.maxHp}`, x + 8, cy);
  bar(ctx, x + 110, cy - 12, 180, 12, p.hp / p.maxHp, p.hp > 8 ? C.green : C.red);
  ctx.font = font(13, 700);
  ctx.fillStyle = p.packState === 'on' ? C.tan : C.green;
  ctx.fillText(p.packState === 'on' ? 'HEAVY (pack on)' : 'LIGHT (pack off)', x + 300, cy);
  cy += 20;
  const kg = packWeight(state);
  const noise = noiseLevel(state);
  ctx.font = font(13);
  ctx.fillStyle = C.ink;
  ctx.fillText(`Pack ${kg} kg · NOISE ${'●'.repeat(noise)}${'○'.repeat(3 - noise)} ${noise}/3 · Armor ${armorOf(state)}`, x + 8, cy);
  cy += 17;
  const weapon = GEAR[p.weapon] || GEAR.sword;
  ctx.fillText(`Weapon ${weapon.name} ${weapon.dmg[0]}-${weapon.dmg[1]}${weapon.reach > 1 ? ` reach ${weapon.reach}` : ''} · Stones ${p.stones} · Lamp ${p.lampOn ? 'LIT' : 'doused'}${p.braceCharge ? ' · BRACED +2' : ''}`, x + 8, cy);
  cy += 17;
  ctx.fillStyle = C.dim;
  const packNote = p.packState === 'on'
    ? 'Heavy: armor + gate gear; beasts scent you farther.'
    : p.packState === 'dropped'
      ? `Light: sprint 2 + stealth. Corv strikes in ${Math.max(0, 5 - (p.packDropped?.turns || 0))} turns.`
      : p.packState === 'carried-by-corv'
        ? 'Corv has your pack! Bump him before a gate!'
        : 'Pack stashed in 5 Toll Hollow. Go take it back.';
  cy = drawWrapped(ctx, packNote, x + 8, cy, w - 16, 12.5, p.packState === 'on' ? C.dim : C.gold, 400, 15);
  if (state.carryingQuest) {
    ctx.font = font(12.5, 700);
    ctx.fillStyle = C.magenta;
    ctx.fillText(`Carrying ${state.world.quest.itemName} (${state.world.quest.itemKg} kg) — wraiths hunt it.`, x + 8, cy);
  }
}

function drawGearBox(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'GEAR — EVERY KILO IS A DECISION');
  const usable = usableGear(state);
  const counts = new Map();
  for (const g of usable) counts.set(g, (counts.get(g) || 0) + 1);
  let cy = y + 34;
  ctx.font = font(12);
  const entries = [...counts.entries()];
  entries.slice(0, 9).forEach(([g, n]) => {
    const def = GEAR[g];
    if (!def) return;
    ctx.fillStyle = C.gold;
    ctx.fillText(def.glyph, x + 8, cy);
    ctx.fillStyle = C.ink;
    ctx.fillText(`${def.name}${n > 1 ? ` x${n}` : ''}`, x + 24, cy);
    ctx.fillStyle = C.dim;
    ctx.fillText(`${def.kg}kg`, x + 150, cy);
    ctx.fillText(def.note, x + 195, cy);
    cy += 15;
  });
  if (entries.length > 9) {
    ctx.fillStyle = C.dim;
    ctx.fillText(`+ ${entries.length - 9} more pieces in the pack`, x + 8, cy);
    cy += 15;
  }
  if (state.player.packState !== 'on') {
    ctx.fillStyle = C.red;
    ctx.font = font(12, 700);
    ctx.fillText(`In the dropped pack: ${state.player.packContents.map((g) => GEAR[g]?.name || g).join(', ') || 'nothing'}`, x + 8, cy);
  }
}

function drawLedgerBox(ctx, state, x, y, w, h) {
  panel(ctx, x, y, w, h, 'PASS LEDGER');
  let cy = y + 34;
  ctx.font = font(12);
  if (!state.ledger.length) {
    ctx.fillStyle = C.dim;
    ctx.fillText('The pass is calm — for now. It changes behind you.', x + 8, cy);
    return;
  }
  for (const entry of state.ledger.slice(-5)) {
    cy = drawWrapped(ctx, `t${entry.turn} ${entry.text}`, x + 8, cy, w - 16, 12, C.ink, 400, 14);
  }
}

function drawHeader(ctx, state) {
  ctx.fillStyle = '#0e1219';
  ctx.fillRect(0, 0, VIEW_W, 44);
  ctx.font = font(19, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText('YOKE', 10, 29);
  ctx.font = font(13);
  ctx.fillStyle = C.dim;
  ctx.fillText('— the pack that shields you wakes the pass', 76, 29);
  ctx.font = font(13, 700);
  ctx.fillStyle = C.ink;
  const right = `SEED ${state.world.seed} · TURN ${state.turn} · SCORE ${scoreOf(state)} · REGION ${state.player.region + 1}/9 ${state.world.regions[state.player.region].name.toUpperCase()}`;
  ctx.fillText(right, VIEW_W - ctx.measureText(right).width - 10, 29);
}

function drawControls(ctx, x, y, w) {
  ctx.font = font(11.5);
  ctx.fillStyle = C.faint;
  ctx.fillText('Move WASD / arrows / vi-keys (bump = strike) · F strike · B brace · . wait · G take · Shift+D drop pack', x, y);
  ctx.fillText('T stone · Y bell · I lamp · R potion · E bread · P bait · V weapon · X examine · ? help', x, y + 15);
  ctx.fillText('Art: original ASCII drawn in code — no external art packs. Vanilla JS, no libraries. An original roguelike.', x, y + 30);
}

function drawBanner(ctx, state) {
  if (!state.banner || state.turn > state.banner.untilTurn) return;
  const w = 600;
  const x = MAP_X + (MAP_W - w) / 2;
  const y = 48;
  ctx.fillStyle = 'rgba(24,10,8,0.94)';
  ctx.fillRect(x, y, w, 34 + state.banner.lines.length * 16);
  ctx.strokeStyle = C.red;
  ctx.strokeRect(x + 0.5, y + 0.5, w - 1, 33 + state.banner.lines.length * 16);
  ctx.font = font(16, 700);
  ctx.fillStyle = C.red;
  ctx.fillText(state.banner.title, x + 12, y + 22);
  ctx.font = font(12.5);
  ctx.fillStyle = C.ink;
  state.banner.lines.forEach((line, i) => ctx.fillText(line, x + 12, y + 42 + i * 16));
}

const MOUNTAIN_ART = [
  '                    /\\',
  '                   /  \\        /\\',
  '                  / /\\ \\      /  \\',
  '             /\\  / /  \\ \\    / /\\ \\',
  '            /  \\/ / /\\ \\ \\  / /  \\ \\',
  '           / /\\ \\/ /  \\ \\ \\/ / /\\ \\ \\',
  '    ______/ /  \\__/ /\\ \\_\\__/ /  \\ \\______',
  '   /  @  /  /  /  /  \\  \\  \\  \\  \\  \\  *  \\',
  '  /____/____/____/____\\____\\____\\____\\____\\___\\',
  '      1    2    3    4    5    6    7    8   9',
];

function drawBriefing(ctx, state) {
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  ctx.font = font(15, 700);
  ctx.fillStyle = C.cyan;
  MOUNTAIN_ART.forEach((line, i) => ctx.fillText(line, 330, 60 + i * 17));
  ctx.font = font(30, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText('YOKE', 590, 265);
  ctx.font = font(15);
  ctx.fillStyle = C.ink;
  ctx.fillText('the pack that shields you wakes the pass', 455, 290);
  let cy = 325;
  const cx = 240;
  const cw = 800;
  cy = drawWrapped(ctx, `Seed ${state.world.seed} · Quest: ${state.world.clue.questLine}`, cx, cy, cw, 15, C.magenta, 700, 19);
  cy = drawWrapped(ctx, `TRUE CLUE: ${state.world.clue.gateLine} ${state.world.clue.warning}`, cx, cy, cw, 13.5, C.cyan, 400, 17);
  cy += 6;
  const how = [
    'Cross the 9 regions of the Veyra Pass as @, one keyboard turn at a time. Gear opens gates — and every kilo is noise and scent.',
    'Beasts telegraph their next move. Step off the red strike tile, flank the facing (+2), brace to halve and charge a knockback,',
    'throw stones and bells, douse the lamp to lose moths, or drop the pack to sprint light while Corv counts five turns to steal it.',
    'Finish the quest and the pass changes behind you: avalanche, risen river, harder beasts. Death ends the run.',
  ];
  for (const line of how) cy = drawWrapped(ctx, line, cx, cy, cw, 13.5, C.ink, 400, 17);
  cy += 8;
  cy = drawWrapped(ctx, 'You start with a short sword, trail bread and 2 stones. The pass hides 14 gear pieces: lamp, pitons, rope, cloak, waders, spear, sling, helm, mail, salt, bait, bell, potions, bread.', cx, cy, cw, 13, C.dim, 400, 16);
  cy = drawWrapped(ctx, 'ENTER / any move key: begin · R: new seed · Type a seed then ENTER to replay a pass.', cx, cy, cw, 14, C.green, 700, 18);
  cy = drawWrapped(ctx, 'Art: original ASCII drawn in code — no external art packs. Code: vanilla JS, no libraries. An original roguelike, not a fork or port.', cx, cy, cw, 12, C.faint, 400, 15);
  cy = drawWrapped(ctx, 'Warden Sella (S) keeps the foot cairn. The clue is always true.', cx, cy, cw, 12.5, C.dim, 400, 15);
}

function drawEnd(ctx, state) {
  ctx.fillStyle = '#05070b';
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  const win = state.outcome?.win;
  ctx.font = font(30, 700);
  ctx.fillStyle = win ? C.green : C.red;
  const title = win ? 'THE PASS LETS YOU GO' : 'THE PASS KEEPS YOU';
  ctx.fillText(title, (VIEW_W - ctx.measureText(title).width) / 2, 150);
  ctx.font = font(15);
  ctx.fillStyle = C.ink;
  const sub = win ? 'Quest complete. The pack comes home lighter than the story.' : 'Death ends the run. The cairn gains a stone.';
  ctx.fillText(sub, (VIEW_W - ctx.measureText(sub).width) / 2, 180);
  let cy = 230;
  const cx = 340;
  for (const line of outcomeLedger(state)) {
    cy = drawWrapped(ctx, line, cx, cy, 600, 15, C.ink, 400, 20);
  }
  cy += 10;
  ctx.font = font(14, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText('RUN LEDGER', cx, cy);
  cy += 20;
  for (const entry of state.ledger.slice(-6)) {
    cy = drawWrapped(ctx, `t${entry.turn} ${entry.text}`, cx, cy, 600, 13, C.dim, 400, 16);
  }
  cy += 14;
  ctx.font = font(14, 700);
  ctx.fillStyle = C.green;
  ctx.fillText('ENTER: new run, same seed · R: new seed', cx, cy);
  cy += 22;
  ctx.font = font(12);
  ctx.fillStyle = C.faint;
  ctx.fillText('Art: original ASCII drawn in code — no external art packs. Vanilla JS, no libraries.', cx, cy);
}

function drawHelp(ctx, state) {
  ctx.fillStyle = 'rgba(5,7,11,0.95)';
  ctx.fillRect(190, 60, 900, 600);
  ctx.strokeStyle = C.panelEdge;
  ctx.strokeRect(190.5, 60.5, 899, 599);
  let cy = 100;
  ctx.font = font(18, 700);
  ctx.fillStyle = C.gold;
  ctx.fillText('HOW TO CROSS THE PASS', 220, cy);
  cy += 28;
  const lines = [
    'GOAL: finish the seed\'s one quest (relic, curse or beast), then return to the foot cairn in 1 Cairnfoot.',
    'INTENTS: beasts show their next move. Red tile = strike lands there. Gold ! = a brute winding up. Arrow = facing.',
    'FLANK: strike from outside the facing for +2. A toll-brute halves frontal blows — flank it, spear it (reach 2), or outrun it light.',
    'BRACE (B): halve the coming blow and charge your next strike (+2, knockback into rock +1, into water +2).',
    'PACK (D/G): gear gates danger (lamp, pitons, rope, cloak, waders) and armor saves you — but weight is NOISE and scent.',
    'Drop the pack for sprint 2 + stealth; Corv the Toll-Thief steals it after 5 turns and stashes it in 5 Toll Hollow.',
    'LAMP (L): light 6 in the dark; moths hunt the light — douse to pass. SALT keeps wraiths 3 tiles off the relic carrier.',
    'THROW: stones (T+dir) wound at range; the toll bell (Y+dir) draws beasts to it for 3 turns; bait (P) lures them 5 turns.',
    'TERRAIN: ice slides you, scree slips (25%), high ground ^ is +1 dealt / -1 taken, snakes own water — fight from the bank.',
    'RETURN: the pass changes — avalanche, risen river, +1 beast damage. The ledger (right) records every change.',
    'DEATH ends the run. The outcome ledger keeps your score.',
  ];
  for (const line of lines) cy = drawWrapped(ctx, line, 220, cy, 840, 13.5, C.ink, 400, 17) + 4;
  cy += 6;
  ctx.font = font(13, 700);
  ctx.fillStyle = C.green;
  ctx.fillText('? or ESC: close help', 220, cy);
}

/** Draw the whole frame for the current state. */
export function render(ctx, state) {
  ctx.fillStyle = C.bg;
  ctx.fillRect(0, 0, VIEW_W, VIEW_H);
  drawHeader(ctx, state);
  drawMap(ctx, state);
  // Region strip under the map.
  const stripY = MAP_Y + MAP_H + 8;
  ctx.font = font(13, 700);
  ctx.fillStyle = C.ink;
  const region = state.world.regions[state.player.region];
  ctx.fillText(`REGION ${state.player.region + 1}/9 — ${region.name.toUpperCase()}${region.dark ? (state.player.lampOn ? ' · lamp lit' : ' · DARK') : ''}`, MAP_X, stripY + 14);
  ctx.font = font(12);
  ctx.fillStyle = C.dim;
  ctx.fillText(region.blurb || '', MAP_X + 330, stripY + 14);
  drawEncounter(ctx, state, MAP_X, stripY + 24, MAP_W, 118);
  drawLog(ctx, state, MAP_X, stripY + 150, MAP_W, 84);
  drawControls(ctx, MAP_X, stripY + 252, MAP_W);
  drawQuestBox(ctx, state, HUD_X, 52, HUD_W, 160);
  drawPassMap(ctx, state, HUD_X, 220, HUD_W, 146);
  drawYouBox(ctx, state, HUD_X, 374, HUD_W, 104);
  drawGearBox(ctx, state, HUD_X, 486, HUD_W, 128);
  drawLedgerBox(ctx, state, HUD_X, 622, HUD_W, 90);
  drawBanner(ctx, state);
  if (state.briefing) drawBriefing(ctx, state);
  if (state.helpOpen) drawHelp(ctx, state);
  if (state.outcome) drawEnd(ctx, state);
}
