// input.js — keyboard turns for YOKE. Arrows, WASD and vi-keys move
// (bumping a beast strikes it); the letter verbs are the tactical choices
// the encounter panel advertises. Throw keys arm a direction prompt.
// Verb keys avoid the movement letters: I lamp, R potion, V weapon swap,
// Shift+D (or O) drop pack.

const MOVE_KEYS = {
  ArrowUp: [0, -1], ArrowDown: [0, 1], ArrowLeft: [-1, 0], ArrowRight: [1, 0],
  w: [0, -1], s: [0, 1], a: [-1, 0], d: [1, 0],
  k: [0, -1], j: [0, 1], h: [-1, 0], l: [1, 0],
  u: [1, -1], n: [1, 1], q: [-1, -1], z: [-1, 1],
  W: [0, -1], S: [0, 1], A: [-1, 0],
};

let pendingThrow = null; // 'stone' | 'bell'

/**
 * Map a keydown to a game action (or a UI request). Returns null for keys
 * the game ignores. `ui` actions: help, closeHelp, confirm, newSeed,
 * armThrow, cancelThrow.
 */
export function keyToAction(event) {
  const key = event.key;
  if (pendingThrow) {
    const dir = MOVE_KEYS[key];
    const kind = pendingThrow;
    pendingThrow = null;
    if (dir) return { type: kind === 'stone' ? 'throwStone' : 'throwBell', dx: dir[0], dy: dir[1] };
    return { type: 'ui', ui: 'cancelThrow' };
  }
  if (key === '?') return { type: 'ui', ui: 'help' };
  if (key === 'Escape') return { type: 'ui', ui: 'closeHelp' };
  if (key === 'Enter') return { type: 'ui', ui: 'confirm' };
  if (key === 'R' && event.shiftKey) return { type: 'ui', ui: 'newSeed' };
  if (key === 'D' || key === 'o' || key === 'O') return { type: 'dropPack' };
  const move = MOVE_KEYS[key];
  if (move) return { type: 'move', dx: move[0], dy: move[1] };
  switch (key) {
    case 'f': case 'F': return { type: 'strike' };
    case 'b': case 'B': return { type: 'brace' };
    case '.': return { type: 'wait' };
    case 'g': case 'G': return { type: 'pickup' };
    case 't': case 'T': pendingThrow = 'stone'; return { type: 'ui', ui: 'armThrow', kind: 'stone' };
    case 'y': case 'Y': pendingThrow = 'bell'; return { type: 'ui', ui: 'armThrow', kind: 'bell' };
    case 'i': case 'I': return { type: 'lamp' };
    case 'r': return { type: 'potion' };
    case 'e': case 'E': return { type: 'bread' };
    case 'p': case 'P': return { type: 'bait' };
    case 'v': case 'V': return { type: 'weapon' };
    case 'x': case 'X': return { type: 'examine' };
    default: return null;
  }
}
