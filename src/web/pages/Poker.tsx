import { useEffect, useState } from 'react';
import { fmtInt } from '../api';
import type { RoomView } from './Room';
import { joinsNextHand } from '../seat-status';

type Card = string;
interface Occupant {
  kind: 'human' | 'bot';
  username: string;
  balance: number;
  connected: boolean;
  leavingAfterHand: boolean;
  inHand: boolean;
  folded: boolean;
  allIn: boolean;
  committedThisHand: number;
  committedThisStreet: number;
  holeCards: [Card, Card] | null;
}
export interface PokerState {
  phase: 'waiting' | 'preflop' | 'flop' | 'turn' | 'river' | 'hand-complete';
  handNumber: number;
  smallBlind: number;
  bigBlind: number;
  handCap: number;
  buttonSeat: number | null;
  toActSeat: number | null;
  board: Card[];
  pots: { amount: number; eligibleSeats: number[] }[];
  seats: { seat: number; occupant: Occupant | null }[];
  mySeat: number | null;
  myOptions: null | { canFold: boolean; canCheck: boolean; callAmount: number; minRaiseTo: number | null; maxRaiseTo: number; remainingThisHand: number };
  myRemainingThisHand: number | null;
  lastHand: null | {
    handNumber: number;
    winners: { seat: number; username: string; amount: number; handRank: string | null }[];
    showdown: { seat: number; username: string; holeCards: [Card, Card]; handRank: string; bestFive: Card[] }[];
    deltas: { seat: number | null; username: string; kind: string; delta: number }[];
    settled: boolean;
  };
}

const PHASE: Record<PokerState['phase'], string> = {
  waiting: '等待玩家', preflop: '翻牌前', flop: '翻牌', turn: '转牌', river: '河牌', 'hand-complete': '本手结束',
};
const RANK_NAME: Record<string, string> = {
  'straight-flush': '同花顺', 'four-of-a-kind': '四条', 'full-house': '葫芦', flush: '同花', straight: '顺子',
  'three-of-a-kind': '三条', 'two-pair': '两对', 'one-pair': '一对', 'high-card': '高牌',
};
const SUIT_NAME: Record<string, string> = { s: '黑桃', h: '红心', d: '方块', c: '梅花' };
const SUIT_GLYPH: Record<string, string> = { s: '♠', h: '♥', d: '♦', c: '♣' };
const rankText = (r: string) => (r === 'T' ? '10' : r);
export const cardName = (c: Card) => SUIT_NAME[c[1]] + rankText(c[0]);

function CardFace({ card, small }: { card: Card; small?: boolean }) {
  const red = card[1] === 'h' || card[1] === 'd';
  return (
    <li className={`pcard ${red ? 'red' : ''} ${small ? 'small' : ''}`} aria-label={cardName(card)} data-card={card}>
      <span aria-hidden="true">{rankText(card[0])}</span>
      <span aria-hidden="true" className="suit">{SUIT_GLYPH[card[1]]}</span>
    </li>
  );
}
const CardBack = ({ small }: { small?: boolean }) => <div className={`pcard back ${small ? 'small' : ''}`} aria-hidden="true" />;

// seat positions around the oval (percent), index 0 = bottom centre, clockwise
const POS = [
  [50, 100], [20, 92], [4, 60], [12, 18], [36, 2], [64, 2], [88, 18], [96, 60], [80, 92],
];

