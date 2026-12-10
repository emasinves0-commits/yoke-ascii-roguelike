# YOKE — the pack that shields you wakes the pass

An original ASCII roguelike for the [make.fun bounty "When the Mountain Calls: The ASCII Roguelike"](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890): every kilo of gear buys armor and sells stealth across 9 regions, 14 gear pieces, 6 beast kinds, 3 quests.

One adventurer `@` crosses the seeded Veyra Pass — nine connected regions, keyboard turns, one quest per seed (recover the Sun Relic, break the curse, or drive out the beast), a true clue kept by Warden Sella, and a pass that changes behind you on the way back: avalanche, risen river, harder beasts. Death ends the run.

The pack is the choice. Gear opens the gates — lamp for the dark mouth, pitons for the icewall, rope for the scree cliff, cloak for the windgate, waders for the deep ford — and armor saves you. But weight is noise and scent: a heavy pack wakes the pass. Every beast telegraphs its next move, so an ordinary encounter is a real decision: step off the red strike tile, flank the facing (+2), brace to halve the blow and charge a knockback, throw a stone or a toll bell, douse the lamp to lose the moths — or drop the pack to sprint light and quiet while Corv the Toll-Thief counts five turns to steal it.

## Play

```sh
node serve.ts            # serves game/ on http://localhost:8080
```

Desktop browser, keyboard turns: WASD / arrows / vi-keys move (bump = strike), `F` strike, `B` brace, `.` wait, `G` take, `Shift+D` drop pack, `T` throw stone, `Y` throw bell, `I` lamp, `R` potion, `E` bread, `P` bait, `V` weapon, `X` examine, `?` help. Seeds replay whole passes: `?seed=VEYRA-7`.

## Hand-in

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts   # copies game/ + screenshots/, writes dossier.json
```

Node 22+, standard library only; `main.ts` also runs under bun. The four screenshots are real renders of the game's own code, staged by `?shot=start|cover|return|end` scenes that play the real rules forward with the quest-aware autopilot in `game/src/autopilot.js` (seed `LANTERN-606`).

## Source layout

- `game/src/rng.js` — seeded PRNG; one seed builds one whole pass
- `game/src/data.js` — the 9 regions, 14 gear pieces, 6 beast kinds, 3 quests
- `game/src/worldgen.js` — pass generation: gates, solvable gear chain, true clue, return plan
- `game/src/state.js` — run state: pack weight, noise, armor, score, outcome ledger
- `game/src/actors.js` — beast intents: telegraphs, aggro, salt, bait and bell lures
- `game/src/rules.js` — the turn engine: flank, brace, knockback, ice, scree, Corv, the changed pass
- `game/src/render.js` — canvas: ASCII map, encounter panel, quest/clue/gear HUD, ledgers
- `game/src/input.js` — keyboard turns
- `game/src/autopilot.js` — quest-aware player for screenshot scenes and balance tests
- `game/src/shots.js` — the four screenshot scenes
- `game/src/main.js` — boot and turn loop
- `tools/sim.mjs` — headless balance harness (autopilot across seeds)

Art: original ASCII drawn in code — no external art packs. Code: vanilla JS, no libraries. An original roguelike, not a fork or port of an existing one.

[![make.fun](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![rank](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/emasinves0-commits/yoke-ascii-roguelike/rank.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
[![reward](https://make.fun/badge/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890/emasinves0-commits/yoke-ascii-roguelike/reward.svg)](https://make.fun/bounty/u-quiet-falcon-97-8854-when-the-mountain-calls-the-360c3890)
