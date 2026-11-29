import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_TOKEN, TestServer, registered, startServer, waitFor } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => s?.close());

const hook = { 'x-test-hooks-token': TEST_TOKEN };

async function onlineGame() {
  const a = await registered(s.base, 'a');
  const b = await registered(s.base, 'b');
  const id = (await a.post('/api/rooms', { game: 'chess', mode: 'online' })).body.roomId;
  expect((await b.post(`/api/rooms/${id}/join`)).status).toBe(200);
  await a.post(`/api/rooms/${id}/chess/start`);
  const st = await b.post(`/api/rooms/${id}/chess/start`);
  expect(st.body.chess.status).toBe('playing');
  const red = st.body.chess.myColor === 'red' ? b : a;
  const black = red === a ? b : a;
  return { a, b, id, red, black };
}

describe('lobby and rooms (AC-3, AC-16)', () => {
  it('B sees A\'s room with its game type, joins, both see each other; third user is rejected', async () => {
    const a = await registered(s.base, 'a');
    const b = await registered(s.base, 'b');
    const c = await registered(s.base, 'c');
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'online' })).body.roomId;
    let list = (await b.get('/api/rooms')).body;
    expect(list.rooms.find((r: { id: string }) => r.id === id)).toMatchObject({ game: 'chess', host: a.username, playerCount: 1, capacity: 2, full: false });
    await b.post(`/api/rooms/${id}/join`);
    list = (await c.get('/api/rooms')).body;
    expect(list.rooms.find((r: { id: string }) => r.id === id)).toMatchObject({ full: true, playerCount: 2 });
    const third = await c.post(`/api/rooms/${id}/join`);
    expect(third.status).toBe(409);
    expect(third.body.error.code).toBe('ROOM_FULL');
    const va = (await a.get(`/api/rooms/${id}/state`)).body;
    const vb = (await b.get(`/api/rooms/${id}/state`)).body;
    expect(va.members.map((m: { username: string }) => m.username)).toEqual([a.username, b.username]);
    expect(vb.members.map((m: { username: string }) => m.username)).toEqual([a.username, b.username]);
    expect((await c.get(`/api/rooms/${id}/state`)).status).toBe(403);
    // one room at a time
    const again = await a.post('/api/rooms', { game: 'poker' });
    expect(again.body.error).toMatchObject({ code: 'ALREADY_IN_ROOM', roomId: id });
    expect((await a.get('/api/me')).body.currentRoomId).toBe(id);
    // since-polling
    const v = (await a.get('/api/rooms')).body.version;
    expect((await a.get(`/api/rooms?since=${v}`)).status).toBe(204);
    await a.post(`/api/rooms/${id}/leave`);
    await b.post(`/api/rooms/${id}/leave`);
    expect((await c.get('/api/rooms')).body.rooms.find((r: { id: string }) => r.id === id)).toBeUndefined();
  });

  it('ai rooms are not listed and cannot be joined', async () => {
    const a = await registered(s.base);
    const b = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'ai' })).body.roomId;
    expect((await b.get('/api/rooms')).body.rooms.find((r: { id: string }) => r.id === id)).toBeUndefined();
    expect((await b.post(`/api/rooms/${id}/join`)).body.error.code).toBe('FORBIDDEN');
    await a.post(`/api/rooms/${id}/leave`);
  });
});

