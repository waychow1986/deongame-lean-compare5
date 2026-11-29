import { ApiError, Room, RoomManager, illegal } from './rooms.js';
import { BIG_BLIND, HAND_CAP, SMALL_BLIND, Table, act, computePots, leaveHand, newTable, options, startHand, PokerError, ActionType, player } from './games/poker/table.js';
import { botDecision } from './games/poker/bot.js';
import { Card } from './games/poker/cards.js';

export interface PokerDelta {
  userId: string;
  delta: number;
}

export interface PokerRoomState {
  table: Table;
  botCounter: number;
  settled: boolean;
  completedAt: number;
  raisedStreets: Set<string>;
  botTimer: NodeJS.Timeout | null;
  /** live account balances of seated humans (refreshed after settlement) */
  balances: Map<string, number>;
  /** a completed hand has been shown long enough and no new hand could start */
  idle: boolean;
  done: boolean;
}

export interface PokerHooks {
  settle(deltas: PokerDelta[]): Promise<Map<string, number>>;
  balances(userIds: string[]): Promise<Map<string, number>>;
  onError(msg: string, err: unknown, roomId: string): void;
}

export class PokerRooms {
  botDelayMs = 800;
  showResultMs = 3000;
  private timer: NodeJS.Timeout | null = null;

  constructor(private rm: RoomManager, private hooks: PokerHooks) {
    rm.extraSeats = (room) => (room.game === 'poker' ? this.state(room).table.seats.filter((s) => s?.kind === 'bot').length : 0);
    rm.pokerPlaying = (room) => {
      const h = this.state(room).table.hand;
      return !!h && h.phase !== 'complete';
    };
    rm.onMemberJoined = (room, userId) => {
      if (room.game !== 'poker') return;
      const st = this.state(room);
      const seat = st.table.seats.findIndex((s) => s === null);
      const m = room.members.find((x) => x.userId === userId)!;
      st.table.seats[seat] = { kind: 'human', id: userId, name: m.username, botBalance: 0, leavingAfterHand: false };
      void this.refreshBalances(room);
      this.maybeStart(room);
    };
    rm.onMemberLeaving = (room, userId) => {
      if (room.game !== 'poker') return;
      const st = this.state(room);
      const seat = st.table.seats.findIndex((s) => s?.kind === 'human' && s.id === userId);
      if (seat < 0) return;
      const h = st.table.hand;
      if (h && h.phase !== 'complete' && player(h, seat)?.id === userId && !player(h, seat)!.left) {
        leaveHand(h, seat);
        st.table.seats[seat] = null;
        this.afterAction(room);
      } else st.table.seats[seat] = null;
    };
    rm.onRoomClosed = (room) => {
      if (room.game === 'poker') {
        const st = this.state(room);
        if (st.botTimer) clearTimeout(st.botTimer);
        st.botTimer = null;
        this.finishAbandonedHand(room);
      }
    };
  }

  /**
   * The last human left while bots are still in the hand (FR-072): play the hand out with
   * bot decisions right away so it settles and every human's committed chips are charged.
   */
  private finishAbandonedHand(room: Room) {
    const st = this.state(room);
    const h = st.table.hand;
    if (!h || h.phase === 'complete' || st.done) return;
    const complete = () => h.phase === 'complete'; // re-read: act() mutates the phase
    try {
      for (let i = 0; i < 1000 && !complete() && h.toAct !== null; i++) {
        const seat = h.toAct;
        const d = botDecision(h, seat, st.raisedStreets);
        act(h, seat, d.type, d.amount);
      }
    } catch (e) {
      this.hooks.onError('关闭房间时结束手牌失败', e, room.id);
    }
    if (complete()) {
      this.onComplete(room);
      return;
    }
    // Fallback: the hand could not be played out; humans have all folded, so they lose what they put in.
    st.done = true;
    const deltas = h.players.filter((p) => p.kind === 'human' && p.committedHand > 0).map((p) => ({ userId: p.id, delta: -p.committedHand }));
    if (deltas.length) this.hooks.settle(deltas).catch((e) => this.hooks.onError('结算写库失败', e, room.id));
  }

  start() {
    this.timer = setInterval(() => {
      for (const room of this.rm.rooms.values()) if (room.game === 'poker') this.maybeStart(room);
    }, 500);
    this.timer.unref();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
    for (const room of this.rm.rooms.values()) if (room.game === 'poker' && room.poker) {
      const t = this.state(room).botTimer;
      if (t) clearTimeout(t);
    }
  }

