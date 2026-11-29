import { idx, inCheck } from './games/chess/engine.js';
import type { Room, RoomManager } from './rooms.js';

/** Viewer projection (TD-08): hidden identities never leave the server. */
export function chessView(rm: RoomManager, room: Room, userId: string) {
  const c = room.chess!;
  const g = c.game;
  const memberOf = (id: string | null) => room.members.find((m) => m.userId === id);
  let players;
  if (c.status === 'waiting' && room.mode === 'online') {
    players = room.members.map((m) => ({ username: m.username, isAI: false, color: null, ready: c.ready.has(m.userId), connected: m.connected, left: false }));
  } else {
    players = (['red', 'black'] as const).map((color) => {
      const id = c.colors[color];
      const member = memberOf(id);
      return {
        username: id === 'ai' ? '电脑' : (member?.username ?? c.names[color]),
        isAI: id === 'ai',
        color,
        ready: id === 'ai' || (id ? c.ready.has(id) : false),
        connected: id === 'ai' ? true : (member?.connected ?? false),
        // the player left the room (FR-071), as opposed to being kept while disconnected (FR-073)
        left: id !== null && id !== 'ai' && !member,
      };
    });
  }
  const board = [];
  if (g) {
    for (let y = 0; y <= 9; y++)
      for (let x = 0; x <= 8; x++) {
        const p = g.board[idx(x, y)];
        if (p) board.push({ x, y, color: p.color, revealed: p.revealed, type: p.revealed ? p.type : null });
      }
  }
  const last = g?.moves[g.moves.length - 1];
  return {
    status: c.status,
    players,
    myColor: rm.colorOf(room, userId),
    turn: c.status === 'playing' && g ? g.turn : null,
    inCheck: g && c.status === 'playing' && inCheck(g.board, g.turn) ? g.turn : null,
    board,
    captured: g ? g.captured.map((x) => ({ ...x })) : [],
    lastMove: last ? { color: last.color, from: last.from, to: last.to, revealedType: last.revealedType, captured: last.captured } : null,
    moveCount: g ? g.moves.length : 0,
    drawOffer: c.drawOffer ? { by: c.drawOffer } : null,
    result: c.result
      ? { winner: c.result.winner, reason: c.result.reason, settled: c.result.settled, ratingChanges: c.result.ratingChanges }
      : null,
  };
}
