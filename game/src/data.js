// data.js — YOKE's static tables: the nine regions of the Veyra Pass,
// the fourteen gear pieces, the six beast kinds, the three quests and the
// words the true clue is built from. Rules live in rules.js; this file only
// names things and gives them numbers.

// ---------------------------------------------------------------- regions
// The pass is a 3x3 chain of regions. Index = row * 3 + col, numbered 1..9
// for the player. Gates join neighbours; some gates want gear (see GATES).
export const REGIONS = [
  { id: 0, name: 'Cairnfoot', theme: 'cairn', blurb: 'The foot cairn. Warden Sella keeps the true clue here.' },
  { id: 1, name: 'Scree Steps', theme: 'scree', blurb: 'Loose stone steps. Hounds hunt the slides.' },
  { id: 2, name: 'Lantern Dark', theme: 'cave', blurb: 'A cave with no daylight. Moths hunt lamplight.' },
  { id: 3, name: 'Riverbend Ford', theme: 'river', blurb: 'A cold river. Snakes own the water.' },
  { id: 4, name: 'Toll Hollow', theme: 'hollow', blurb: "Corv the Toll-Thief's hollow. Dropped packs end up here." },
  { id: 5, name: 'Icewall Shelf', theme: 'ice', blurb: 'A shelf of blue ice. Pitons or nothing.' },
  { id: 6, name: 'Shrine Hollow', theme: 'shrine', blurb: 'A drowned shrine. Old curses sleep here.' },
  { id: 7, name: 'Windgap', theme: 'wind', blurb: 'A gap where the wind shoves. High ground matters.' },
  { id: 8, name: 'Summit Cairn', theme: 'summit', blurb: 'The top of the pass. Every quest ends or turns here.' },
];

// Gates between region ids. `needs` is the gear id that opens the gate, or
// null. `label` is what the gate is called in the log and the clue.
export const GATES = [
  { a: 0, b: 1, needs: null, label: 'the scree stair' },
  { a: 1, b: 2, needs: 'lamp', label: 'the dark mouth (needs a lamp)' },
  { a: 0, b: 3, needs: null, label: 'the river path' },
  { a: 3, b: 4, needs: null, label: 'the toll track' },
  { a: 1, b: 4, needs: null, label: 'the hollow cut' },
  { a: 4, b: 5, needs: 'pitons', label: 'the icewall (needs pitons)' },
  { a: 2, b: 5, needs: null, label: 'the cave exit' },
  { a: 3, b: 6, needs: null, label: 'the shrine path' },
  { a: 4, b: 7, needs: null, label: 'the wind stair' },
  { a: 6, b: 7, needs: 'rope', label: 'the scree cliff (needs a rope)' },
  { a: 7, b: 8, needs: 'cloak', label: 'the windgate (needs a cloak)' },
  { a: 5, b: 8, needs: null, label: 'the summit stair' },
];

// ------------------------------------------------------------------- gear
// Fourteen gear pieces. Weight is the game's central trade: every kilo in
// the pack is armor and answers, and also noise and scent. `hand` gear stays
// with you when the pack is dropped; everything else rides in the pack.
export const GEAR = {
  sword: { name: 'short sword', glyph: '/', kg: 1.2, hand: true, dmg: [4, 7], reach: 1, note: 'strike 4-7' },
  spear: { name: 'pass spear', glyph: '|', kg: 1.8, hand: true, dmg: [3, 6], reach: 2, note: 'strike 3-6, reach 2' },
  sling: { name: 'sling', glyph: 'y', kg: 0.4, hand: true, dmg: [2, 4], reach: 4, ranged: true, note: 'throw stones 2-4, range 4' },
  lamp: { name: 'storm lamp', glyph: '(', kg: 0.9, hand: true, note: 'light 6; douse to hide' },
  pitons: { name: 'ice pitons', glyph: 'i', kg: 1.5, note: 'opens the icewall' },
  rope: { name: 'climbing rope', glyph: '&', kg: 2.2, note: 'opens the scree cliff' },
  waders: { name: 'ford waders', glyph: 'u', kg: 1.6, note: 'cross deep water dry' },
  cloak: { name: 'wind cloak', glyph: ']', kg: 1.1, note: 'opens the windgate' },
  helm: { name: 'iron helm', glyph: '^', kg: 1.4, armor: 1, note: 'armor +1' },
  mail: { name: 'mail shirt', glyph: '[', kg: 4.6, armor: 2, note: 'armor +2' },
  salt: { name: 'salt pouch', glyph: '%', kg: 0.6, note: 'wraiths keep 3 tiles off' },
  bait: { name: 'bait meat', glyph: 'b', kg: 0.5, note: 'place: beasts follow it' },
  bell: { name: 'toll bell', glyph: 'o', kg: 0.7, note: 'throw: draws beasts to it' },
  potion: { name: 'red potion', glyph: '!', kg: 0.4, note: 'drink: +8 HP' },
  bread: { name: 'trail bread', glyph: 'e', kg: 0.2, note: 'eat: +3 HP' },
  stone: { name: 'throwing stone', glyph: '*', kg: 0.1, note: 'throw: 1-3 dmg, range 4' },
};
export const GEAR_IDS = Object.keys(GEAR);