  state(room: Room): PokerRoomState {
    if (!room.poker) {
      room.poker = {
        table: newTable(), botCounter: 0, settled: true, completedAt: 0, raisedStreets: new Set(), botTimer: null, balances: new Map(), idle: false, done: false,
      } satisfies PokerRoomState;
    }
    return room.poker as PokerRoomState;
  }

  private async refreshBalances(room: Room) {
    const st = this.state(room);
    const ids = st.table.seats.filter((s) => s?.kind === 'human').map((s) => s!.id);
    try {
      const b = await this.hooks.balances(ids);
      b.forEach((v, k) => st.balances.set(k, v));
      this.rm.bump(room);
    } catch (e) {
      this.hooks.onError('读取余额失败', e, room.id);
    }
  }

  participants(room: Room): number[] {
    const st = this.state(room);
    const out: number[] = [];
    st.table.seats.forEach((s, i) => {
      if (!s) return;
      if (s.kind === 'bot') out.push(i);
      else if (room.members.find((m) => m.userId === s.id)?.connected) out.push(i);
    });
    return out;
  }

  maybeStart(room: Room) {
    if (!this.rm.rooms.has(room.id)) return;
    const st = this.state(room);
    const h = st.table.hand;
    if (h && h.phase !== 'complete') return;
    if (h && (!st.settled || Date.now() - st.completedAt < this.showResultMs)) return;
    const parts = this.participants(room);
    if (parts.length < 2) {
      if (h && !st.idle) {
        st.idle = true;
        this.rm.bump(room, true);
      }
      return;
    }
    st.idle = false;
    st.done = false;
    st.raisedStreets.clear();
    startHand(st.table, parts);
    this.rm.bump(room, true);
    this.afterAction(room);
  }

  private afterAction(room: Room) {
    const st = this.state(room);
    const h = st.table.hand;
    this.rm.bump(room);
    if (!h) return;
    if (h.phase === 'complete') {
      if (!st.done) this.onComplete(room);
      return;
    }
    const seat = h.toAct;
    if (seat !== null && st.table.seats[seat]?.kind === 'bot' && !st.botTimer) {
      const handRef = h;
      st.botTimer = setTimeout(() => {
        st.botTimer = null;
        if (st.table.hand !== handRef || handRef.phase === 'complete' || handRef.toAct !== seat) return;
        const d = botDecision(handRef, seat, st.raisedStreets);
        act(handRef, seat, d.type, d.amount);
        this.afterAction(room);
      }, this.botDelayMs);
    }
  }

  private onComplete(room: Room) {
    const st = this.state(room);
    const h = st.table.hand!;
    st.done = true;
    st.settled = false;
    st.completedAt = Date.now();
    this.rm.listVersion++;
    for (const d of h.result!.deltas) {
      if (d.kind === 'bot') {
        const occ = st.table.seats.find((s) => s?.kind === 'bot' && s.id === d.id);
        if (occ) occ.botBalance += d.delta;
      }
    }
    // bots marked for removal leave between hands (TD-21)
    st.table.seats.forEach((s, i) => {
      if (s?.kind === 'bot' && s.leavingAfterHand) st.table.seats[i] = null;
    });
    const deltas = h.result!.deltas.filter((d) => d.kind === 'human').map((d) => ({ userId: d.id, delta: d.delta }));
    this.hooks
      .settle(deltas)
      .then((bal) => {
        bal.forEach((v, k) => st.balances.set(k, v));
        st.settled = true;
        this.rm.bump(room);
      })
      .catch((e) => this.hooks.onError('结算写库失败', e, room.id));
  }

  action(room: Room, userId: string, type: ActionType, amount?: number) {
    const st = this.state(room);
    const seat = st.table.seats.findIndex((s) => s?.kind === 'human' && s.id === userId);
    const h = st.table.hand;
    if (!h || h.phase === 'complete') throw illegal('当前没有进行中的牌局');
    if (seat < 0 || player(h, seat)?.id !== userId) throw illegal('你不在本手牌中');
    try {
      act(h, seat, type, amount);
    } catch (e) {
      if (e instanceof PokerError) throw illegal(e.message);
      throw e;
    }
    this.afterAction(room);
  }

