import Fastify, { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import cookie from '@fastify/cookie';
import fastifyStatic from '@fastify/static';
import { existsSync } from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import type { Config } from './config.js';
import { Db, UserRow, migrate, tx, userSummary, withRetry } from './db.js';
import { DUMMY_HASH, hashPassword, newToken, tokenHash, validatePassword, validateUsername, verifyPassword } from './auth.js';
import { ApiError, RatingChange, Room, RoomManager } from './rooms.js';
import { chessView } from './views.js';
import { PokerRooms } from './poker-room.js';
import { isCard } from './games/poker/cards.js';
import { Board, Color, PieceType, idx, originType, setPosition } from './games/chess/engine.js';

const SESSION_DAYS = 30;
const SESSION_CACHE_MS = 60_000;

declare module 'fastify' {
  interface FastifyRequest {
    user?: { id: string; username: string };
  }
}

export interface AppOptions {
  cfg: Config;
  db: Db;
  webRoot?: string;
  logger?: boolean;
}

const posSchema = {
  type: 'object',
  additionalProperties: false,
  required: ['x', 'y'],
  properties: { x: { type: 'integer', minimum: 0, maximum: 8 }, y: { type: 'integer', minimum: 0, maximum: 9 } },
};
const emptyBody = { type: 'object', additionalProperties: false, properties: {} };
const roomParams = { type: 'object', required: ['roomId'], properties: { roomId: { type: 'string', pattern: '^[a-z0-9]{1,20}$' } } };

export async function buildApp(opts: AppOptions): Promise<{ app: FastifyInstance; rooms: RoomManager; poker: PokerRooms }> {
  const { cfg, db } = opts;
  await migrate(db, cfg.schema);

  const app = Fastify({
    logger: opts.logger === false ? false : {
      formatters: { level: (label) => ({ level: label }) },
      serializers: {
        req: (req) => ({ method: req.method, url: req.routeOptions?.url ?? '' }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    },
    ajv: { customOptions: { removeAdditional: false, coerceTypes: false } },
  });
  await app.register(cookie);

  const rooms = new RoomManager({
    settleChess: (s) =>
      withRetry(
        () =>
          tx(db, async (c) => {
            const out: RatingChange[] = [];
            const apply = async (userId: string, kind: 'win' | 'loss' | 'draw') => {
              const before = await c.query<UserRow>('SELECT * FROM users WHERE id = $1 FOR UPDATE', [userId]);
              if (!before.rows[0]) return;
              const sql =
                kind === 'win'
                  ? 'UPDATE users SET chess_rating = chess_rating + 10, chess_wins = chess_wins + 1 WHERE id = $1 RETURNING chess_rating'
                  : kind === 'loss'
                    ? 'UPDATE users SET chess_rating = GREATEST(chess_rating - 10, 0), chess_losses = chess_losses + 1 WHERE id = $1 RETURNING chess_rating'
                    : 'UPDATE users SET chess_draws = chess_draws + 1 WHERE id = $1 RETURNING chess_rating';
              const after = await c.query<{ chess_rating: number }>(sql, [userId]);
              const b = before.rows[0].chess_rating, a = after.rows[0].chess_rating;
              out.push({ username: before.rows[0].username, before: b, after: a, delta: a - b });
            };
            if (s.winnerUserId) await apply(s.winnerUserId, 'win');
            if (s.loserUserId) await apply(s.loserUserId, 'loss');
            for (const id of s.drawUserIds) await apply(id, 'draw');
            return out;
          }),
        (e, n) => app.log.warn({ err: e, attempt: n }, '结算写库重试'),
      ),
    onError: (msg, err, roomId) => app.log.error({ err, roomId }, msg),
  });
  rooms.start();
  const poker = new PokerRooms(rooms, {
    settle: (deltas) =>
      withRetry(
        () =>
          tx(db, async (c) => {
            const out = new Map<string, number>();
            for (const d of deltas) {
              const r = await c.query<{ poker_balance: string }>(
                'UPDATE users SET poker_balance = poker_balance + $2 WHERE id = $1 RETURNING poker_balance',
                [d.userId, d.delta],
              );
              if (r.rows[0]) out.set(d.userId, Number(r.rows[0].poker_balance));
            }
            return out;
          }),
        (e, n) => app.log.warn({ err: e, attempt: n }, '结算写库重试'),
      ),
    balances: async (ids) => {
      const r = await db.query<{ id: string; poker_balance: string }>('SELECT id, poker_balance FROM users WHERE id = ANY($1::bigint[])', [ids]);
      return new Map(r.rows.map((x) => [String(x.id), Number(x.poker_balance)]));
    },
    onError: (msg, err, roomId) => app.log.error({ err, roomId }, msg),
  });
  poker.start();
  app.addHook('onClose', async () => {
    rooms.stop();
    poker.stop();
  });

  // ---------- helpers ----------
  const sessionCache = new Map<string, { user: { id: string; username: string }; at: number }>();

  async function currentUser(req: FastifyRequest) {
    const token = req.cookies.sid;
    if (!token) return null;
    const h = tokenHash(token);
    const cached = sessionCache.get(h);
    if (cached && Date.now() - cached.at < SESSION_CACHE_MS) return cached.user;
    const r = await db.query<{ id: string; username: string }>(
      'SELECT u.id, u.username FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()',
      [h],
    );
    if (!r.rows[0]) {
      sessionCache.delete(h);
      return null;
    }
    const user = { id: String(r.rows[0].id), username: r.rows[0].username };
    sessionCache.set(h, { user, at: Date.now() });
    return user;
  }

  async function requireUser(req: FastifyRequest) {
    const u = await currentUser(req);
    if (!u) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
    req.user = u;
    return u;
  }

  async function loadUser(id: string) {
    const r = await db.query<UserRow>('SELECT * FROM users WHERE id = $1', [id]);
    return r.rows[0];
  }

  app.setErrorHandler((err: Error & { validation?: unknown; statusCode?: number; validationContext?: string }, req, reply) => {
    if (err instanceof ApiError) {
      return reply.status(err.status).send({ error: { code: err.code, message: err.message, ...err.extra } });
    }
    if (err.validation) {
      return reply.status(400).send({ error: { code: 'VALIDATION_FAILED', message: '请求格式不正确', field: err.validationContext ?? null } });
    }
    if (err.statusCode === 415) {
      return reply.status(415).send({ error: { code: 'UNSUPPORTED_MEDIA_TYPE', message: '请求需为 JSON' } });
    }
    if (err.statusCode && err.statusCode < 500) {
      return reply.status(err.statusCode).send({ error: { code: 'VALIDATION_FAILED', message: '请求格式不正确' } });
    }
    req.log.error({ err }, '未处理的异常');
    return reply.status(500).send({ error: { code: 'INTERNAL', message: '服务器出错，请稍后再试' } });
  });

  // Write requests must be JSON (TD-06, CSRF).
  app.addHook('preValidation', async (req) => {
    if ((req.method === 'POST' || req.method === 'DELETE') && req.url.startsWith('/api/')) {
      const ct = req.headers['content-type'] ?? '';
      if (!ct.startsWith('application/json')) throw new ApiError(415, 'UNSUPPORTED_MEDIA_TYPE', '请求需为 JSON');
    }
  });

  // ---------- health ----------
  app.get('/healthz', async (_req, reply) => {
    try {
      await db.query('SELECT 1');
      return { status: 'ok' };
    } catch {
      return reply.status(503).send({ status: 'db-unavailable' });
    }
  });

  // ---------- auth ----------
  const credBody = {
    type: 'object',
    required: ['username', 'password'],
    additionalProperties: false,
    properties: { username: { type: 'string' }, password: { type: 'string' } },
  };

  app.post<{ Body: { username: string; password: string } }>('/api/auth/register', { schema: { body: credBody } }, async (req, reply) => {
    const { username, password } = req.body;
    const ue = validateUsername(username);
    if (ue) throw new ApiError(400, 'VALIDATION_FAILED', ue, { field: 'username' });
    const pe = validatePassword(password);
    if (pe) throw new ApiError(400, 'VALIDATION_FAILED', pe, { field: 'password' });
    const hash = await hashPassword(password);
    const r = await db.query<UserRow>(
      'INSERT INTO users (username, password_hash) VALUES ($1, $2) ON CONFLICT (username) DO NOTHING RETURNING *',
      [username, hash],
    );
    if (!r.rows[0]) throw new ApiError(409, 'USERNAME_TAKEN', '用户名已存在');
    return reply.status(201).send({ user: userSummary(r.rows[0]) });
  });

  app.post<{ Body: { username: string; password: string } }>('/api/auth/login', { schema: { body: credBody } }, async (req, reply) => {
    const { username, password } = req.body;
    const r = await db.query<UserRow>('SELECT * FROM users WHERE username = $1', [username]);
    const u = r.rows[0];
    const ok = await verifyPassword(password, u ? u.password_hash : DUMMY_HASH);
    if (!u || !ok) throw new ApiError(401, 'INVALID_CREDENTIALS', '用户名或密码错误');
    const token = newToken();
    await db.query(`INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '${SESSION_DAYS} days')`, [
      tokenHash(token),
      u.id,
    ]);
    reply.setCookie('sid', token, { httpOnly: true, secure: true, sameSite: 'lax', path: '/', maxAge: SESSION_DAYS * 86400 });
    return { user: userSummary(u), currentRoomId: rooms.userRoom.get(String(u.id)) ?? null };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies.sid;
    if (token) {
      const u = await currentUser(req);
      if (u) rooms.markLoggedOut(u.id);
      const h = tokenHash(token);
      sessionCache.delete(h);
      await db.query('DELETE FROM sessions WHERE token_hash = $1', [h]);
    }
    reply.clearCookie('sid', { path: '/' });
    return reply.status(204).send();
  });

  app.get('/api/me', async (req) => {
    const u = await requireUser(req);
    const row = await loadUser(u.id);
    if (!row) throw new ApiError(401, 'UNAUTHENTICATED', '请先登录');
    return { user: userSummary(row), currentRoomId: rooms.userRoom.get(u.id) ?? null };
  });

  app.get('/api/leaderboard', async () => {
    const r = await db.query<{ rank: string; username: string; chess_rating: number }>(
      'SELECT RANK() OVER (ORDER BY chess_rating DESC) AS rank, username, chess_rating FROM users ORDER BY chess_rating DESC, username COLLATE "C" LIMIT 50',
    );
    return { entries: r.rows.map((x) => ({ rank: Number(x.rank), username: x.username, chessRating: x.chess_rating })) };
  });

  // ---------- rooms ----------
  function roomView(room: Room, userId: string) {
    const base = {
      roomId: room.id,
      game: room.game,
      mode: room.mode,
      version: room.version,
      host: room.hostName,
      members: room.members.map((m) => ({ username: m.username, connected: m.connected })),
    };
    if (room.game === 'chess') return { ...base, chess: chessView(rooms, room, userId) };
    return { ...base, poker: poker.view(room, userId) };
  }

  app.get<{ Querystring: { since?: string } }>('/api/rooms', async (req, reply) => {
    const since = req.query.since;
    if (since !== undefined && Number(since) === rooms.listVersion) return reply.status(204).send();
    return rooms.list();
  });

  app.post<{ Body: { game: 'chess' | 'poker'; mode?: 'online' | 'ai' } }>(
    '/api/rooms',
    {
      schema: {
        body: {
          type: 'object',
          required: ['game'],
          additionalProperties: false,
          properties: { game: { enum: ['chess', 'poker'] }, mode: { enum: ['online', 'ai'] } },
        },
      },
    },
    async (req, reply) => {
      const u = await requireUser(req);
      const { game, mode } = req.body;
      if (game === 'chess' && !mode) throw new ApiError(400, 'VALIDATION_FAILED', '请选择对局方式', { field: 'mode' });
      const room = rooms.create(u.id, u.username, game, mode ?? 'online');
      return reply.status(201).send({ roomId: room.id });
    },
  );

  app.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/join', { schema: { params: roomParams, body: emptyBody } }, async (req) => {
    const u = await requireUser(req);
    const room = rooms.join(u.id, u.username, req.params.roomId);
    return { roomId: room.id };
  });

  app.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/leave', { schema: { params: roomParams, body: emptyBody } }, async (req, reply) => {
    const u = await requireUser(req);
    rooms.leave(u.id, req.params.roomId);
    return reply.status(204).send();
  });

  app.get<{ Params: { roomId: string }; Querystring: { since?: string } }>(
    '/api/rooms/:roomId/state',
    { schema: { params: roomParams } },
    async (req, reply) => {
      const u = await requireUser(req);
      const room = rooms.get(req.params.roomId);
      rooms.touch(room, u.id);
      if (req.query.since !== undefined && Number(req.query.since) === room.version) return reply.status(204).send();
      return roomView(room, u.id);
    },
  );

  async function roomAction(req: FastifyRequest<{ Params: { roomId: string } }>, fn: (room: Room, userId: string) => void) {
    const u = await requireUser(req);
    const room = rooms.get(req.params.roomId);
    rooms.member(room, u.id);
    rooms.touch(room, u.id);
    fn(room, u.id);
    return roomView(room, u.id);
  }

  app.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/chess/start', { schema: { params: roomParams, body: emptyBody } }, (req) =>
    roomAction(req, (room, uid) => rooms.chessStart(room, uid)),
  );
  app.post<{ Params: { roomId: string }; Body: { from: { x: number; y: number }; to: { x: number; y: number } } }>(
    '/api/rooms/:roomId/chess/move',
    {
      schema: {
        params: roomParams,
        body: { type: 'object', required: ['from', 'to'], additionalProperties: false, properties: { from: posSchema, to: posSchema } },
      },
    },
    (req) => roomAction(req, (room, uid) => rooms.chessMove(room, uid, req.body.from, req.body.to)),
  );
  app.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/chess/resign', { schema: { params: roomParams, body: emptyBody } }, (req) =>
    roomAction(req, (room, uid) => rooms.chessResign(room, uid)),
  );
  app.post<{ Params: { roomId: string } }>('/api/rooms/:roomId/chess/draw-offer', { schema: { params: roomParams, body: emptyBody } }, (req) =>
    roomAction(req, (room, uid) => rooms.chessDrawOffer(room, uid)),
  );
  app.post<{ Params: { roomId: string }; Body: { accept: boolean } }>(
    '/api/rooms/:roomId/chess/draw-response',
    {
      schema: {
        params: roomParams,
        body: { type: 'object', required: ['accept'], additionalProperties: false, properties: { accept: { type: 'boolean' } } },
      },
    },
    (req) => roomAction(req, (room, uid) => rooms.chessDrawResponse(room, uid, req.body.accept)),
  );

  app.post<{ Params: { roomId: string }; Body: { type: 'fold' | 'check' | 'call' | 'raise' | 'allin'; amount?: number } }>(
    '/api/rooms/:roomId/poker/action',
    {
      schema: {
        params: roomParams,
        body: {
          type: 'object',
          required: ['type'],
          additionalProperties: false,
          properties: { type: { enum: ['fold', 'check', 'call', 'raise', 'allin'] }, amount: { type: 'integer', minimum: 0, maximum: 100000 } },
        },
      },
    },
    (req) =>
      roomAction(req, (room, uid) => {
        if (room.game !== 'poker') throw new ApiError(422, 'ILLEGAL_ACTION', '这不是德州扑克房间');
        if (req.body.type === 'raise' && req.body.amount === undefined) throw new ApiError(400, 'VALIDATION_FAILED', '请输入加注数额', { field: 'amount' });
        poker.action(room, uid, req.body.type, req.body.amount);
      }),
  );
  app.post<{ Params: { roomId: string }; Body: { seat?: number } }>(
    '/api/rooms/:roomId/poker/bots',
    {
      schema: {
        params: roomParams,
        body: { type: 'object', additionalProperties: false, properties: { seat: { type: 'integer', minimum: 0, maximum: 8 } } },
      },
    },
    (req) =>
      roomAction(req, (room) => {
        if (room.game !== 'poker') throw new ApiError(422, 'ILLEGAL_ACTION', '这不是德州扑克房间');
        poker.addBot(room, req.body.seat);
      }),
  );
  app.delete<{ Params: { roomId: string; seat: string } }>(
    '/api/rooms/:roomId/poker/bots/:seat',
    {
      schema: {
        params: { type: 'object', required: ['roomId', 'seat'], properties: { roomId: { type: 'string', pattern: '^[a-z0-9]{1,20}$' }, seat: { type: 'string', pattern: '^[0-8]$' } } },
      },
    },
    (req) =>
      roomAction(req, (room) => {
        if (room.game !== 'poker') throw new ApiError(422, 'ILLEGAL_ACTION', '这不是德州扑克房间');
        poker.removeBot(room, Number(req.params.seat));
      }),
  );

  // ---------- test hooks (TD-18) ----------
  if (cfg.testHooksToken) {
    const expected = Buffer.from(cfg.testHooksToken);
    const checkToken = async (req: FastifyRequest, reply: FastifyReply) => {
      const got = Buffer.from(String(req.headers['x-test-hooks-token'] ?? ''));
      if (got.length !== expected.length || !timingSafeEqual(got, expected)) {
        return reply.status(404).send({ error: { code: 'NOT_FOUND', message: 'Not Found' } });
      }
    };
    app.post<{
      Params: { roomId: string };
      Body: { pieces: { x: number; y: number; color: Color; type: PieceType; revealed: boolean }[]; turn: Color };
    }>(
      '/api/test/rooms/:roomId/chess/position',
      {
        preHandler: checkToken,
        schema: {
          params: roomParams,
          body: {
            type: 'object',
            required: ['pieces', 'turn'],
            additionalProperties: false,
            properties: {
              turn: { enum: ['red', 'black'] },
              pieces: {
                type: 'array',
                maxItems: 90,
                items: {
                  type: 'object',
                  required: ['x', 'y', 'color', 'type', 'revealed'],
                  additionalProperties: false,
                  properties: {
                    x: { type: 'integer', minimum: 0, maximum: 8 },
                    y: { type: 'integer', minimum: 0, maximum: 9 },
                    color: { enum: ['red', 'black'] },
                    type: { enum: ['king', 'advisor', 'elephant', 'horse', 'chariot', 'cannon', 'soldier'] },
                    revealed: { type: 'boolean' },
                  },
                },
              },
            },
          },
        },
      },
      async (req) => {
        const room = rooms.get(req.params.roomId);
        const c = room.chess;
        if (!c || c.status !== 'playing' || !c.game) throw new ApiError(400, 'VALIDATION_FAILED', '只能在对局进行中设置局面');
        const board: Board = new Array(90).fill(null);
        const kings = { red: 0, black: 0 };
        for (const p of req.body.pieces) {
          if (board[idx(p.x, p.y)]) throw new ApiError(400, 'VALIDATION_FAILED', '坐标重复', { field: 'pieces' });
          if (p.type === 'king') {
            if (!p.revealed) throw new ApiError(400, 'VALIDATION_FAILED', '将帅必须正面朝上', { field: 'pieces' });
            kings[p.color]++;
          }
          if (!p.revealed && !originType(p.x, p.y, p.color))
            throw new ApiError(400, 'VALIDATION_FAILED', '暗子必须位于本方开局位置', { field: 'pieces' });
          board[idx(p.x, p.y)] = { color: p.color, type: p.type, revealed: p.revealed };
        }
        if (kings.red !== 1 || kings.black !== 1) throw new ApiError(400, 'VALIDATION_FAILED', '每方必须恰好一个将帅', { field: 'pieces' });
        setPosition(c.game, board, req.body.turn);
        c.game.captured = [];
        c.drawOffer = null;
        rooms.bump(room);
        return { ok: true };
      },
    );
    app.post<{ Params: { roomId: string }; Body: { deck?: string[]; buttonSeat?: number } }>(
      '/api/test/rooms/:roomId/poker/next-hand',
      {
        preHandler: checkToken,
        schema: {
          params: roomParams,
          body: {
            type: 'object',
            additionalProperties: false,
            properties: {
              deck: { type: 'array', maxItems: 52, items: { type: 'string' } },
              buttonSeat: { type: 'integer', minimum: 0, maximum: 8 },
            },
          },
        },
      },
      async (req) => {
        const room = rooms.get(req.params.roomId);
        if (room.game !== 'poker') throw new ApiError(400, 'VALIDATION_FAILED', '不是德州扑克房间');
        const deck = req.body.deck;
        if (deck && (!deck.every(isCard) || new Set(deck).size !== deck.length))
          throw new ApiError(400, 'VALIDATION_FAILED', '牌堆有重复或非法的牌', { field: 'deck' });
        poker.setNextHand(room, deck, req.body.buttonSeat);
        return { ok: true };
      },
    );
  }

  // ---------- static web app ----------
  const webRoot = opts.webRoot;
  if (webRoot && existsSync(webRoot)) {
    await app.register(fastifyStatic, { root: webRoot, wildcard: false });
    app.setNotFoundHandler((req, reply) => {
      if (req.url.startsWith('/api/')) return reply.status(404).send({ error: { code: 'NOT_FOUND', message: '接口不存在' } });
      return reply.type('text/html').sendFile('index.html');
    });
  }

  return { app, rooms, poker };
}
