import { randomInt } from 'node:crypto';

export type Color = 'red' | 'black';
export type PieceType = 'king' | 'advisor' | 'elephant' | 'horse' | 'chariot' | 'cannon' | 'soldier';
export interface Piece {
  color: Color;
  type: PieceType;
  revealed: boolean;
}
export interface Pos {
  x: number;
  y: number;
}
export type Board = (Piece | null)[];
export type ResultReason = 'checkmate' | 'stalemate' | 'resign' | 'left' | 'perpetual-check' | 'repetition' | 'agreed-draw';
export interface ChessResult {
  winner: Color | null;
  reason: ResultReason;
}
export interface MoveRecord {
  color: Color;
  from: Pos;
  to: Pos;
  revealedType: PieceType | null;
  captured: { color: Color; type: PieceType } | null;
  givesCheck: boolean;
}
export interface ChessGame {
  board: Board;
  turn: Color;
  moves: MoveRecord[];
  /** position key after each move (index i = after moves[i]); index -1 stored as initialKey */
  keys: string[];
  initialKey: string;
  captured: { color: Color; type: PieceType }[];
  result: ChessResult | null;
}

export const other = (c: Color): Color => (c === 'red' ? 'black' : 'red');
export const idx = (x: number, y: number) => y * 9 + x;
export const inBoard = (x: number, y: number) => x >= 0 && x <= 8 && y >= 0 && y <= 9;

const BACK_ROW: PieceType[] = ['chariot', 'horse', 'elephant', 'advisor', 'king', 'advisor', 'elephant', 'horse', 'chariot'];

/** Type that the standard opening places at (x,y) for the given colour, or null. */
export function originType(x: number, y: number, color: Color): PieceType | null {
  const ry = color === 'red' ? y : 9 - y;
  if (ry === 0) return BACK_ROW[x] ?? null;
  if (ry === 2 && (x === 1 || x === 7)) return 'cannon';
  if (ry === 3 && x % 2 === 0) return 'soldier';
  return null;
}

export function openingSquares(color: Color): Pos[] {
  const out: Pos[] = [];
  for (let y = 0; y <= 9; y++) for (let x = 0; x <= 8; x++) if (originType(x, y, color)) out.push({ x, y });
  return out;
}

