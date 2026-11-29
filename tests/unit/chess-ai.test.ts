import { describe, expect, it } from 'vitest';
import { chooseMove } from '../../src/server/games/chess/ai.js';
import { makeMove, newGame } from '../../src/server/games/chess/engine.js';

describe('computer opponent (AC-10)', () => {
  it('only plays legal moves and games reach a result', () => {
    let finished = 0;
    for (let n = 0; n < 5; n++) {
      const g = newGame();
      for (let i = 0; i < 600 && !g.result; i++) {
        const m = chooseMove(g.board, g.turn);
        expect(m).not.toBeNull();
        const r = makeMove(g, g.turn, m!.from, m!.to);
        expect(r.ok).toBe(true);
      }
      if (g.result) finished++;
    }
    expect(finished).toBeGreaterThan(0);
  });
});
