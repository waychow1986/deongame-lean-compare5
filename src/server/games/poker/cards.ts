import { randomInt } from 'node:crypto';

export type Card = string; // e.g. "As", "Td"
export const RANKS = '23456789TJQKA';
export const SUITS = 'shdc';
export type HandRank =
  | 'straight-flush'
  | 'four-of-a-kind'
  | 'full-house'
  | 'flush'
  | 'straight'
  | 'three-of-a-kind'
  | 'two-pair'
  | 'one-pair'
  | 'high-card';
const CATEGORY: HandRank[] = ['high-card', 'one-pair', 'two-pair', 'three-of-a-kind', 'straight', 'flush', 'full-house', 'four-of-a-kind', 'straight-flush'];

export const fullDeck = (): Card[] => [...RANKS].flatMap((r) => [...SUITS].map((s) => r + s));
export const isCard = (c: unknown): c is Card => typeof c === 'string' && c.length === 2 && RANKS.includes(c[0]) && SUITS.includes(c[1]);

export function shuffledDeck(prefix: Card[] = [], rand: (n: number) => number = (n) => randomInt(n)): Card[] {
  const rest = fullDeck().filter((c) => !prefix.includes(c));
  for (let i = rest.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return [...prefix, ...rest];
}

const rv = (c: Card) => RANKS.indexOf(c[0]) + 2;

export interface Evaluated {
  score: number[]; // [category, ...tiebreakers]
  rank: HandRank;
  best: Card[];
}

function eval5(cards: Card[]): number[] {
  const vals = cards.map(rv).sort((a, b) => b - a);
  const flush = cards.every((c) => c[1] === cards[0][1]);
  const uniq = [...new Set(vals)];
  let straightHigh = 0;
  if (uniq.length === 5) {
    if (vals[0] - vals[4] === 4) straightHigh = vals[0];
    else if (vals[0] === 14 && vals[1] === 5) straightHigh = 5; // wheel A-2-3-4-5
  }
  const counts = new Map<number, number>();
  vals.forEach((v) => counts.set(v, (counts.get(v) ?? 0) + 1));
  const groups = [...counts.entries()].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const byGroup = groups.map((g) => g[0]);
  if (straightHigh && flush) return [8, straightHigh];
  if (groups[0][1] === 4) return [7, ...byGroup];
  if (groups[0][1] === 3 && groups[1][1] === 2) return [6, ...byGroup];
  if (flush) return [5, ...vals];
  if (straightHigh) return [4, straightHigh];
  if (groups[0][1] === 3) return [3, ...byGroup];
  if (groups[0][1] === 2 && groups[1][1] === 2) return [2, ...byGroup];
  if (groups[0][1] === 2) return [1, ...byGroup];
  return [0, ...vals];
}

export function compareScore(a: number[], b: number[]): number {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] ?? 0) - (b[i] ?? 0);
    if (d !== 0) return d;
  }
  return 0;
}

/** Best five of 5–7 cards (21 combinations for 7). */
export function evaluate(cards: Card[]): Evaluated {
  let best: { score: number[]; five: Card[] } | null = null;
  const n = cards.length;
  for (let a = 0; a < n; a++)
    for (let b = a + 1; b < n; b++)
      for (let c = b + 1; c < n; c++)
        for (let d = c + 1; d < n; d++)
          for (let e = d + 1; e < n; e++) {
            const five = [cards[a], cards[b], cards[c], cards[d], cards[e]];
            const score = eval5(five);
            if (!best || compareScore(score, best.score) > 0) best = { score, five };
          }
  return { score: best!.score, rank: CATEGORY[best!.score[0]], best: best!.five };
}
