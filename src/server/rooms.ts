import { randomInt } from 'node:crypto';
import { ChessGame, ChessResult, Color, Pos, makeMove, newGame, other } from './games/chess/engine.js';
import { chooseMove } from './games/chess/ai.js';

export type GameKind = 'chess' | 'poker';
export type Mode = 'online' | 'ai';

export class ApiError extends Error {
  constructor(public status: number, public code: string, message: string, public extra: Record<string, unknown> = {}) {
    super(message);
  }
}
export const illegal = (msg: string) => new ApiError(422, 'ILLEGAL_ACTION', msg);

export interface Member {
  userId: string;
  username: string;
  joinedAt: number;
  lastSeen: number;
  loggedOut: boolean;
  connected: boolean;
}

export interface RatingChange {
  username: string;
  before: number;
  after: number;
  delta: number;
}

export interface ChessRoomState {
  status: 'waiting' | 'playing' | 'finished';
  game: ChessGame | null;
  /** userId per colour; 'ai' for computer */
  colors: Record<Color, string | null>;
  /** usernames per colour captured at game start, so a player who leaves is still shown by name */
  names: Record<Color, string | null>;
  ready: Set<string>;
  drawOffer: Color | null;
  result: (ChessResult & { settled: boolean; ratingChanges: RatingChange[] }) | null;
}

export interface Room {
  id: string;
  game: GameKind;
  mode: Mode;
  hostName: string;
  members: Member[];
  version: number;
  chess?: ChessRoomState;
  /** poker table state (attached by poker module) */
  poker?: unknown;
}

export interface ChessSettlement {
  winnerUserId: string | null;
  loserUserId: string | null;
  drawUserIds: string[];
}

export interface RoomHooks {
  settleChess(s: ChessSettlement): Promise<RatingChange[]>;
  onError(msg: string, err: unknown, roomId: string): void;
}

const AI_DELAY_MS = 500;
const OFFLINE_AFTER_MS = 10_000;

function roomId() {
  let s = '';
  for (let i = 0; i < 10; i++) s += randomInt(36).toString(36);
  return s;
}

export class RoomManager {
  rooms = new Map<string, Room>();
  userRoom = new Map<string, string>();
  listVersion = 1;
  private timer: NodeJS.Timeout | null = null;
  aiDelayMs = AI_DELAY_MS;

  constructor(private hooks: RoomHooks) {}

  start() {
    this.timer = setInterval(() => this.scanPresence(), 2000);
    this.timer.unref();
  }
  stop() {
    if (this.timer) clearInterval(this.timer);
  }

  bump(room: Room, listToo = false) {
    room.version++;
    if (listToo) this.listVersion++;
  }

  scanPresence(now = Date.now()) {
    for (const room of this.rooms.values()) {
      let changed = false;
      for (const m of room.members) {
        const c = !m.loggedOut && now - m.lastSeen <= OFFLINE_AFTER_MS;
        if (c !== m.connected) {
          m.connected = c;
          changed = true;
        }
      }
      if (changed) this.bump(room);
    }
  }

  get(id: string): Room {
    const r = this.rooms.get(id);
    if (!r) throw new ApiError(404, 'NOT_FOUND', '房间不存在或已关闭');
    return r;
  }

  member(room: Room, userId: string): Member {
    const m = room.members.find((x) => x.userId === userId);
    if (!m) throw new ApiError(403, 'FORBIDDEN', '你不在这个房间中');
    return m;
  }

  capacity(room: Room) {
    if (room.game === 'poker') return 9;
    return room.mode === 'ai' ? 1 : 2;
  }

  playerCount(room: Room) {
    return room.members.length + (room.game === 'poker' ? this.extraSeats(room) : 0);
  }

  /** overridden by poker module to count bots */
  extraSeats: (room: Room) => number = () => 0;

  private ensureFree(userId: string) {
    const cur = this.userRoom.get(userId);
    if (cur) throw new ApiError(409, 'ALREADY_IN_ROOM', '你已在另一个房间中，请先离开该房间', { roomId: cur });
  }

  private newMember(userId: string, username: string): Member {
    const now = Date.now();
    return { userId, username, joinedAt: now, lastSeen: now, loggedOut: false, connected: true };
  }

