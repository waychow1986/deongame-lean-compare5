import { describe, expect, it } from 'vitest';
import {
  Board, Color, PieceType, allLegalMoves, idx, inCheck, makeMove, newBoard, newGame, originType, setPosition,
} from '../../src/server/games/chess/engine.js';

type P = { x: number; y: number; color: Color; type: PieceType; revealed?: boolean };
function board(pieces: P[]): Board {
  const b: Board = new Array(90).fill(null);
  for (const p of pieces) b[idx(p.x, p.y)] = { color: p.color, type: p.type, revealed: p.revealed ?? true };
  return b;
}
const kings: P[] = [
  { x: 4, y: 0, color: 'red', type: 'king' },
  { x: 3, y: 9, color: 'black', type: 'king' },
];

describe('opening (AC-4, AC-5)', () => {
  it('kings face up at standard squares, 30 face-down pieces on the other opening squares', () => {
    const b = newBoard();
    expect(b[idx(4, 0)]).toEqual({ color: 'red', type: 'king', revealed: true });
    expect(b[idx(4, 9)]).toEqual({ color: 'black', type: 'king', revealed: true });
    let hidden = 0;
    for (let y = 0; y <= 9; y++)
      for (let x = 0; x <= 8; x++) {
        const p = b[idx(x, y)];
        const red = originType(x, y, 'red'), black = originType(x, y, 'black');
        if (!p) {
          expect(red ?? black).toBeNull();
          continue;
        }
        expect(p.color === 'red' ? red : black).not.toBeNull();
        if (p.type !== 'king') {
          expect(p.revealed).toBe(false);
          hidden++;
        }
      }
    expect(hidden).toBe(30);
  });
  it('each side shuffles exactly its own 15 non-king pieces', () => {
    const b = newBoard();
    for (const c of ['red', 'black'] as Color[]) {
      const counts: Record<string, number> = {};
      b.forEach((p) => p && p.color === c && p.type !== 'king' && (counts[p.type] = (counts[p.type] ?? 0) + 1));
      expect(counts).toEqual({ chariot: 2, horse: 2, elephant: 2, advisor: 2, cannon: 2, soldier: 5 });
    }
  });
  it('identity at the same square varies over 20 games', () => {
    const types = new Set<string>();
    for (let i = 0; i < 20; i++) types.add(newBoard()[idx(1, 0)]!.type);
    expect(types.size).toBeGreaterThan(1);
  });
});

describe('hidden piece first move (AC-6, AC-7)', () => {
  it('piece on horse square moves like a horse, honours horse-leg block, then reveals', () => {
    const g = newGame(board([...kings, { x: 1, y: 0, color: 'red', type: 'chariot', revealed: false }, { x: 6, y: 9, color: 'black', type: 'soldier' }]));
    expect(makeMove(g, 'red', { x: 1, y: 0 }, { x: 1, y: 5 }).ok).toBe(false);
    expect(g.board[idx(1, 0)]?.revealed).toBe(false);
    const r = makeMove(g, 'red', { x: 1, y: 0 }, { x: 2, y: 2 });
    expect(r.ok && r.move.revealedType).toBe('chariot');
    expect(g.board[idx(2, 2)]).toEqual({ color: 'red', type: 'chariot', revealed: true });
    makeMove(g, 'black', { x: 6, y: 9 }, { x: 6, y: 8 });
    // now moves as chariot
    expect(makeMove(g, 'red', { x: 2, y: 2 }, { x: 2, y: 7 }).ok).toBe(true);
  });
  it('blocked horse leg rejects the move', () => {
    const g = newGame(board([...kings, { x: 1, y: 0, color: 'red', type: 'horse', revealed: false }, { x: 1, y: 1, color: 'red', type: 'soldier' }]));
    const r = makeMove(g, 'red', { x: 1, y: 0 }, { x: 2, y: 2 });
    expect(r.ok).toBe(false);
  });
  it('cannon square: slides, captures only over a screen', () => {
    const b = board([...kings,
      { x: 1, y: 2, color: 'red', type: 'soldier', revealed: false },
      { x: 1, y: 5, color: 'black', type: 'horse' },
      { x: 1, y: 7, color: 'black', type: 'chariot' }]);
    const g = newGame(b);
    expect(makeMove(g, 'red', { x: 1, y: 2 }, { x: 1, y: 5 }).ok).toBe(false);
    const r = makeMove(g, 'red', { x: 1, y: 2 }, { x: 1, y: 7 });
    expect(r.ok).toBe(true);
    if (r.ok) expect(r.move.captured).toEqual({ color: 'black', type: 'chariot' });
  });
  it('hidden elephant-square piece cannot cross the river; hidden soldier only forward', () => {
    const g = newGame(board([...kings,
      { x: 2, y: 0, color: 'red', type: 'chariot', revealed: false },
      { x: 0, y: 3, color: 'red', type: 'chariot', revealed: false }]));
    expect(makeMove(g, 'red', { x: 2, y: 0 }, { x: 2, y: 5 }).ok).toBe(false);
    expect(makeMove(g, 'red', { x: 0, y: 3 }, { x: 1, y: 3 }).ok).toBe(false);
    const r = makeMove(g, 'red', { x: 2, y: 0 }, { x: 4, y: 2 });
    expect(r.ok && r.move.revealedType).toBe('chariot');
  });
  it('captured hidden piece reveals its identity', () => {
    const g = newGame(board([...kings, { x: 0, y: 0, color: 'red', type: 'chariot' }, { x: 0, y: 6, color: 'black', type: 'cannon', revealed: false }]));
    const r = makeMove(g, 'red', { x: 0, y: 0 }, { x: 0, y: 6 });
    expect(r.ok && r.move.captured).toEqual({ color: 'black', type: 'cannon' });
  });
});

