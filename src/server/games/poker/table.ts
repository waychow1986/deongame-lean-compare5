import { randomInt } from 'node:crypto';
import { Card, HandRank, compareScore, evaluate, shuffledDeck } from './cards.js';

export const SMALL_BLIND = 10;
export const BIG_BLIND = 20;
export const HAND_CAP = 1000;

export type Phase = 'preflop' | 'flop' | 'turn' | 'river' | 'complete';
export type ActionType = 'fold' | 'check' | 'call' | 'raise' | 'allin';

export interface SeatOccupant {
  kind: 'human' | 'bot';
  id: string; // userId or bot id
  name: string;
  /** bots only: running result since joining the room (FR-067) */
  botBalance: number;
  leavingAfterHand: boolean;
}

export interface HandPlayer {
  seat: number;
  id: string;
  kind: 'human' | 'bot';
  name: string;
  hole: [Card, Card];
  folded: boolean;
  allIn: boolean;
  left: boolean;
  committedHand: number;
  committedStreet: number;
  acted: boolean;
  canRaise: boolean;
}

export interface HandResult {
  handNumber: number;
  winners: { seat: number; id: string; name: string; amount: number; handRank: HandRank | null }[];
  showdown: { seat: number; name: string; holeCards: [Card, Card]; handRank: HandRank; bestFive: Card[] }[];
  deltas: { seat: number | null; id: string; name: string; kind: 'human' | 'bot'; delta: number }[];
}

export interface Hand {
  number: number;
  phase: Phase;
  button: number;
  deck: Card[];
  deckPos: number;
  players: HandPlayer[]; // in seat order
  board: Card[];
  toAct: number | null;
  currentBet: number;
  lastRaiseSize: number;
  result: HandResult | null;
}

export interface Table {
  seats: (SeatOccupant | null)[];
  button: number | null;
  handNumber: number;
  hand: Hand | null;
  nextDeck: Card[] | null;
  nextButton: number | null;
}

export const newTable = (): Table => ({ seats: new Array(9).fill(null), button: null, handNumber: 0, hand: null, nextDeck: null, nextButton: null });

export class PokerError extends Error {}

/** Next seat index after `from` (clockwise, wrapping) that satisfies pred. */
function nextSeat(from: number, pred: (s: number) => boolean): number | null {
  for (let i = 1; i <= 9; i++) {
    const s = (from + i) % 9;
    if (pred(s)) return s;
  }
  return null;
}

export function player(h: Hand, seat: number) {
  return h.players.find((p) => p.seat === seat);
}

/** Starts a hand with the given participant seats (≥ 2). */
export function startHand(t: Table, participants: number[], rand: (n: number) => number = (n) => randomInt(n)): Hand {
  if (participants.length < 2) throw new PokerError('至少需要 2 名玩家');
  const isP = (s: number) => participants.includes(s);
  let button: number;
  if (t.nextButton !== null && isP(t.nextButton)) button = t.nextButton;
  else if (t.button === null) button = participants[rand(participants.length)];
  else button = nextSeat(t.button, isP)!;
  t.nextButton = null;
  t.button = button;
  t.handNumber++;
  const deck = shuffledDeck(t.nextDeck ?? [], rand);
  t.nextDeck = null;
  const order: number[] = [];
  let s = button;
  for (let i = 0; i < participants.length; i++) {
    s = nextSeat(s, isP)!;
    order.push(s);
  }
  const holes = new Map<number, Card[]>();
  let pos = 0;
  for (let round = 0; round < 2; round++)
    for (const seat of order) {
      holes.set(seat, [...(holes.get(seat) ?? []), deck[pos++]]);
    }
  const h: Hand = {
    number: t.handNumber,
    phase: 'preflop',
    button,
    deck,
    deckPos: pos,
    players: [...participants].sort((a, b) => a - b).map((seat) => {
      const o = t.seats[seat]!;
      return {
        seat, id: o.id, kind: o.kind, name: o.name, hole: holes.get(seat) as [Card, Card],
        folded: false, allIn: false, left: false, committedHand: 0, committedStreet: 0, acted: false, canRaise: true,
      };
    }),
    board: [],
    toAct: null,
    currentBet: BIG_BLIND,
    lastRaiseSize: BIG_BLIND,
    result: null,
  };
  const headsUp = participants.length === 2;
  const sb = headsUp ? button : nextSeat(button, isP)!;
  const bb = nextSeat(sb, isP)!;
  post(player(h, sb)!, SMALL_BLIND);
  post(player(h, bb)!, BIG_BLIND);
  h.toAct = nextSeat(bb, (x) => isP(x) && canAct(player(h, x)!));
  t.hand = h;
  maybeAdvance(h);
  return h;
}