  create(userId: string, username: string, game: GameKind, mode: Mode): Room {
    this.ensureFree(userId);
    const room: Room = { id: roomId(), game, mode: game === 'poker' ? 'online' : mode, hostName: username, members: [], version: 1 };
    room.members.push(this.newMember(userId, username));
    if (game === 'chess') {
      room.chess = { status: 'waiting', game: null, colors: { red: null, black: null }, names: { red: null, black: null }, ready: new Set(), drawOffer: null, result: null };
      if (room.mode === 'ai') this.startChess(room, userId);
    }
    this.rooms.set(room.id, room);
    this.userRoom.set(userId, room.id);
    this.onMemberJoined?.(room, userId);
    this.listVersion++;
    return room;
  }

  onMemberJoined?: (room: Room, userId: string) => void;
  onMemberLeaving?: (room: Room, userId: string) => void;

  join(userId: string, username: string, id: string): Room {
    const room = this.get(id);
    if (room.members.some((m) => m.userId === userId)) return room;
    if (room.mode === 'ai') throw new ApiError(403, 'FORBIDDEN', '人机对战房间不能加入');
    this.ensureFree(userId);
    if (this.playerCount(room) >= this.capacity(room)) throw new ApiError(409, 'ROOM_FULL', '房间已满');
    room.members.push(this.newMember(userId, username));
    this.userRoom.set(userId, room.id);
    this.onMemberJoined?.(room, userId);
    this.bump(room, true);
    return room;
  }

  leave(userId: string, id: string) {
    const room = this.get(id);
    this.member(room, userId);
    if (room.chess) {
      const c = room.chess;
      if (c.status === 'playing' && c.game) {
        const color = this.colorOf(room, userId);
        if (color) this.finishChess(room, { winner: other(color), reason: 'left' });
      }
      c.ready.delete(userId);
    }
    this.onMemberLeaving?.(room, userId);
    room.members = room.members.filter((m) => m.userId !== userId);
    this.userRoom.delete(userId);
    if (room.members.length === 0) {
      this.rooms.delete(room.id);
      this.onRoomClosed?.(room);
    } else if (!room.members.some((m) => m.username === room.hostName)) {
      room.hostName = room.members[0].username;
    }
    this.bump(room, true);
  }
  onRoomClosed?: (room: Room) => void;

  touch(room: Room, userId: string) {
    const m = this.member(room, userId);
    m.lastSeen = Date.now();
    m.loggedOut = false;
    if (!m.connected) {
      m.connected = true;
      this.bump(room);
    }
  }

  markLoggedOut(userId: string) {
    const id = this.userRoom.get(userId);
    if (!id) return;
    const room = this.rooms.get(id);
    const m = room?.members.find((x) => x.userId === userId);
    if (room && m) {
      m.loggedOut = true;
      if (m.connected) {
        m.connected = false;
        this.bump(room);
      }
    }
  }

  list() {
    const rooms = [...this.rooms.values()]
      .filter((r) => r.mode !== 'ai')
      .map((r) => {
        const playerCount = this.playerCount(r);
        const capacity = this.capacity(r);
        const playing = r.game === 'chess' ? r.chess!.status === 'playing' : this.pokerPlaying(r);
        return {
          id: r.id,
          game: r.game,
          host: r.hostName,
          members: r.members.map((m) => m.username),
          playerCount,
          capacity,
          full: playerCount >= capacity,
          status: playing ? ('playing' as const) : ('waiting' as const),
        };
      });
    return { version: this.listVersion, rooms };
  }
  pokerPlaying: (room: Room) => boolean = () => false;

  // ---------------- chess ----------------

  colorOf(room: Room, userId: string): Color | null {
    const c = room.chess!;
    if (c.colors.red === userId) return 'red';
    if (c.colors.black === userId) return 'black';
    return null;
  }

  private startChess(room: Room, firstUserId: string, secondUserId?: string) {
    const c = room.chess!;
    if (room.mode === 'ai') c.colors = { red: firstUserId, black: 'ai' };
    else {
      const flip = randomInt(2) === 0;
      c.colors = flip ? { red: firstUserId, black: secondUserId! } : { red: secondUserId!, black: firstUserId };
    }
    const nameOf = (id: string | null) => (id === 'ai' ? '电脑' : (room.members.find((m) => m.userId === id)?.username ?? null));
    c.names = { red: nameOf(c.colors.red), black: nameOf(c.colors.black) };
    c.game = newGame();
    c.status = 'playing';
    c.ready.clear();
    c.drawOffer = null;
    c.result = null;
    this.listVersion++;
  }