describe('revealed advisor / elephant cross the river (AC-8)', () => {
  it('revealed elephant crosses, eye block applies', () => {
    const g = newGame(board([...kings, { x: 2, y: 4, color: 'red', type: 'elephant' }]));
    expect(makeMove(g, 'red', { x: 2, y: 4 }, { x: 4, y: 6 }).ok).toBe(true);
    const g2 = newGame(board([...kings, { x: 2, y: 4, color: 'red', type: 'elephant' }, { x: 3, y: 5, color: 'black', type: 'soldier' }]));
    expect(makeMove(g2, 'red', { x: 2, y: 4 }, { x: 4, y: 6 }).ok).toBe(false);
  });
  it('revealed advisor leaves palace and crosses, one diagonal step only', () => {
    const g = newGame(board([...kings, { x: 3, y: 4, color: 'red', type: 'advisor' }]));
    expect(makeMove(g, 'red', { x: 3, y: 4 }, { x: 3, y: 6 }).ok).toBe(false);
    expect(makeMove(g, 'red', { x: 3, y: 4 }, { x: 2, y: 5 }).ok).toBe(true);
  });
});

describe('check and termination (AC-11, FR-028, FR-035)', () => {
  it('kings may not face each other', () => {
    const g = newGame(board([{ x: 4, y: 0, color: 'red', type: 'king' }, { x: 3, y: 9, color: 'black', type: 'king' }]));
    expect(makeMove(g, 'red', { x: 4, y: 0 }, { x: 3, y: 0 }).ok).toBe(false);
  });
  it('checkmate ends the game', () => {
    const g = newGame(board([
      { x: 4, y: 0, color: 'red', type: 'king' },
      { x: 0, y: 8, color: 'red', type: 'chariot' },
      { x: 1, y: 7, color: 'red', type: 'chariot' },
      { x: 3, y: 9, color: 'black', type: 'king' },
    ]));
    const r = makeMove(g, 'red', { x: 1, y: 7 }, { x: 1, y: 9 });
    expect(r.ok).toBe(true);
    expect(g.result).toEqual({ winner: 'red', reason: 'checkmate' });
  });
  it('stalemate (no legal move, not in check) loses', () => {
    const b = board([
      { x: 4, y: 0, color: 'red', type: 'king' },
      { x: 3, y: 9, color: 'black', type: 'king' },
      { x: 0, y: 5, color: 'red', type: 'chariot' },
    ]);
    const g = newGame(b);
    const r = makeMove(g, 'red', { x: 0, y: 5 }, { x: 0, y: 8 });
    expect(r.ok).toBe(true);
    expect(inCheck(g.board, 'black')).toBe(false);
    expect(allLegalMoves(g.board, 'black')).toHaveLength(0);
    expect(g.result).toEqual({ winner: 'red', reason: 'stalemate' });
  });
  it('threefold repetition without checks is a draw', () => {
    const g = newGame(board([
      { x: 3, y: 0, color: 'red', type: 'king' },
      { x: 0, y: 5, color: 'red', type: 'chariot' },
      { x: 5, y: 9, color: 'black', type: 'king' },
      { x: 8, y: 8, color: 'black', type: 'chariot' },
    ]));
    setPosition(g, g.board, 'red');
    const seq: [Color, number, number, number, number][] = [
      ['red', 0, 5, 1, 5], ['black', 8, 8, 7, 8], ['red', 1, 5, 0, 5], ['black', 7, 8, 8, 8],
      ['red', 0, 5, 1, 5], ['black', 8, 8, 7, 8], ['red', 1, 5, 0, 5], ['black', 7, 8, 8, 8],
      ['red', 0, 5, 1, 5], ['black', 8, 8, 7, 8], ['red', 1, 5, 0, 5], ['black', 7, 8, 8, 8],
    ];
    for (const [c, a, b, x, y] of seq) {
      if (g.result) break;
      const r = makeMove(g, c, { x: a, y: b }, { x, y });
      expect(r.ok, `${c} ${a},${b}->${x},${y}`).toBe(true);
      expect(inCheck(g.board, 'red') || inCheck(g.board, 'black')).toBe(false);
    }
    expect(g.result).toEqual({ winner: null, reason: 'repetition' });
  });
  it('perpetual check loses on third repetition', () => {
    const g = newGame(board([
      { x: 3, y: 0, color: 'red', type: 'king' },
      { x: 0, y: 5, color: 'red', type: 'chariot' },
      { x: 5, y: 9, color: 'black', type: 'king' },
      { x: 8, y: 8, color: 'black', type: 'chariot' },
    ]));
    setPosition(g, g.board, 'red');
    const seq: [Color, number, number, number, number][] = [
      ['red', 0, 5, 5, 5], ['black', 5, 9, 4, 9], ['red', 5, 5, 4, 5], ['black', 4, 9, 5, 9],
      ['red', 4, 5, 5, 5], ['black', 5, 9, 4, 9], ['red', 5, 5, 4, 5], ['black', 4, 9, 5, 9],
      ['red', 4, 5, 5, 5],
    ];
    for (const [c, a, b, x, y] of seq) {
      if (g.result) break;
      const r = makeMove(g, c, { x: a, y: b }, { x, y });
      expect(r.ok, `${c} ${a},${b}->${x},${y}`).toBe(true);
    }
    expect(g.result).toEqual({ winner: 'black', reason: 'perpetual-check' });
  });
});
