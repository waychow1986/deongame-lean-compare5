import { randomInt } from 'node:crypto';
import { Board, Color, Pos, allLegalMoves, idx, inCheck, other } from './engine.js';

const VALUE: Record<string, number> = { king: 100, chariot: 9, cannon: 4.5, horse: 4, elephant: 2, advisor: 2, soldier: 1 };

/**
 * Simple single-level computer opponent (TD-11). Uses only public information:
 * hidden pieces move by their opening-square type and are valued at 3,
 * regardless of their (server-side) identity.
 */
export function chooseMove(board: Board, color: Color, rand: (n: number) => number = (n) => randomInt(n)): { from: Pos; to: Pos } | null {
  const moves = allLegalMoves(board, color);
  if (moves.length === 0) return null;
  let best: { from: Pos; to: Pos }[] = [];
  let bestScore = -Infinity;
  for (const m of moves) {
    const target = board[idx(m.to.x, m.to.y)];
    let score = 0;
    if (target) score = 10 + (target.revealed ? VALUE[target.type] : 3);
    else {
      const nb = board.slice();
      nb[idx(m.to.x, m.to.y)] = nb[idx(m.from.x, m.from.y)];
      nb[idx(m.from.x, m.from.y)] = null;
      if (inCheck(nb, other(color))) score = 5;
    }
    if (score > bestScore) {
      bestScore = score;
      best = [m];
    } else if (score === bestScore) best.push(m);
  }
  return best[rand(best.length)];
}