describe('online blind chess (AC-4, AC-6, AC-7, AC-9, AC-11, AC-12, AC-17)', () => {
  it('opening view hides identities; first move by opening-square type reveals for both', async () => {
    const { red, black, id } = await onlineGame();
    const v = (await black.get(`/api/rooms/${id}/state`)).body.chess;
    expect(v.board).toHaveLength(32);
    const hidden = v.board.filter((p: { revealed: boolean }) => !p.revealed);
    expect(hidden).toHaveLength(30);
    expect(hidden.every((p: { type: unknown }) => p.type === null)).toBe(true);
    expect(v.board.filter((p: { type: string }) => p.type === 'king')).toHaveLength(2);
    expect(v.turn).toBe('red');
    // not black's turn
    expect((await black.post(`/api/rooms/${id}/chess/move`, { from: { x: 1, y: 9 }, to: { x: 2, y: 7 } })).status).toBe(422);
    // horse-square piece may not move straight
    const bad = await red.post(`/api/rooms/${id}/chess/move`, { from: { x: 1, y: 0 }, to: { x: 1, y: 1 } });
    expect(bad.body.error.code).toBe('ILLEGAL_ACTION');
    const ok = await red.post(`/api/rooms/${id}/chess/move`, { from: { x: 1, y: 0 }, to: { x: 2, y: 2 } });
    expect(ok.status).toBe(200);
    const after = (await black.get(`/api/rooms/${id}/state`)).body.chess;
    const moved = after.board.find((p: { x: number; y: number }) => p.x === 2 && p.y === 2);
    expect(moved.revealed).toBe(true);
    expect(moved.type).toBe(after.lastMove.revealedType);
    expect(after.turn).toBe('black');
    const raw = JSON.stringify(after);
    expect(raw).not.toContain('deck');
    await red.post(`/api/rooms/${id}/leave`);
    await black.post(`/api/rooms/${id}/leave`);
  });

  it('checkmate ends the game and settles ratings (+10 / -10, floor 0)', async () => {
    const { red, black, id } = await onlineGame();
    await s.db.query('UPDATE users SET chess_rating = 5 WHERE username = $1', [black.username]);
    const pos = await red.post(
      `/api/test/rooms/${id}/chess/position`,
      {
        turn: 'red',
        pieces: [
          { x: 4, y: 0, color: 'red', type: 'king', revealed: true },
          { x: 0, y: 8, color: 'red', type: 'chariot', revealed: true },
          { x: 1, y: 7, color: 'red', type: 'chariot', revealed: true },
          { x: 3, y: 9, color: 'black', type: 'king', revealed: true },
        ],
      },
      hook,
    );
    expect(pos.status).toBe(200);
    await red.post(`/api/rooms/${id}/chess/move`, { from: { x: 1, y: 7 }, to: { x: 1, y: 9 } });
    const res = await waitFor(async () => {
      const v = (await black.get(`/api/rooms/${id}/state`)).body.chess;
      return v.result?.settled && v.result;
    });
    expect(res.winner).toBe('red');
    expect(res.reason).toBe('checkmate');
    const byName = Object.fromEntries(res.ratingChanges.map((r: { username: string }) => [r.username, r]));
    expect(byName[red.username]).toMatchObject({ before: 1000, after: 1010, delta: 10 });
    expect(byName[black.username]).toMatchObject({ before: 5, after: 0, delta: -5 });
    const me = (await black.get('/api/me')).body.user;
    expect(me.chessRating).toBe(0);
    expect(me.chessStats).toEqual({ wins: 0, losses: 1, draws: 0, total: 1 });
    const lb = (await black.get('/api/leaderboard')).body.entries;
    expect(lb.length).toBeLessThanOrEqual(50);
    await red.post(`/api/rooms/${id}/leave`);
    await black.post(`/api/rooms/${id}/leave`);
  });

  it('agreed draw: ratings unchanged, draws and total +1 for both (AC-12, AC-18)', async () => {
    const { red, black, id } = await onlineGame();
    const before = await Promise.all([red, black].map(async (u) => (await u.get('/api/me')).body.user));
    expect((await red.post(`/api/rooms/${id}/chess/draw-offer`)).status).toBe(200);
    expect((await black.post(`/api/rooms/${id}/chess/draw-response`, { accept: true })).status).toBe(200);
    const res = await waitFor(async () => {
      const v = (await red.get(`/api/rooms/${id}/state`)).body.chess;
      return v.result?.settled && v.result;
    });
    expect(res).toMatchObject({ winner: null, reason: 'agreed-draw' });
    for (const [i, u] of [red, black].entries()) {
      const me = (await u.get('/api/me')).body.user;
      expect(me.chessRating).toBe(before[i].chessRating);
      expect(me.chessStats).toEqual({ ...before[i].chessStats, draws: before[i].chessStats.draws + 1, total: before[i].chessStats.total + 1 });
      expect(res.ratingChanges.find((r: { username: string }) => r.username === u.username)).toMatchObject({ delta: 0 });
    }
    await red.post(`/api/rooms/${id}/leave`);
    await black.post(`/api/rooms/${id}/leave`);
  });

  it('leaderboard: highest rating first, equal ratings share a rank, at most 50 entries (AC-18)', async () => {
    const users = [];
    for (let i = 0; i < 4; i++) users.push(await registered(s.base, 'l'));
    // own users far above every other test user so they occupy the top ranks
    const ratings = [900_300, 900_200, 900_200, 900_100];
    for (const [i, u] of users.entries()) await s.db.query('UPDATE users SET chess_rating = $1 WHERE username = $2', [ratings[i], u.username]);
    // enough other users to exceed 50 entries
    const others = await s.db.query<{ n: string }>('SELECT count(*) AS n FROM users');
    for (let i = Number(others.rows[0].n); i < 55; i++) await registered(s.base, 'f');
    const lb = (await users[0].get('/api/leaderboard')).body.entries;
    expect(lb).toHaveLength(50);
    const top = lb.slice(0, 4);
    expect(top[0]).toEqual({ rank: 1, username: users[0].username, chessRating: 900_300 });
    expect(top.slice(1, 3).map((e: { username: string }) => e.username).sort()).toEqual([users[1].username, users[2].username].sort());
    expect(top.slice(1, 3).map((e: { rank: number; chessRating: number }) => [e.rank, e.chessRating])).toEqual([[2, 900_200], [2, 900_200]]);
    expect(top[3]).toEqual({ rank: 4, username: users[3].username, chessRating: 900_100 });
    for (let i = 1; i < lb.length; i++) {
      expect(lb[i].chessRating).toBeLessThanOrEqual(lb[i - 1].chessRating);
      expect(lb[i].rank).toBe(lb[i].chessRating === lb[i - 1].chessRating ? lb[i - 1].rank : i + 1);
    }
    for (const u of users) await s.db.query('UPDATE users SET chess_rating = 1000 WHERE username = $1', [u.username]);
  });

  it('resign, draw offer and leaving during a game', async () => {
    const { red, black, id } = await onlineGame();
    await red.post(`/api/rooms/${id}/chess/draw-offer`);
    expect((await black.get(`/api/rooms/${id}/state`)).body.chess.drawOffer).toEqual({ by: 'red' });
    await black.post(`/api/rooms/${id}/chess/draw-response`, { accept: false });
    await black.post(`/api/rooms/${id}/chess/resign`);
    let v = (await red.get(`/api/rooms/${id}/state`)).body.chess;
    expect(v.result).toMatchObject({ winner: 'red', reason: 'resign' });
    // new game in same room
    await red.post(`/api/rooms/${id}/chess/start`);
    v = (await black.post(`/api/rooms/${id}/chess/start`)).body.chess;
    expect(v.status).toBe('playing');
    await black.post(`/api/rooms/${id}/leave`);
    v = (await red.get(`/api/rooms/${id}/state`)).body.chess;
    expect(v.result.reason).toBe('left');
    expect(v.result.winner).toBe(v.myColor);
    await red.post(`/api/rooms/${id}/leave`);
  });
});

