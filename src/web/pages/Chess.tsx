import { useState } from 'react';
import type { RoomView } from './Room';
import { chessPlayerTag } from '../seat-status';

type Color = 'red' | 'black';
type PieceType = 'king' | 'advisor' | 'elephant' | 'horse' | 'chariot' | 'cannon' | 'soldier';
interface BoardPiece {
  x: number;
  y: number;
  color: Color;
  revealed: boolean;
  type: PieceType | null;
}
export interface ChessState {
  status: 'waiting' | 'playing' | 'finished';
  players: { username: string | null; isAI: boolean; color: Color | null; ready: boolean; connected: boolean; left: boolean }[];
  myColor: Color | null;
  turn: Color | null;
  inCheck: Color | null;
  board: BoardPiece[];
  captured: { color: Color; type: PieceType }[];
  lastMove: null | { color: Color; from: { x: number; y: number }; to: { x: number; y: number }; revealedType: PieceType | null; captured: null | { color: Color; type: PieceType } };
  moveCount: number;
  drawOffer: null | { by: Color };
  result: null | {
    winner: Color | null;
    reason: string;
    settled: boolean;
    ratingChanges: { username: string; before: number; after: number; delta: number }[];
  };
}

const NAME: Record<Color, Record<PieceType, string>> = {
  red: { king: '帅', advisor: '仕', elephant: '相', horse: '马', chariot: '车', cannon: '炮', soldier: '兵' },
  black: { king: '将', advisor: '士', elephant: '象', horse: '马', chariot: '车', cannon: '炮', soldier: '卒' },
};
const GLYPH: Record<Color, Record<PieceType, string>> = {
  red: NAME.red,
  black: { king: '将', advisor: '士', elephant: '象', horse: '馬', chariot: '車', cannon: '砲', soldier: '卒' },
};
const SIDE = { red: '红方', black: '黑方' } as const;
const REASON: Record<string, string> = {
  checkmate: '将死',
  stalemate: '困毙',
  resign: '认输',
  left: '离开房间',
  'perpetual-check': '长将判负',
  repetition: '重复局面判和',
  'agreed-draw': '同意和棋',
};
const STATUS = { waiting: '等待开始', playing: '对局中', finished: '已结束' } as const;
export const pieceName = (c: Color, t: PieceType) => (c === 'red' ? '红' : '黑') + NAME[c][t];

const CELL = 54;
const PAD = 36;