  chessStart(room: Room, userId: string) {
    const c = this.requireChess(room);
    if (c.status === 'playing') throw illegal('对局已在进行中');
    if (room.mode === 'ai') {
      this.startChess(room, userId);
    } else {
      c.ready.add(userId);
      const ids = room.members.map((m) => m.userId);
      if (ids.length === 2 && ids.every((id) => c.ready.has(id))) this.startChess(room, ids[0], ids[1]);
    }
    this.bump(room);
  }

  private requireChess(room: Room): ChessRoomState {
    if (!room.chess) throw illegal('这不是象棋房间');
    return room.chess;
  }

  private requirePlaying(room: Room, userId: string): { c: ChessRoomState; color: Color } {
    const c = this.requireChess(room);
    if (c.status !== 'playing' || !c.game) throw illegal(c.status === 'finished' ? '对局已结束' : '对局尚未开始');
    const color = this.colorOf(room, userId);
    if (!color) throw illegal('你不是本局的对局者');
    return { c, color };
  }

  chessMove(room: Room, userId: string, from: Pos, to: Pos) {
    const { c, color } = this.requirePlaying(room, userId);
    const r = makeMove(c.game!, color, from, to);
    if (!r.ok) throw illegal(r.error);
    c.drawOffer = null;
    this.afterChessMove(room);
  }

  private afterChessMove(room: Room) {
    const c = room.chess!;
    const g = c.game!;
    if (g.result) this.finishChess(room, g.result);
    this.bump(room);
    if (!g.result && room.mode === 'ai' && c.colors[g.turn] === 'ai') {
      const gameRef = g;
      setTimeout(() => {
        if (c.game !== gameRef || gameRef.result || c.status !== 'playing') return;
        const m = chooseMove(gameRef.board, gameRef.turn);
        if (!m) return;
        makeMove(gameRef, gameRef.turn, m.from, m.to);
        this.afterChessMove(room);
      }, this.aiDelayMs);
    }
  }

  chessResign(room: Room, userId: string) {
    const { color } = this.requirePlaying(room, userId);
    this.finishChess(room, { winner: other(color), reason: 'resign' });
    this.bump(room);
  }

  chessDrawOffer(room: Room, userId: string) {
    const { c, color } = this.requirePlaying(room, userId);
    if (room.mode === 'ai') throw illegal('人机对局不能提和');
    if (c.drawOffer) throw illegal('已有待回应的提和');
    c.drawOffer = color;
    this.bump(room);
  }

  chessDrawResponse(room: Room, userId: string, accept: boolean) {
    const { c, color } = this.requirePlaying(room, userId);
    if (!c.drawOffer || c.drawOffer === color) throw illegal('没有需要你回应的提和');
    c.drawOffer = null;
    if (accept) this.finishChess(room, { winner: null, reason: 'agreed-draw' });
    this.bump(room);
  }

  finishChess(room: Room, result: ChessResult) {
    const c = room.chess!;
    if (c.game && !c.game.result) c.game.result = result;
    c.status = 'finished';
    c.drawOffer = null;
    c.ready.clear();
    c.result = { ...result, settled: false, ratingChanges: [] };
    this.listVersion++;
    const human = (id: string | null) => (id && id !== 'ai' ? id : null);
    const s: ChessSettlement = { winnerUserId: null, loserUserId: null, drawUserIds: [] };
    if (result.winner) {
      s.winnerUserId = human(c.colors[result.winner]);
      s.loserUserId = human(c.colors[other(result.winner)]);
    } else {
      s.drawUserIds = [human(c.colors.red), human(c.colors.black)].filter((x): x is string => !!x);
    }
    const target = c.result;
    this.hooks
      .settleChess(s)
      .then((changes) => {
        target.settled = true;
        target.ratingChanges = changes;
        this.bump(room);
      })
      .catch((e) => this.hooks.onError('结算写库失败', e, room.id));
  }
}