// ----------------------------------------------------------------- beasts
// Six beast kinds, each with a different tactical answer. `intent` words are
// what the telegraph shows: the player always sees the next move coming.
export const BEASTS = {
  hound: {
    name: 'scree-hound', glyph: 'h', hp: 6, dmg: [2, 4], speed: 2, aggro: 5,
    answer: 'flank it (+2) or brace its lunge',
  },
  brute: {
    name: 'toll-brute', glyph: 'B', hp: 16, dmg: [4, 7], speed: 1, aggro: 4, frontArmor: true, slow: true,
    answer: 'flank the front armor, spear it, or outrun it light',
  },
  moth: {
    name: 'lantern-moth', glyph: 'm', hp: 4, dmg: [1, 2], speed: 1, aggro: 8, huntsLight: true,
    answer: 'douse the lamp and it loses you',
  },
  snake: {
    name: 'river-snake', glyph: 's', hp: 5, dmg: [2, 5], speed: 1, aggro: 3, waterOnly: true,
    answer: 'stay on the bank; sling it from dry ground',
  },
  wraith: {
    name: 'cairn-wraith', glyph: 'W', hp: 10, dmg: [3, 5], speed: 1, aggro: 99, phases: true, huntsCarrier: true,
    answer: 'salt keeps it off; drop the relic and it guards the relic',
  },
  beast: {
    name: 'the driven beast', glyph: 'V', hp: 22, dmg: [3, 6], speed: 1, aggro: 6,
    answer: 'wound it past fleeing, or bait it off its den',
  },
};

export const BEAST_NAMES = ['Old Scarback', 'Marrowjaw', 'Sister Scree', 'The Toll-Eater', 'Grey Veyra', 'Nine-Toes'];

// Corv is not a beast: he is the rival. He never kills; he steals dropped
// packs and stashes them in Toll Hollow, which is its own kind of danger.
export const CORV = { name: 'Corv the Toll-Thief', glyph: 'C', hp: 8, dmg: [1, 1], speed: 2 };

// ----------------------------------------------------------------- quests
export const QUESTS = {
  relic: {
    verb: 'Recover the relic',
    itemName: 'the Sun Relic',
    itemGlyph: '$',
    itemKg: 6,
    targetRegion: 8,
    turnText: 'Carry the Sun Relic back to the foot cairn in 1 Cairnfoot.',
  },
  curse: {
    verb: 'Break the curse',
    itemName: 'the curse-stone',
    itemGlyph: 'o',
    itemKg: 4,
    targetRegion: 6,
    turnText: 'Carry the curse-stone to the summit shrine in 9 Summit Cairn, then return to 1 Cairnfoot.',
  },
  beast: {
    verb: 'Drive out the beast',
    itemName: null,
    itemGlyph: null,
    itemKg: 0,
    targetRegion: 6,
    turnText: 'Drive the beast from its den, then return to 1 Cairnfoot and report.',
  },
};

// Warnings the true clue can carry. Each one is mechanically true.
export const CLUE_WARNINGS = [
  'Moths hunt lamplight — douse the lamp to pass them.',
  'A toll-brute shrugs off frontal blows — flank it or spear it.',
  'Hounds lunge where you stand — step off the marked tile.',
  'Snakes own the water — fight them from the bank.',
  'Corv steals dropped packs — count his turns before you drop yours.',
  'Salt keeps wraiths three tiles off — worth its weight on the way back.',
];

// Tiles. `pass` = can be entered at all; `water`/`ice`/`scree` carry the
// movement rules in rules.js; `sight` = blocks line of sight.
export const TILES = {
  '#': { name: 'rock', pass: false, sight: true },
  '.': { name: 'path', pass: true },
  ',': { name: 'grass', pass: true },
  ':': { name: 'scree', pass: true, scree: true },
  '~': { name: 'water', pass: true, water: true },
  '=': { name: 'ice', pass: true, ice: true },
  '^': { name: 'high ground', pass: true, high: true },
  '+': { name: 'gate', pass: true, gate: true },
  'X': { name: 'locked gate', pass: false, gate: true, locked: true },
  '*': { name: 'altar', pass: true, altar: true },
  '&': { name: 'cairn', pass: true, cairn: true },
  'R': { name: 'rubble', pass: false, sight: true, rubble: true },
  ' ': { name: 'void', pass: false, sight: true },
};

export const REGION_W = 46;
export const REGION_H = 19;
