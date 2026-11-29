import { describe, expect, it } from 'vitest';
import { HAND_CAP, Table, act, computePots, leaveHand, newTable, options, startHand } from '../../src/server/games/poker/table.js';

function table(n: number): Table {
  const t = newTable();
  for (let i = 0; i < n; i++) t.seats[i] = { kind: 'human', id: `u${i}`, name: `p${i}`, botBalance: 0, leavingAfterHand: false };
  return t;
}
const sumDeltas = (t: Table) => t.hand!.result!.deltas.reduce((s, d) => s + d.delta, 0);

describe('texas hold\'em table (AC-13, AC-14)', () => {
  it('heads-up: button posts small blind and acts first preflop; deals two hole cards each', () => {
    const t = table(2);
    t.nextButton = 0;
    const h = startHand(t, [0, 1]);
    expect(h.players.map((p) => p.committedHand)).toEqual([10, 20]);
    expect(h.toAct).toBe(0);
    expect(h.players.every((p) => p.hole.length === 2)).toBe(true);
    act(h, 0, 'call');
    expect(h.toAct).toBe(1);
    expect(options(h, 1)!.canCheck).toBe(true);
    act(h, 1, 'check');
    expect(h.phase).toBe('flop');
    expect(h.board).toHaveLength(3);
    expect(h.toAct).toBe(1); // first after button postflop
  });

  it('three players: blinds left of button, UTG first; fold wins pot; deltas sum to zero', () => {
    const t = table(3);
    t.nextButton = 0;
    const h = startHand(t, [0, 1, 2]);
    expect(h.toAct).toBe(0); // seat after BB(2) is button(0) in 3-handed
    act(h, 0, 'raise', 60);
    act(h, 1, 'fold');
    act(h, 2, 'fold');
    expect(h.phase).toBe('complete');
    expect(h.result!.winners).toMatchObject([{ seat: 0, amount: 90 }]);
    expect(h.result!.showdown).toEqual([]);
    expect(sumDeltas(t)).toBe(0);
  });

  it('rejects illegal actions: out of turn, check facing a bet, too-small raise, above cap', () => {
    const t = table(2);
    t.nextButton = 0;
    const h = startHand(t, [0, 1]);
    expect(() => act(h, 1, 'call')).toThrow('还没轮到');
    expect(() => act(h, 0, 'check')).toThrow();
    expect(() => act(h, 0, 'raise', 30)).toThrow('最少加注到 40');
    expect(() => act(h, 0, 'raise', HAND_CAP + 1)).toThrow('最多加注到 1000');
    expect(options(h, 0)).toMatchObject({ callAmount: 10, minRaiseTo: 40, maxRaiseTo: 1000, remainingThisHand: 990 });
  });

  it('per-hand cap 1000: all-in at cap, run out to showdown, split pot on equal hands', () => {
    const t = table(2);
    t.nextButton = 0;
    // deal order from seat after button: 1,0,1,0 then board
    t.nextDeck = ['2c', '3d', '7h', '8s', 'As', 'Ks', 'Qs', 'Js', 'Ts'];
    const h = startHand(t, [0, 1]);
    act(h, 0, 'allin');
    expect(h.players[0].committedHand).toBe(1000);
    act(h, 1, 'call');
    expect(h.phase).toBe('complete');
    expect(h.board).toEqual(['As', 'Ks', 'Qs', 'Js', 'Ts']);
    expect(h.result!.winners.map((w) => w.amount)).toEqual([1000, 1000]);
    expect(h.result!.showdown).toHaveLength(2);
    expect(sumDeltas(t)).toBe(0);
  });

  it('showdown awards the pot to the best hand', () => {
    const t = table(2);
    t.nextButton = 0;
    t.nextDeck = ['Ah', '2d', 'Ad', '7s', 'Ac', '9c', 'Kd', '4h', '3s'];
    const h = startHand(t, [0, 1]);
    act(h, 0, 'call');
    act(h, 1, 'check');
    for (let i = 0; i < 3; i++) {
      act(h, 1, 'check');
      act(h, 0, 'check');
    }
    expect(h.phase).toBe('complete');
    expect(h.result!.winners).toMatchObject([{ seat: 1, amount: 40, handRank: 'three-of-a-kind' }]);
    expect(h.result!.deltas.find((d) => d.seat === 0)!.delta).toBe(-20);
  });

  it('side pots when a player has less to commit; player leaving mid-hand folds and still loses committed chips', () => {
    const t = table(3);
    t.nextButton = 0;
    const h = startHand(t, [0, 1, 2]);
    act(h, 0, 'raise', 100);
    leaveHand(h, 1); // SB leaves: forfeits 10
    act(h, 2, 'call');
    expect(h.phase).toBe('flop');
    const pots = computePots(h);
    expect(pots).toEqual([{ amount: 210, eligibleSeats: [0, 2] }]);
    // simulate unequal stacks: player 0 already committed more in a fake scenario
    h.players[0].committedHand = 1000;
    h.players[2].committedHand = 400;
    h.players[2].allIn = true;
    const p2 = computePots(h);
    expect(p2).toEqual([
      { amount: 810, eligibleSeats: [0, 2] },
      { amount: 600, eligibleSeats: [0] },
    ]);
  });

  it('button moves clockwise to the next participant', () => {
    const t = table(3);
    t.nextButton = 2;
    let h = startHand(t, [0, 1, 2]);
    act(h, h.toAct!, 'fold');
    act(h, h.toAct!, 'fold');
    h = startHand(t, [0, 1, 2]);
    expect(h.button).toBe(0);
  });
});
