// main.js — YOKE's boot: read the seed (and screenshot scene) from the
// URL, build the pass, wire the keyboard to the turn engine and keep the
// canvas painted. Turn-based: the frame only changes when the player acts.

import { makeRng, randomSeedText } from './rng.js';
import { buildWorld } from './worldgen.js';
import { createState } from './state.js';
import { initRun, doAction } from './rules.js';
import { render, VIEW_W, VIEW_H } from './render.js';
import { keyToAction } from './input.js';
import { stageShot } from './shots.js';

const canvas = document.getElementById('game');
canvas.width = VIEW_W;
canvas.height = VIEW_H;
const ctx = canvas.getContext('2d');

const params = new URLSearchParams(location.search);
let seedText = params.get('seed') || 'VEYRA-7';
const shot = params.get('shot');
let seedBuffer = '';

let rng;
let state;

function newRun(seed) {
  seedText = seed;
  rng = makeRng(`${seed}:run`);
  const world = buildWorld(seed);
  state = createState(world);
  initRun(state);
  if (shot) {
    const report = stageShot(shot, state, rng);
    state.shotReport = report;
  }
  draw();
}

function draw() {
  render(ctx, state);
  if (seedBuffer) {
    ctx.fillStyle = 'rgba(5,7,11,0.9)';
    ctx.fillRect(440, 600, 400, 44);
    ctx.strokeStyle = '#f5c542';
    ctx.strokeRect(440.5, 600.5, 399, 43);
    ctx.font = '700 16px ui-monospace, Menlo, Consolas, monospace';
    ctx.fillStyle = '#e8edf5';
    ctx.fillText(`Seed: ${seedBuffer}_`, 456, 629);
  }
  const status = document.getElementById('status');
  if (status) {
    status.textContent = state.outcome
      ? state.outcome.win ? 'Quest complete. The pass lets you go.' : `Death: ${state.outcome.cause}.`
      : `Region ${state.player.region + 1} of 9. HP ${state.player.hp}. Turn ${state.turn}.`;
  }
}

window.addEventListener('keydown', (event) => {
  if (event.key === 'Tab') return;
  // Seed typing on the briefing / end screens.
  if ((state.briefing || state.outcome) && event.key.length === 1 && /[A-Za-z0-9-]/.test(event.key) && event.key !== '?') {
    seedBuffer += event.key.toUpperCase();
    draw();
    return;
  }
  if ((state.briefing || state.outcome) && event.key === 'Backspace') {
    seedBuffer = seedBuffer.slice(0, -1);
    draw();
    return;
  }
  const action = keyToAction(event);
  if (!action) return;
  event.preventDefault();
  if (action.type === 'ui') {
    if (action.ui === 'help') state.helpOpen = !state.helpOpen;
    else if (action.ui === 'closeHelp') state.helpOpen = false;
    else if (action.ui === 'confirm') {
      if (state.outcome) newRun(seedBuffer || seedText);
      else if (state.briefing && seedBuffer) newRun(seedBuffer);
      else state.briefing = false;
      seedBuffer = '';
    } else if (action.ui === 'newSeed') {
      newRun(randomSeedText(rng));
      seedBuffer = '';
    } else if (action.ui === 'armThrow') {
      state.log.push(`Throw the ${action.kind} — press a direction.`);
    }
    draw();
    return;
  }
  if (state.helpOpen) {
    state.helpOpen = false;
    draw();
    return;
  }
  if (state.outcome) return;
  doAction(state, action, rng);
  draw();
});

newRun(seedText);

// Screenshot tooling hook: a staged frame is ready when this flag exists.
window.__yoke = { get state() { return state; }, ready: true };