export function ChessView({ view, chess, act, me }: { view: RoomView; chess: ChessState; act: (p: string, b?: unknown) => Promise<boolean>; me: string }) {
  const [sel, setSel] = useState<{ x: number; y: number } | null>(null);
  const flip = chess.myColor === 'black';
  const at = new Map(chess.board.map((p) => [`${p.x},${p.y}`, p]));
  const myTurn = chess.status === 'playing' && chess.turn === chess.myColor;

  const click = async (x: number, y: number) => {
    const p = at.get(`${x},${y}`);
    if (chess.status !== 'playing') return;
    if (p && p.color === chess.myColor) {
      setSel(sel && sel.x === x && sel.y === y ? null : { x, y });
      return;
    }
    if (sel) {
      const from = sel;
      setSel(null);
      await act('chess/move', { from, to: { x, y } });
    }
  };

  const cells = [];
  for (let r = 0; r < 10; r++) {
    const row = [];
    for (let c = 0; c < 9; c++) {
      const x = flip ? 8 - c : c;
      const y = flip ? r : 9 - r;
      const p = at.get(`${x},${y}`);
      const content = !p ? '空' : p.revealed && p.type ? pieceName(p.color, p.type) : `${SIDE[p.color]}暗子`;
      const selected = !!sel && sel.x === x && sel.y === y;
      const isLast = chess.lastMove && ((chess.lastMove.from.x === x && chess.lastMove.from.y === y) || (chess.lastMove.to.x === x && chess.lastMove.to.y === y));
      const checked = p && p.type === 'king' && chess.inCheck === p.color;
      row.push(
        <div role="gridcell" key={c} className="cell-wrap">
          <button
            type="button"
            aria-label={`${x},${y} ${content}`}
            aria-pressed={selected}
            className={`pt ${p ? `piece ${p.color} ${p.revealed ? 'up' : 'down'}` : 'empty'} ${selected ? 'sel' : ''} ${isLast ? 'last' : ''} ${checked ? 'check' : ''}`}
            style={{ left: PAD + c * CELL, top: PAD + r * CELL }}
            onClick={() => click(x, y)}
          >
            {p && (p.revealed && p.type ? <span className="glyph">{GLYPH[p.color][p.type]}</span> : <span className="back" aria-hidden="true" />)}
          </button>
        </div>,
      );
    }
    cells.push(
      <div role="row" key={r} className="row-wrap">
        {row}
      </div>,
    );
  }

  const opponent = chess.players.find((p) => p.username !== me);
  const myPlayer = chess.players.find((p) => p.username === me);
  const capturedBy = (c: Color) => chess.captured.filter((p) => p.color === c);

  return (
    <div className="chess-layout">
      <div className="board-col">
        <PlayerBar p={opponent} turn={chess.turn} status={chess.status} />
        <div role="grid" aria-label="棋盘" className="board" style={{ width: PAD * 2 + CELL * 8, height: PAD * 2 + CELL * 9 }}>
          <BoardLines />
          {cells}
        </div>
        <PlayerBar p={myPlayer} turn={chess.turn} status={chess.status} me />
      </div>
      <aside className="side-col">
        <section className="card">
          <div className="kv">
            <span>对局状态</span>
            <b role="status" aria-label="对局状态">{STATUS[chess.status]}</b>
          </div>
          <div className="kv">
            <span>轮到</span>
            <b role="status" aria-label="轮到" className={chess.turn ?? ''}>{chess.turn ? SIDE[chess.turn] : '—'}</b>
          </div>
          <div className="kv">
            <span>我的执子</span>
            <b role="status" aria-label="我的执子" className={chess.myColor ?? ''}>{chess.myColor ? SIDE[chess.myColor] : '—'}</b>
          </div>
          {chess.status === 'playing' && (
            <p className={`turn-hint ${myTurn ? 'mine' : ''}`}>
              {chess.inCheck === chess.myColor && chess.inCheck ? '你被将军了！' : myTurn ? '轮到你走棋：先点棋子，再点目标位置' : view.mode === 'ai' ? '电脑思考中…' : '等待对方走棋…'}
            </p>
          )}
          {chess.status === 'waiting' && (
            <p className="turn-hint">
              {view.members.length < 2 ? '等待对手加入…' : '双方都点“开始”后开局，红黑随机分配，红方先走。'}
            </p>
          )}
          <div className="actions">
            {chess.status !== 'playing' && (
              <button className="btn btn-primary" onClick={() => act('chess/start')} disabled={chess.status === 'waiting' && !!myPlayer?.ready}>
                开始
              </button>
            )}
            {chess.status === 'playing' && (
              <>
                <button className="btn btn-danger" onClick={() => window.confirm('确定认输吗？') && act('chess/resign')}>认输</button>
                {view.mode === 'online' && (
                  <button className="btn" onClick={() => act('chess/draw-offer')} disabled={!!chess.drawOffer}>提和</button>
                )}
              </>
            )}
          </div>
          {chess.drawOffer && chess.status === 'playing' && (
            <div className="draw-offer">
              {chess.drawOffer.by === chess.myColor ? (
                <p>已提和，等待对方回应…</p>
              ) : (
                <>
                  <p>对方提出和棋</p>
                  <div className="actions">
                    <button className="btn btn-primary" onClick={() => act('chess/draw-response', { accept: true })}>同意和棋</button>
                    <button className="btn" onClick={() => act('chess/draw-response', { accept: false })}>拒绝和棋</button>
                  </div>
                </>
              )}
            </div>
          )}
        </section>
        {chess.result && <ResultCard result={chess.result} myColor={chess.myColor} />}
        <section className="card">
          <h3>被吃的棋子</h3>
          <ul aria-label="被吃的棋子" className="captured">
            {(['red', 'black'] as Color[]).flatMap((c) =>
              capturedBy(c).map((p, i) => (
                <li key={c + i} className={`mini ${p.color}`} title={pieceName(p.color, p.type)}>
                  <span className="sr-only">{pieceName(p.color, p.type)}</span>
                  <span aria-hidden="true">{GLYPH[p.color][p.type]}</span>
                </li>
              )),
            )}
          </ul>
          {chess.captured.length === 0 && <p className="muted small">暂无</p>}
          {chess.lastMove && (
            <p className="muted small">
              上一步：{SIDE[chess.lastMove.color]} {chess.lastMove.from.x},{chess.lastMove.from.y} → {chess.lastMove.to.x},{chess.lastMove.to.y}
              {chess.lastMove.revealedType && `，翻开为${pieceName(chess.lastMove.color, chess.lastMove.revealedType)}`}
              {chess.lastMove.captured && `，吃掉${pieceName(chess.lastMove.captured.color, chess.lastMove.captured.type)}`}
            </p>
          )}
        </section>
        <section className="card rules">
          <h3>盲棋规则</h3>
          <ul>
            <li>除将帅外棋子开局随机打乱、背面朝上。</li>
            <li>暗子第一步按所在位置的棋子走法移动，走完即翻开。</li>
            <li>翻开后按真实身份走；士、象可以出九宫、过河。</li>
            <li>胜 +10 分，负 −10 分（最低 0），和棋不变。</li>
          </ul>
        </section>
      </aside>
    </div>
  );
}