function shuffle<T>(arr: T[], rand: (n: number) => number): T[] {
  for (let i = arr.length - 1; i > 0; i--) {
    const j = rand(i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function newBoard(rand: (n: number) => number = (n) => randomInt(n)): Board {
  const board: Board = new Array(90).fill(null);
  for (const color of ['red', 'black'] as Color[]) {
    const squares = openingSquares(color);
    const types = squares.map((s) => originType(s.x, s.y, color)!).filter((t) => t !== 'king');
    shuffle(types, rand);
    let i = 0;
    for (const s of squares) {
      const ot = originType(s.x, s.y, color)!;
      if (ot === 'king') board[idx(s.x, s.y)] = { color, type: 'king', revealed: true };
      else board[idx(s.x, s.y)] = { color, type: types[i++], revealed: false };
    }
  }
  return board;
}

export function newGame(board: Board = newBoard(), turn: Color = 'red'): ChessGame {
  const g: ChessGame = { board, turn, moves: [], keys: [], initialKey: '', captured: [], result: null };
  g.initialKey = positionKey(board, turn);
  return g;
}

/** The type that governs how the piece at (x,y) moves (FR-024, FR-029). */
export function movementType(board: Board, x: number, y: number): PieceType | null {
  const p = board[idx(x, y)];
  if (!p) return null;
  if (p.revealed) return p.type;
  return originType(x, y, p.color);
}

const inPalace = (x: number, y: number, c: Color) => x >= 3 && x <= 5 && (c === 'red' ? y <= 2 : y >= 7);
const ownSide = (y: number, c: Color) => (c === 'red' ? y <= 4 : y >= 5);

/** Pseudo-legal destinations (ignores self-check). */
export function pseudoMoves(board: Board, x: number, y: number): Pos[] {
  const p = board[idx(x, y)];
  if (!p) return [];
  const t = movementType(board, x, y);
  const out: Pos[] = [];
  const at = (a: number, b: number) => board[idx(a, b)];
  const push = (a: number, b: number) => {
    if (!inBoard(a, b)) return;
    const q = at(a, b);
    if (!q || q.color !== p.color) out.push({ x: a, y: b });
  };
  const orth = [
    [1, 0],
    [-1, 0],
    [0, 1],
    [0, -1],
  ];
  switch (t) {
    case 'chariot':
      for (const [dx, dy] of orth) {
        let a = x + dx, b = y + dy;
        while (inBoard(a, b)) {
          const q = at(a, b);
          if (!q) out.push({ x: a, y: b });
          else {
            if (q.color !== p.color) out.push({ x: a, y: b });
            break;
          }
          a += dx;
          b += dy;
        }
      }
      break;
    case 'cannon':
      for (const [dx, dy] of orth) {
        let a = x + dx, b = y + dy;
        let screen = false;
        while (inBoard(a, b)) {
          const q = at(a, b);
          if (!screen) {
            if (!q) out.push({ x: a, y: b });
            else screen = true;
          } else if (q) {
            if (q.color !== p.color) out.push({ x: a, y: b });
            break;
          }
          a += dx;
          b += dy;
        }
      }
      break;
    case 'horse':
      for (const [dx, dy] of orth) {
        const lx = x + dx, ly = y + dy;
        if (!inBoard(lx, ly) || at(lx, ly)) continue;
        if (dx !== 0) {
          push(x + 2 * dx, y + 1);
          push(x + 2 * dx, y - 1);
        } else {
          push(x + 1, y + 2 * dy);
          push(x - 1, y + 2 * dy);
        }
      }
      break;
    case 'elephant':
      for (const [dx, dy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const a = x + 2 * dx, b = y + 2 * dy;
        if (!inBoard(a, b) || at(x + dx, y + dy)) continue;
        if (!p.revealed && !ownSide(b, p.color)) continue;
        push(a, b);
      }
      break;
    case 'advisor':
      for (const [dx, dy] of [
        [1, 1],
        [1, -1],
        [-1, 1],
        [-1, -1],
      ]) {
        const a = x + dx, b = y + dy;
        if (!inBoard(a, b)) continue;
        if (!p.revealed && !inPalace(a, b, p.color)) continue;
        push(a, b);
      }
      break;
    case 'king':
      for (const [dx, dy] of orth) {
        const a = x + dx, b = y + dy;
        if (inBoard(a, b) && inPalace(a, b, p.color)) push(a, b);
      }
      break;
    case 'soldier': {
      const f = p.color === 'red' ? 1 : -1;
      push(x, y + f);
      if (!ownSide(y, p.color)) {
        push(x + 1, y);
        push(x - 1, y);
      }
      break;
    }
  }
  return out;
}

export function findKing(board: Board, c: Color): Pos | null {
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (p && p.color === c && p.type === 'king') return { x: i % 9, y: Math.floor(i / 9) };
  }
  return null;
}

function kingsFacing(board: Board): boolean {
  const r = findKing(board, 'red'), b = findKing(board, 'black');
  if (!r || !b || r.x !== b.x) return false;
  for (let y = r.y + 1; y < b.y; y++) if (board[idx(r.x, y)]) return false;
  return true;
}

export function inCheck(board: Board, c: Color): boolean {
  const k = findKing(board, c);
  if (!k) return true;
  if (kingsFacing(board)) return true;
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || p.color === c) continue;
    if (pseudoMoves(board, i % 9, Math.floor(i / 9)).some((m) => m.x === k.x && m.y === k.y)) return true;
  }
  return false;
}

function applyRaw(board: Board, from: Pos, to: Pos): Board {
  const nb = board.slice();
  nb[idx(to.x, to.y)] = nb[idx(from.x, from.y)];
  nb[idx(from.x, from.y)] = null;
  return nb;
}

export function legalMovesFrom(board: Board, from: Pos): Pos[] {
  const p = board[idx(from.x, from.y)];
  if (!p) return [];
  return pseudoMoves(board, from.x, from.y).filter((to) => !inCheck(applyRaw(board, from, to), p.color));
}

export function allLegalMoves(board: Board, c: Color): { from: Pos; to: Pos }[] {
  const out: { from: Pos; to: Pos }[] = [];
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p || p.color !== c) continue;
    const from = { x: i % 9, y: Math.floor(i / 9) };
    for (const to of legalMovesFrom(board, from)) out.push({ from, to });
  }
  return out;
}

