import { describe, expect, it } from 'vitest';
import { chessPlayerTag, joinsNextHand } from '../../src/web/seat-status.js';

// Repro for G3 TS-53 / TS-56(e): seat/player tags must match the real state.
describe('chess player tag', () => {
  it('a player who left the room is shown as left, not disconnected (TS-53)', () => {
    expect(chessPlayerTag({ connected: false, left: true })).toBe('已离开');
  });
  it('a disconnected player kept in the game is shown as disconnected', () => {
    expect(chessPlayerTag({ connected: false, left: false })).toBe('已断线');
  });
  it('a connected player has no tag', () => {
    expect(chessPlayerTag({ connected: true, left: false })).toBeNull();
  });
});

describe('poker "next hand" tag', () => {
  const base = { kind: 'human' as const, connected: true, inHand: false, leavingAfterHand: false };
  it('a disconnected human sitting out is not told they join the next hand (TS-56 e)', () => {
    expect(joinsNextHand({ ...base, connected: false }, true)).toBe(false);
  });
  it('a connected human or bot seated mid-hand joins the next hand', () => {
    expect(joinsNextHand(base, true)).toBe(true);
    expect(joinsNextHand({ ...base, kind: 'bot' }, true)).toBe(true);
  });
  it('no tag when no hand is in progress, for players in the hand, or for bots leaving after the hand', () => {
    expect(joinsNextHand(base, false)).toBe(false);
    expect(joinsNextHand({ ...base, inHand: true }, true)).toBe(false);
    expect(joinsNextHand({ ...base, kind: 'bot', leavingAfterHand: true }, true)).toBe(false);
  });
});