describe('versus computer (AC-10)', () => {
  it('computer replies with a legal move and the game can be finished', async () => {
    const a = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'ai' })).body.roomId;
    let v = (await a.get(`/api/rooms/${id}/state`)).body.chess;
    expect(v).toMatchObject({ status: 'playing', myColor: 'red', turn: 'red' });
    expect((await a.post(`/api/rooms/${id}/chess/draw-offer`)).status).toBe(422);
    await a.post(`/api/rooms/${id}/chess/move`, { from: { x: 1, y: 0 }, to: { x: 2, y: 2 } });
    v = await waitFor(async () => {
      const x = (await a.get(`/api/rooms/${id}/state`)).body.chess;
      return x.turn === 'red' && x;
    });
    expect(v.moveCount).toBe(2);
    expect(v.lastMove.color).toBe('black');
    // play random legal-ish moves until end is not deterministic; resign to finish
    await a.post(`/api/rooms/${id}/chess/resign`);
    v = await waitFor(async () => {
      const x = (await a.get(`/api/rooms/${id}/state`)).body.chess;
      return x.result?.settled && x;
    });
    expect(v.result.ratingChanges).toEqual([{ username: a.username, before: 1000, after: 990, delta: -10 }]);
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('AC-5: over 20 games the piece revealed from the red left-horse square is not always the same type', async () => {
    const a = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'ai' })).body.roomId;
    const types = new Set<string>();
    for (let i = 0; i < 20; i++) {
      if (i > 0) await a.post(`/api/rooms/${id}/chess/start`);
      const v = (await a.post(`/api/rooms/${id}/chess/move`, { from: { x: 1, y: 0 }, to: { x: 2, y: 2 } })).body.chess;
      types.add(v.lastMove.revealedType);
      await a.post(`/api/rooms/${id}/chess/resign`);
    }
    expect(types.size).toBeGreaterThan(1);
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('test hook requires the token', async () => {
    const a = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'ai' })).body.roomId;
    const r = await a.post(`/api/test/rooms/${id}/chess/position`, { turn: 'red', pieces: [] }, { 'x-test-hooks-token': 'nope' });
    expect(r.status).toBe(404);
    await a.post(`/api/rooms/${id}/leave`);
  });
});
