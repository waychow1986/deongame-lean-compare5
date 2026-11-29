/** Status tags shown next to a player's name (pure, so the rules are unit-testable). */

export interface ChessPlayerStatus {
  connected: boolean;
  left?: boolean;
}

/** Chess player bar: "已离开" for a player who left the room; "已断线" only for a player kept in the game while disconnected. */
export function chessPlayerTag(p: ChessPlayerStatus): string | null {
  if (p.left) return '已离开';
  return !p.connected ? '已断线' : null;
}

export interface PokerSeatStatus {
  kind: 'human' | 'bot';
  connected: boolean;
  inHand: boolean;
  leavingAfterHand: boolean;
}

/**
 * Poker seat: "下一手加入" for an occupant sitting out the current hand who will be dealt the next one.
 * A disconnected human is not dealt in until they return (FR-075), so they get no such tag.
 */
export function joinsNextHand(occ: PokerSeatStatus, betting: boolean): boolean {
  return !occ.inHand && betting && !occ.leavingAfterHand && occ.connected;
}