  addBot(room: Room, seat?: number) {
    const st = this.state(room);
    let s: number;
    if (seat !== undefined) {
      if (st.table.seats[seat]) throw illegal('该座位已被占用');
      s = seat;
    } else {
      s = st.table.seats.findIndex((x) => x === null);
      if (s < 0) throw new ApiError(409, 'ROOM_FULL', '房间已满');
    }
    st.botCounter++;
    st.table.seats[s] = { kind: 'bot', id: `bot${st.botCounter}`, name: `电脑 ${st.botCounter}`, botBalance: 0, leavingAfterHand: false };
    this.rm.bump(room, true);
    this.maybeStart(room);
  }

  removeBot(room: Room, seat: number) {
    const st = this.state(room);
    const occ = st.table.seats[seat];
    if (!occ || occ.kind !== 'bot') throw illegal('该座位不是电脑玩家');
    const h = st.table.hand;
    const inHand = h && h.phase !== 'complete' && player(h, seat)?.id === occ.id;
    if (inHand) occ.leavingAfterHand = true;
    else st.table.seats[seat] = null;
    this.rm.bump(room, true);
  }

  setNextHand(room: Room, deck?: Card[], buttonSeat?: number) {
    const st = this.state(room);
    if (buttonSeat !== undefined) {
      if (!st.table.seats[buttonSeat]) throw new ApiError(400, 'VALIDATION_FAILED', '庄位必须是被占用的座位', { field: 'buttonSeat' });
      st.table.nextButton = buttonSeat;
    }
    if (deck) st.table.nextDeck = deck;
  }

  view(room: Room, userId: string) {
    const st = this.state(room);
    const t = st.table;
    const h = t.hand;
    const mySeat = t.seats.findIndex((s) => s?.kind === 'human' && s.id === userId);
    const complete = h?.phase === 'complete';
    // once the completed hand is no longer shown and no new hand could start, the table is waiting:
    // nothing of the previous hand (pot, board, commitments) is in play any more (its result stays in lastHand)
    const waiting = !h || (complete && st.idle);
    const live = waiting ? undefined : h;
    const shown = new Map<number, [Card, Card]>();
    if (complete && h?.result) h.result.showdown.forEach((s) => shown.set(s.seat, s.holeCards));
    const seats = t.seats.map((s, i) => {
      if (!s) return { seat: i, occupant: null };
      const hp = live ? player(live, i) : undefined;
      const hpCur = hp && hp.id === s.id ? hp : undefined;
      const member = s.kind === 'human' ? room.members.find((m) => m.userId === s.id) : undefined;
      return {
        seat: i,
        occupant: {
          kind: s.kind,
          username: s.name,
          balance: s.kind === 'bot' ? s.botBalance : (st.balances.get(s.id) ?? 0),
          connected: s.kind === 'bot' ? true : (member?.connected ?? false),
          leavingAfterHand: s.kind === 'bot' ? s.leavingAfterHand : false,
          inHand: !!hpCur && !complete,
          folded: hpCur?.folded ?? false,
          allIn: hpCur?.allIn ?? false,
          committedThisHand: hpCur?.committedHand ?? 0,
          committedThisStreet: complete ? 0 : (hpCur?.committedStreet ?? 0),
          holeCards: hpCur && (i === mySeat || shown.has(i)) ? hpCur.hole : null,
        },
      };
    });
    const myHp = h && mySeat >= 0 ? player(h, mySeat) : undefined;
    const myInHand = !!myHp && myHp.id === userId;
    const opts = h && myInHand ? options(h, mySeat) : null;
    const lastHand = h?.result
      ? {
          handNumber: h.result.handNumber,
          winners: h.result.winners.map((w) => ({ seat: w.seat, username: w.name, amount: w.amount, handRank: w.handRank })),
          showdown: h.result.showdown.map((s) => ({ seat: s.seat, username: s.name, holeCards: s.holeCards, handRank: s.handRank, bestFive: s.bestFive })),
          deltas: h.result.deltas.map((d) => ({ seat: d.seat, username: d.name, kind: d.kind, delta: d.delta })),
          settled: st.settled,
        }
      : null;
    return {
      phase: waiting ? 'waiting' : complete ? 'hand-complete' : h.phase,
      handNumber: t.handNumber,
      smallBlind: SMALL_BLIND,
      bigBlind: BIG_BLIND,
      handCap: HAND_CAP,
      buttonSeat: t.button,
      toActSeat: h && !complete ? h.toAct : null,
      board: live ? [...live.board] : [],
      pots: live ? computePots(live) : [],
      seats,
      mySeat: mySeat >= 0 ? mySeat : null,
      myOptions: opts,
      myRemainingThisHand: myInHand && !complete ? HAND_CAP - myHp!.committedHand : null,
      lastHand,
    };
  }
}