/** Position key: positions, colours, revealed state, revealed identities, side to move (H-10). */
export function positionKey(board: Board, turn: Color): string {
  let s = turn[0];
  for (let i = 0; i < 90; i++) {
    const p = board[i];
    if (!p) s += '.';
    else s += (p.color === 'red' ? 'R' : 'B') + (p.revealed ? p.type[0] + p.type[1] : '??');
  }
  return s;
}

export type MoveOutcome = { ok: true; move: MoveRecord } | { ok: false; error: string };

export function makeMove(g: ChessGame, color: Color, from: Pos, to: Pos): MoveOutcome {
  if (g.result) return { ok: false, error: '对局已结束' };
  if (g.turn !== color) return { ok: false, error: '还没轮到你走棋' };
  if (!inBoard(from.x, from.y) || !inBoard(to.x, to.y)) return { ok: false, error: '坐标超出棋盘' };
  const p = g.board[idx(from.x, from.y)];
  if (!p || p.color !== color) return { ok: false, error: '请选择本方的棋子' };
  const pseudo = pseudoMoves(g.board, from.x, from.y);
  if (!pseudo.some((m) => m.x === to.x && m.y === to.y)) return { ok: false, error: '不符合该棋子的走法' };
  const nb = applyRaw(g.board, from, to);
  if (inCheck(nb, color)) return { ok: false, error: '这步棋会让己方将帅被将军或照面' };
  const target = g.board[idx(to.x, to.y)];
  const captured = target ? { color: target.color, type: target.type } : null;
  let revealedType: PieceType | null = null;
  if (!p.revealed) {
    revealedType = p.type;
    nb[idx(to.x, to.y)] = { ...p, revealed: true };
  }
  g.board = nb;
  if (captured) g.captured.push(captured);
  const opp = other(color);
  const givesCheck = inCheck(nb, opp);
  const move: MoveRecord = { color, from, to, revealedType, captured, givesCheck };
  g.moves.push(move);
  g.turn = opp;
  const key = positionKey(nb, opp);
  g.keys.push(key);
  // termination
  if (allLegalMoves(nb, opp).length === 0) {
    g.result = { winner: color, reason: givesCheck ? 'checkmate' : 'stalemate' };
    return { ok: true, move };
  }
  const occurrences: number[] = [];
  if (g.initialKey === key) occurrences.push(-1);
  g.keys.forEach((k, i) => k === key && occurrences.push(i));
  if (occurrences.length >= 3) {
    const start = occurrences[0] + 1;
    const span = g.moves.slice(start);
    const allCheck = (c: Color) => {
      const ms = span.filter((m) => m.color === c);
      return ms.length > 0 && ms.every((m) => m.givesCheck);
    };
    const r = allCheck('red'), b = allCheck('black');
    if (r && !b) g.result = { winner: 'black', reason: 'perpetual-check' };
    else if (b && !r) g.result = { winner: 'red', reason: 'perpetual-check' };
    else g.result = { winner: null, reason: 'repetition' };
  }
  return { ok: true, move };
}

/** Replace the board (test hook). */
export function setPosition(g: ChessGame, board: Board, turn: Color) {
  g.board = board;
  g.turn = turn;
  g.moves = [];
  g.keys = [];
  g.initialKey = positionKey(board, turn);
  g.result = null;
}