function PlayerBar({ p, turn, status, me }: { p?: ChessState['players'][number]; turn: Color | null; status: string; me?: boolean }) {
  if (!p) return <div className="player-bar muted">等待对手加入…</div>;
  const active = status === 'playing' && p.color && turn === p.color;
  return (
    <div className={`player-bar ${active ? 'active' : ''}`}>
      <span className={`seat-dot ${p.color ?? ''}`} aria-hidden="true" />
      <b>{p.username}</b>
      {p.isAI && <span className="tag">电脑</span>}
      {me && <span className="tag">我</span>}
      {p.color && <span className="muted">{SIDE[p.color]}</span>}
      {chessPlayerTag(p) && <span className="offline-tag">{chessPlayerTag(p)}</span>}
      {status === 'waiting' && <span className={`tag ${p.ready ? 'ok' : ''}`}>{p.ready ? '已准备' : '未准备'}</span>}
      {active && <span className="thinking">行棋中</span>}
    </div>
  );
}

function ResultCard({ result, myColor }: { result: NonNullable<ChessState['result']>; myColor: Color | null }) {
  const text = result.winner ? `${SIDE[result.winner]}胜` : '和棋';
  const mine = result.winner === null ? 'draw' : result.winner === myColor ? 'win' : 'lose';
  return (
    <section aria-label="对局结果" className={`card result ${mine}`}>
      <h2>{text}</h2>
      <p>{REASON[result.reason] ?? result.reason}</p>
      {!result.settled && <p className="muted small">积分结算中…</p>}
      <ul className="changes">
        {result.ratingChanges.map((c) => (
          <li key={c.username}>
            {c.username} {c.before} → {c.after}（{c.delta >= 0 ? '+' : ''}{c.delta}）
          </li>
        ))}
      </ul>
      <p className="muted small">点“开始”可以再来一局。</p>
    </section>
  );
}

function BoardLines() {
  const W = CELL * 8, H = CELL * 9;
  const lines = [];
  for (let i = 0; i < 10; i++) lines.push(<line key={`h${i}`} x1={0} y1={i * CELL} x2={W} y2={i * CELL} />);
  for (let i = 0; i < 9; i++) {
    if (i === 0 || i === 8) lines.push(<line key={`v${i}`} x1={i * CELL} y1={0} x2={i * CELL} y2={H} />);
    else {
      lines.push(<line key={`va${i}`} x1={i * CELL} y1={0} x2={i * CELL} y2={4 * CELL} />);
      lines.push(<line key={`vb${i}`} x1={i * CELL} y1={5 * CELL} x2={i * CELL} y2={H} />);
    }
  }
  const palace = (y0: number) => [
    <line key={`p1${y0}`} x1={3 * CELL} y1={y0 * CELL} x2={5 * CELL} y2={(y0 + 2) * CELL} />,
    <line key={`p2${y0}`} x1={5 * CELL} y1={y0 * CELL} x2={3 * CELL} y2={(y0 + 2) * CELL} />,
  ];
  return (
    <svg className="board-lines" width={W + 12} height={H + 12} style={{ left: PAD - 6, top: PAD - 6 }} aria-hidden="true">
      <g transform="translate(6,6)">
        <rect x={-5} y={-5} width={W + 10} height={H + 10} className="frame" />
        {lines}
        {palace(0)}
        {palace(7)}
        <text x={W * 0.25} y={4.5 * CELL + 8} className="river">楚 河</text>
        <text x={W * 0.75} y={4.5 * CELL + 8} className="river">汉 界</text>
      </g>
    </svg>
  );
}