export function PokerView({ poker, act }: { view: RoomView; poker: PokerState; act: (p: string, b?: unknown, method?: string) => Promise<boolean> }) {
  const o = poker.myOptions;
  const [raise, setRaise] = useState<number>(o?.minRaiseTo ?? 0);
  useEffect(() => {
    if (o?.minRaiseTo != null) setRaise(o.minRaiseTo);
  }, [o?.minRaiseTo, poker.toActSeat, poker.phase]);
  const base = poker.mySeat ?? 0;
  const pot = poker.pots.reduce((s, p) => s + p.amount, 0);
  const toAct = poker.toActSeat !== null ? poker.seats[poker.toActSeat].occupant : null;
  const button = poker.buttonSeat !== null ? poker.seats[poker.buttonSeat].occupant : null;
  const betting = poker.phase !== 'waiting' && poker.phase !== 'hand-complete';
  const hasEmpty = poker.seats.some((s) => !s.occupant);
  const humans = poker.seats.filter((s) => s.occupant?.kind === 'human').length;

  return (
    <div className="poker-layout">
      <section aria-label="牌桌" className="felt-wrap">
        <div className="felt">
          <div className="felt-center">
            <ul aria-label="公共牌" className="board-cards">
              {poker.board.map((c) => <CardFace key={c} card={c} />)}
              {Array.from({ length: 5 - poker.board.length }).map((_, i) => <li key={i} className="pcard slot" aria-hidden="true" />)}
            </ul>
            <div className="pot">
              底池 <b role="status" aria-label="底池">{fmtInt(pot)}</b>
            </div>
            {poker.pots.length > 1 && (
              <div className="side-pots">{poker.pots.map((p, i) => <span key={i}>{i === 0 ? '主池' : `边池${i}`} {fmtInt(p.amount)}</span>)}</div>
            )}
            <div className="phase">
              <span role="status" aria-label="牌局阶段">{PHASE[poker.phase]}</span>
              {poker.handNumber > 0 && <span className="muted"> · 第 {poker.handNumber} 手</span>}
            </div>
          </div>
          {poker.seats.map((s) => {
            const rel = (s.seat - base + 9) % 9;
            const [left, top] = POS[rel];
            const occ = s.occupant;
            const isTurn = poker.toActSeat === s.seat;
            return (
              <section
                key={s.seat}
                aria-label={`座位 ${s.seat}`}
                className={`seat ${occ ? '' : 'empty'} ${isTurn ? 'turn' : ''} ${occ?.folded ? 'folded' : ''} ${s.seat === poker.mySeat ? 'mine' : ''}`}
                style={{ left: `${left}%`, top: `${top}%` }}
              >
                {occ ? (
                  <>
                    <div className="seat-cards">
                      {occ.holeCards ? (
                        <ul aria-label={s.seat === poker.mySeat ? '我的底牌' : '底牌'} className="hole">
                          {occ.holeCards.map((c) => <CardFace key={c} card={c} small />)}
                        </ul>
                      ) : occ.inHand && !occ.folded ? (
                        <div className="hole"><CardBack small /><CardBack small /></div>
                      ) : null}
                    </div>
                    <div className="seat-box">
                      <div className="seat-name">
                        {occ.kind === 'bot' && <span className="bot-tag">电脑</span>}
                        <b>{occ.username}</b>
                        {poker.buttonSeat === s.seat && <span className="dealer" title="庄家">D</span>}
                      </div>
                      <div className="seat-line">
                        <span className="muted">余额</span>
                        <span role="status" aria-label="余额" className={occ.balance < 0 ? 'neg' : ''}>{fmtInt(occ.balance)}</span>
                      </div>
                      <div className="seat-line">
                        <span className="muted">本手投入</span>
                        <span role="status" aria-label="本手投入">{fmtInt(occ.committedThisHand)}</span>
                      </div>
                      <div className="seat-flags">
                        {occ.folded && <span className="flag">已弃牌</span>}
                        {occ.allIn && <span className="flag hot">全下</span>}
                        {!occ.connected && <span className="offline-tag">已断线</span>}
                        {occ.leavingAfterHand && <span className="flag">本手结束后移出</span>}
                        {joinsNextHand(occ, betting) && <span className="flag">下一手加入</span>}
                        {isTurn && <span className="flag turn">行动中</span>}
                      </div>
                      {occ.kind === 'bot' && !occ.leavingAfterHand && (
                        <button className="btn btn-sm btn-ghost seat-remove" onClick={() => act(`poker/bots/${s.seat}`, {}, 'DELETE')}>
                          移出电脑玩家
                        </button>
                      )}
                    </div>
                  </>
                ) : (
                  <div className="seat-box empty-box">空座位</div>
                )}
                {occ && occ.committedThisStreet > 0 && betting && <div className="bet-chip">{fmtInt(occ.committedThisStreet)}</div>}
              </section>
            );
          })}
        </div>
      </section>
      <aside className="side-col">
        <section className="card">
          <div className="kv"><span>当前行动</span><b role="status" aria-label="当前行动">{toAct ? toAct.username : '—'}</b></div>
          <div className="kv"><span>庄家</span><b role="status" aria-label="庄家">{button ? `座位 ${poker.buttonSeat} · ${button.username}` : '—'}</b></div>
          <div className="kv">
            <span>本手剩余可投入</span>
            <b role="status" aria-label="本手剩余可投入">{poker.myRemainingThisHand !== null ? fmtInt(poker.myRemainingThisHand) : '—'}</b>
          </div>
          <p className="muted small">盲注 {poker.smallBlind}/{poker.bigBlind} · 每手每人最多投入 {fmtInt(poker.handCap)}，达到即全下；输掉的部分从账户余额扣除，余额可以为负。</p>
          {poker.phase === 'waiting' && (
            <p className="turn-hint">{humans + poker.seats.filter((s) => s.occupant?.kind === 'bot').length < 2 ? '至少 2 人入座后自动开始发牌。人不够？加入电脑玩家补位。' : '即将开始下一手…'}</p>
          )}
          {o ? (
            <div className="poker-actions">
              <p className="turn-hint mine">轮到你行动</p>
              <div className="actions">
                <button className="btn" onClick={() => act('poker/action', { type: 'fold' })}>弃牌</button>
                {o.canCheck ? (
                  <button className="btn" onClick={() => act('poker/action', { type: 'check' })}>过牌</button>
                ) : (
                  <button className="btn btn-primary" onClick={() => act('poker/action', { type: 'call' })}>跟注 {o.callAmount}</button>
                )}
              </div>
              {o.minRaiseTo !== null && (
                <div className="raise-row">
                  <label className="raise-label">
                    <span>加注到</span>
                    <input type="number" min={o.minRaiseTo} max={o.maxRaiseTo} step={10} value={raise} onChange={(e) => setRaise(Number(e.target.value))} />
                  </label>
                  <button className="btn" onClick={() => act('poker/action', { type: 'raise', amount: raise })}>加注</button>
                </div>
              )}
              {o.minRaiseTo !== null && (
                <input
                  className="range"
                  type="range"
                  aria-hidden="true"
                  tabIndex={-1}
                  min={o.minRaiseTo}
                  max={o.maxRaiseTo}
                  step={10}
                  value={raise}
                  onChange={(e) => setRaise(Number(e.target.value))}
                />
              )}
              <button className="btn btn-danger btn-block" onClick={() => act('poker/action', { type: 'allin' })}>全下</button>
            </div>
          ) : (
            betting && poker.mySeat !== null && <p className="turn-hint">{toAct ? `等待 ${toAct.username} 行动…` : ''}</p>
          )}
          {hasEmpty && (
            <div className="actions">
              <button className="btn btn-block" onClick={() => act('poker/bots', {})}>加入电脑玩家</button>
            </div>
          )}
        </section>
        {poker.lastHand && (
          <section aria-label="本手结果" className="card hand-result">
            <h3>第 {poker.lastHand.handNumber} 手结果</h3>
            <ul className="winners">
              {poker.lastHand.winners.map((w) => (
                <li key={w.seat}>
                  <b>{w.username}</b> 赢得 <b>{fmtInt(w.amount)}</b>{w.handRank ? `（${RANK_NAME[w.handRank]}）` : ''}
                </li>
              ))}
            </ul>
            {poker.lastHand.showdown.length > 0 && (
              <ul className="showdown">
                {poker.lastHand.showdown.map((s) => (
                  <li key={s.seat}>
                    <span className="sd-name">{s.username}</span>
                    <ul className="hole inline" aria-label={`${s.username} 的底牌`}>
                      {s.holeCards.map((c) => <CardFace key={c} card={c} small />)}
                    </ul>
                    <span>{RANK_NAME[s.handRank]}</span>
                  </li>
                ))}
              </ul>
            )}
            <ul className="deltas">
              {poker.lastHand.deltas.map((d, i) => (
                <li key={i}>
                  {d.username}
                  <span className={d.delta < 0 ? 'neg' : d.delta > 0 ? 'pos' : ''}>{d.delta > 0 ? '+' : ''}{fmtInt(d.delta)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
      </aside>
    </div>
  );
}
