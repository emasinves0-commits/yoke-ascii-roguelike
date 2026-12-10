// rng.js — seeded randomness for YOKE. One seed builds one whole pass:
// the same seed always lays out the same nine regions, quest, clue and gear,
// so a run can be replayed, shared and screenshotted deterministically.

/** Hash any seed text ("VEYRA-7", "12345") into a 32-bit integer. */
export function hashSeed(text) {
  const s = String(text ?? 'VEYRA-7');
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

/** mulberry32: a small, fast, well-distributed 32-bit PRNG. */
export function makeRng(seedText) {
  let a = hashSeed(seedText);
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  return {
    next,
    /** Integer in [lo, hi], inclusive. */
    int(lo, hi) {
      return lo + Math.floor(next() * (hi - lo + 1));
    },
    /** True with probability p. */
    chance(p) {
      return next() < p;
    },
    /** One element of arr. */
    pick(arr) {
      return arr[Math.floor(next() * arr.length)];
    },
    /** Shuffled copy of arr (Fisher-Yates); the input is left alone. */
    shuffled(arr) {
      const out = arr.slice();
      for (let i = out.length - 1; i > 0; i--) {
        const j = Math.floor(next() * (i + 1));
        [out[i], out[j]] = [out[j], out[i]];
      }
      return out;
    },
    /** Damage roll in [lo, hi]. */
    roll(lo, hi) {
      return lo + Math.floor(next() * (hi - lo + 1));
    },
  };
}

/** A short human seed like "VEYRA-4821" for the title screen's new-run button. */
export function randomSeedText(rng) {
  const words = ['VEYRA', 'CAIRN', 'SCREE', 'SUMMIT', 'TOLL', 'WINDGAP', 'LANTERN', 'FORD'];
  return `${rng.pick(words)}-${rng.int(1000, 9999)}`;
}