function post(p: HandPlayer, amount: number) {
  const a = Math.min(amount, HAND_CAP - p.committedHand);
  p.committedHand += a;
  p.committedStreet += a;
  if (p.committedHand >= HAND_CAP) p.allIn = true;
}

const canAct = (p: HandPlayer) => !p.folded && !p.allIn;
const live = (h: Hand) => h.players.filter((p) => !p.folded);

export interface Options {
  canFold: boolean;
  canCheck: boolean;
  callAmount: number;
  minRaiseTo: number | null;
  maxRaiseTo: number;
  remainingThisHand: number;
}

export function options(h: Hand, seat: number): Options | null {
  if (h.phase === 'complete' || h.toAct !== seat) return null;
  const p = player(h, seat)!;
  const remaining = HAND_CAP - p.committedHand;
  const maxRaiseTo = p.committedStreet + remaining;
  const callAmount = Math.min(h.currentBet - p.committedStreet, remaining);
  let minRaiseTo: number | null = h.currentBet === 0 ? BIG_BLIND : h.currentBet + h.lastRaiseSize;
  if (!p.canRaise || maxRaiseTo <= h.currentBet) minRaiseTo = null;
  else if (minRaiseTo > maxRaiseTo) minRaiseTo = maxRaiseTo; // only an all-in raise is possible
  return { canFold: true, canCheck: h.currentBet === p.committedStreet, callAmount, minRaiseTo, maxRaiseTo, remainingThisHand: remaining };
}

export function act(h: Hand, seat: number, type: ActionType, amount?: number) {
  if (h.phase === 'complete') throw new PokerError('本手已结束');
  if (h.toAct !== seat) throw new PokerError('还没轮到你行动');
  const p = player(h, seat)!;
  const o = options(h, seat)!;
  switch (type) {
    case 'fold':
      p.folded = true;
      break;
    case 'check':
      if (!o.canCheck) throw new PokerError('当前需要跟注，不能过牌');
      break;
    case 'call':
      if (o.canCheck) throw new PokerError('当前无需跟注，请选择过牌');
      put(p, o.callAmount);
      break;
    case 'allin':
      raiseTo(h, p, o.maxRaiseTo);
      break;
    case 'raise': {
      if (amount === undefined || !Number.isInteger(amount)) throw new PokerError('请输入加注数额');
      if (o.minRaiseTo === null) throw new PokerError('当前不能加注');
      if (amount > o.maxRaiseTo) throw new PokerError(`超过本手可投入额，最多加注到 ${o.maxRaiseTo}`);
      if (amount < o.minRaiseTo) throw new PokerError(`加注额不足，最少加注到 ${o.minRaiseTo}`);
      raiseTo(h, p, amount);
      break;
    }
    default:
      throw new PokerError('未知的行动');
  }
  p.acted = true;
  p.canRaise = false;
  advanceTurn(h, seat);
}

function put(p: HandPlayer, amount: number) {
  p.committedHand += amount;
  p.committedStreet += amount;
  if (p.committedHand >= HAND_CAP) p.allIn = true;
}

function raiseTo(h: Hand, p: HandPlayer, target: number) {
  const add = target - p.committedStreet;
  put(p, add);
  if (p.committedStreet > h.currentBet) {
    const inc = p.committedStreet - h.currentBet;
    const full = inc >= h.lastRaiseSize;
    if (full) h.lastRaiseSize = inc;
    h.currentBet = p.committedStreet;
    for (const q of h.players) {
      if (q === p || !canAct(q)) continue;
      q.acted = false;
      if (full) q.canRaise = true;
    }
  }
}

/** Remove a player who left the room mid-hand: treated as a fold (FR-072). */
export function leaveHand(h: Hand, seat: number) {
  const p = player(h, seat);
  if (!p || h.phase === 'complete') return;
  p.left = true;
  if (!p.folded) {
    p.folded = true;
    if (h.toAct === seat) advanceTurn(h, seat);
    else maybeAdvance(h);
  }
}

function roundDone(h: Hand) {
  return h.players.every((p) => !canAct(p) || (p.acted && p.committedStreet === h.currentBet));
}

function advanceTurn(h: Hand, from: number) {
  if (maybeAdvance(h)) return;
  h.toAct = nextSeat(from, (s) => {
    const p = player(h, s);
    return !!p && canAct(p) && !(p.acted && p.committedStreet === h.currentBet);
  });
}

