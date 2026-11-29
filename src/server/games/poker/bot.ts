import { evaluate, RANKS } from './cards.js';
import { ActionType, Hand, options, player } from './table.js';

/**
 * Deterministic simple bot (TD-12). Reads only its own hole cards and the public board.
 * Raises by the minimum at most once per street with a strong hand; otherwise check,
 * cheap call (≤ 10% of what it may still commit this hand) or fold.
 */
export function botDecision(h: Hand, seat: number, raisedStreets: Set<string>): { type: ActionType; amount?: number } {
  const o = options(h, seat)!;
  const p = player(h, seat)!;
  const key = `${h.phase}:${seat}`;
  const rv = (c: string) => RANKS.indexOf(c[0]) + 2;
  let strong: boolean;
  if (h.phase === 'preflop') strong = p.hole[0][0] === p.hole[1][0] || (rv(p.hole[0]) >= 10 && rv(p.hole[1]) >= 10);
  else strong = evaluate([...p.hole, ...h.board]).score[0] >= 2;
  if (strong && o.minRaiseTo !== null && !raisedStreets.has(key)) {
    raisedStreets.add(key);
    return o.minRaiseTo >= o.maxRaiseTo ? { type: 'allin' } : { type: 'raise', amount: o.minRaiseTo };
  }
  if (o.canCheck) return { type: 'check' };
  if (strong || o.callAmount <= o.remainingThisHand * 0.1) return o.callAmount >= o.remainingThisHand ? { type: 'allin' } : { type: 'call' };
  return { type: 'fold' };
}
