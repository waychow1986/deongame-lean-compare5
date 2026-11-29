import { idx, inCheck } from './games/chess/engine.js';
import type { Room, RoomManager } from './rooms.js';

/** Viewer projection (TD-08): hidden identities never leave the server. */
export function chessView(rm: RoomManager, room: Room, userId: string) {
  const c = room.chess!;
  const g = c.game;
  const nameOf = (id: string | null) => (id === 'ai' ? '电脑' : (room.members.find((m) => m.userId === id)?.username ?? null));
  const memberOf = (id: string | null) => room.members.find((m) => m.userId === id);
  let players;
  if (c.status === 'waiting' && room.mode === 'online') {
    players = room.members.map((m) => ({ username: m.username, isAI: false, color: null, ready: c.ready.has(m.userId), connected: m.connected }));
  } else {
    players = (['red', 'black'] as const).map((color) => {
      const id = c.colors[color];
      return {
        username: nameOf(id),
        isAI: id === 'ai',
        color,
        ready: id === 'ai' || (id ? c.ready.has(id) : false),
        connected: id === 'ai' ? true : (memberOf(id)?.connected ?? false),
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