/** Moves to next street / showdown when appropriate. Returns true if the turn was reassigned. */
function maybeAdvance(h: Hand): boolean {
  if (live(h).length === 1) {
    finish(h);
    return true;
  }
  if (!roundDone(h)) return false;
  const actors = h.players.filter(canAct);
  const runOut = actors.length <= 1;
  while (true) {
    if (h.phase === 'river') {
      finish(h);
      return true;
    }
    nextStreet(h);
    if (!runOut) break;
  }
  h.toAct = nextSeat(h.button, (s) => {
    const p = player(h, s);
    return !!p && canAct(p);
  });
  return true;
}

function nextStreet(h: Hand) {
  const n = h.phase === 'preflop' ? 3 : 1;
  for (let i = 0; i < n; i++) h.board.push(h.deck[h.deckPos++]);
  h.phase = h.phase === 'preflop' ? 'flop' : h.phase === 'flop' ? 'turn' : 'river';
  h.currentBet = 0;
  h.lastRaiseSize = BIG_BLIND;
  for (const p of h.players) {
    p.committedStreet = 0;
    p.acted = false;
    p.canRaise = true;
  }
}

export function computePots(h: Hand): { amount: number; eligibleSeats: number[] }[] {
  const contenders = live(h);
  // pots are only split at the levels where a contender is all-in (main pot / side pots)
  const levels = [...new Set(contenders.filter((p) => p.allIn).map((p) => p.committedHand))].sort((a, b) => a - b);
  const pots: { amount: number; eligibleSeats: number[] }[] = [];
  let prev = 0;
  for (const L of levels) {
    let amount = 0;
    for (const p of h.players) amount += Math.max(0, Math.min(p.committedHand, L) - prev);
    const eligibleSeats = contenders.filter((p) => p.committedHand >= L).map((p) => p.seat);
    if (amount > 0) pots.push({ amount, eligibleSeats });
    prev = L;
  }
  const extra = h.players.reduce((s, p) => s + Math.max(0, p.committedHand - prev), 0);
  if (extra > 0) {
    const eligibleSeats = contenders.filter((p) => p.committedHand > prev).map((p) => p.seat);
    if (eligibleSeats.length) pots.push({ amount: extra, eligibleSeats });
    else pots[pots.length - 1].amount += extra;
  }
  return pots;
}

function finish(h: Hand) {
  h.toAct = null;
  const contenders = live(h);
  const showdown = contenders.length > 1;
  if (showdown) while (h.board.length < 5) h.board.push(h.deck[h.deckPos++]);
  const evals = new Map(contenders.map((p) => [p.seat, showdown ? evaluate([...p.hole, ...h.board]) : null]));
  const won = new Map<number, number>();
  // order for odd chips: clockwise starting left of the button (H-19)
  const clockwise = (seats: number[]) => [...seats].sort((a, b) => ((a - h.button + 8) % 9) - ((b - h.button + 8) % 9));
  for (const pot of computePots(h)) {
    let winners = pot.eligibleSeats;
    if (showdown) {
      let best: number[] | null = null;
      for (const s of pot.eligibleSeats) {
        const sc = evals.get(s)!.score;
        if (!best || compareScore(sc, best) > 0) {
          best = sc;
          winners = [s];
        } else if (compareScore(sc, best) === 0) winners.push(s);
      }
    }
    winners = clockwise(winners);
    const share = Math.floor(pot.amount / winners.length);
    let rem = pot.amount - share * winners.length;
    for (const s of winners) {
      won.set(s, (won.get(s) ?? 0) + share + (rem > 0 ? 1 : 0));
      if (rem > 0) rem--;
    }
  }
  h.phase = 'complete';
  h.result = {
    handNumber: h.number,
    winners: [...won.entries()].map(([seat, amount]) => {
      const p = player(h, seat)!;
      return { seat, id: p.id, name: p.name, amount, handRank: evals.get(seat)?.rank ?? null };
    }),
    showdown: showdown
      ? contenders.map((p) => ({ seat: p.seat, name: p.name, holeCards: p.hole, handRank: evals.get(p.seat)!.rank, bestFive: evals.get(p.seat)!.best }))
      : [],
    deltas: h.players.map((p) => ({ seat: p.left ? null : p.seat, id: p.id, name: p.name, kind: p.kind, delta: (won.get(p.seat) ?? 0) - p.committedHand })),
  };
}
