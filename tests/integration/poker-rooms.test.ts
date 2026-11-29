import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_TOKEN, TestServer, registered, startServer, waitFor } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => s?.close());

const hook = { 'x-test-hooks-token': TEST_TOKEN };
type Seat = { seat: number; occupant: null | { username: string; kind: string; balance: number; holeCards: string[] | null; inHand: boolean; leavingAfterHand: boolean } };

describe('texas hold\'em rooms (AC-3, AC-13, AC-14, AC-17, AC-19, AC-20)', () => {
  it('two humans play a scripted hand to showdown; split pot; balances settle and sum to zero', async () => {
    const a = await registered(s.base, 'a');
    const b = await registered(s.base, 'b');
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.roomId;
    const listed = (await b.get('/api/rooms')).body.rooms.find((r: { id: string }) => r.id === id);
    expect(listed).toMatchObject({ game: 'poker', capacity: 9, playerCount: 1, full: false });
    // seat 0 = a, seat 1 = b; button a (heads-up: a is SB and acts first). Deal order: b, a, b, a, board.
    expect((await a.post(`/api/test/rooms/${id}/poker/next-hand`, { deck: ['2c', '3d', '7h', '8s', 'As', 'Ks', 'Qs', 'Js', 'Ts'], buttonSeat: 0 }, hook)).status).toBe(200);
    await b.post(`/api/rooms/${id}/join`);
    const va = (await a.get(`/api/rooms/${id}/state`)).body;
    expect(va.members.map((m: { username: string }) => m.username)).toEqual([a.username, b.username]);
    let p = va.poker;
    expect(p.phase).toBe('preflop');
    expect(p.buttonSeat).toBe(0);
    expect(p.seats[0].occupant.holeCards).toEqual(['3d', '8s']);
    expect(p.seats[1].occupant.holeCards).toBeNull(); // AC-17
    expect(JSON.stringify(p)).not.toContain('"2c"');
    expect(p.myOptions).toMatchObject({ callAmount: 10, minRaiseTo: 40, maxRaiseTo: 1000 });
    expect((await b.post(`/api/rooms/${id}/poker/action`, { type: 'check' })).status).toBe(422);
    await a.post(`/api/rooms/${id}/poker/action`, { type: 'allin' });
    await b.post(`/api/rooms/${id}/poker/action`, { type: 'call' });
    p = await waitFor(async () => {
      const v = (await b.get(`/api/rooms/${id}/state`)).body.poker;
      return v.lastHand?.settled && v;
    });
    expect(p.lastHand.winners.map((w: { amount: number }) => w.amount)).toEqual([1000, 1000]);
    expect(p.lastHand.showdown).toHaveLength(2);
    expect(p.lastHand.deltas.reduce((x: number, d: { delta: number }) => x + d.delta, 0)).toBe(0);
    for (const u of [a, b]) await u.post(`/api/rooms/${id}/leave`);
  });

  it('balance can go negative and the player keeps playing (AC-14); leaving mid-hand folds (AC-20)', async () => {
    const a = await registered(s.base, 'a');
    const b = await registered(s.base, 'b');
    await s.db.query('UPDATE users SET poker_balance = 0 WHERE username = $1', [a.username]);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.roomId;
    // a (seat 0) is button/SB. a gets 7c 2d, b gets Ah Ad; board gives b trips
    await a.post(`/api/test/rooms/${id}/poker/next-hand`, { deck: ['Ah', '7c', 'Ad', '2d', 'Ac', '9s', 'Kd', '4h', '3s'], buttonSeat: 0 }, hook);
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/poker/action`, { type: 'raise', amount: 1000 });
    await b.post(`/api/rooms/${id}/poker/action`, { type: 'call' });
    await waitFor(async () => (await a.get(`/api/rooms/${id}/state`)).body.poker.lastHand?.settled);
    const me = (await a.get('/api/me')).body.user;
    expect(me.pokerBalance).toBe(-1000);
    expect((await b.get('/api/me')).body.user.pokerBalance).toBe(2000);
    // next hand starts automatically even with negative balance
    const p = await waitFor(async () => {
      const v = (await a.get(`/api/rooms/${id}/state`)).body.poker;
      return v.handNumber === 2 && v.phase === 'preflop' && v;
    });
    expect(p.seats[0].occupant.balance).toBe(-1000);
    expect(p.myRemainingThisHand).toBe(1000 - p.seats[0].occupant.committedThisHand);
    // a leaves mid-hand -> fold, loses blind
    const committed = p.seats[0].occupant.committedThisHand;
    await a.post(`/api/rooms/${id}/leave`);
    await waitFor(async () => (await b.get(`/api/rooms/${id}/state`)).body.poker.lastHand?.handNumber === 2 && (await b.get(`/api/rooms/${id}/state`)).body.poker.lastHand.settled);
    expect((await a.get('/api/me')).body.user.pokerBalance).toBe(-1000 - committed);
    await b.post(`/api/rooms/${id}/leave`);
  });

  it('one human plus bots: bots play legal moves, deltas sum to zero, bot results not in any balance (AC-19)', async () => {
    const a = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.roomId;
    await a.post(`/api/rooms/${id}/poker/bots`, {});
    await a.post(`/api/rooms/${id}/poker/bots`, { seat: 5 });
    const dup = await a.post(`/api/rooms/${id}/poker/bots`, { seat: 5 });
    expect(dup.status, JSON.stringify(dup.body)).toBe(422);
    let v = (await a.get(`/api/rooms/${id}/state`)).body.poker;
    expect(v.seats.filter((x: Seat) => x.occupant?.kind === 'bot')).toHaveLength(2);
    // play: always call/check until hand completes
    for (let i = 0; i < 60; i++) {
      v = (await a.get(`/api/rooms/${id}/state`)).body.poker;
      if (v.lastHand?.settled) break;
      if (v.myOptions) await a.post(`/api/rooms/${id}/poker/action`, { type: v.myOptions.canCheck ? 'check' : 'call' });
      else await new Promise((r) => setTimeout(r, 30));
    }
    expect(v.lastHand.settled).toBe(true);
    expect(v.lastHand.deltas.reduce((x: number, d: { delta: number }) => x + d.delta, 0)).toBe(0);
    const humanDelta = v.lastHand.deltas.find((d: { kind: string }) => d.kind === 'human').delta;
    expect((await a.get('/api/me')).body.user.pokerBalance).toBe(1000 + humanDelta);
    const botSeat = v.seats.find((x: Seat) => x.occupant?.kind === 'bot').seat;
    const del = await a.req('DELETE', `/api/rooms/${id}/poker/bots/${botSeat}`, {});
    expect(del.status, JSON.stringify(del.body)).toBe(200);
    const own = await a.req("DELETE", `/api/rooms/${id}/poker/bots/${v.mySeat}`, {});
    expect(own.status, JSON.stringify([v.mySeat, own.body])).toBe(422);
    await a.post(`/api/rooms/${id}/leave`);
  });

  it('last human leaving mid-hand with two bots still in: the hand is finished and the leaver is charged (AC-20, FR-072)', async () => {
    const a = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.roomId;
    const delay = s.poker.botDelayMs;
    s.poker.botDelayMs = 60_000; // bots must not act before the human leaves
    try {
      // hand 1: heads-up a (button/SB, acts first) vs bot; a folds at once
      await a.post(`/api/test/rooms/${id}/poker/next-hand`, { buttonSeat: 0 }, hook);
      await a.post(`/api/rooms/${id}/poker/bots`, { seat: 1 });
      await a.post(`/api/rooms/${id}/poker/bots`, { seat: 2 });
      await a.post(`/api/test/rooms/${id}/poker/next-hand`, { buttonSeat: 0 }, hook);
      expect((await a.get(`/api/rooms/${id}/state`)).body.poker.toActSeat).toBe(0);
      await a.post(`/api/rooms/${id}/poker/action`, { type: 'fold' });
      await waitFor(async () => (await a.get(`/api/rooms/${id}/state`)).body.poker.lastHand?.settled);
      const before = (await a.get('/api/me')).body.user.pokerBalance;
      // hand 2: three-handed, a is button and first to act preflop
      const p = await waitFor(async () => {
        const v = (await a.get(`/api/rooms/${id}/state`)).body.poker;
        return v.handNumber === 2 && v.phase === 'preflop' && v.toActSeat === 0 && v;
      });
      expect(p.seats.filter((x: Seat) => x.occupant?.inHand)).toHaveLength(3);
      expect((await a.post(`/api/rooms/${id}/poker/action`, { type: 'raise', amount: 500 })).status).toBe(200);
      expect((await a.post(`/api/rooms/${id}/leave`)).status).toBe(204);
      await waitFor(async () => (await a.get('/api/me')).body.user.pokerBalance === before - 500, 3000).catch(() => undefined);
      expect((await a.get('/api/me')).body.user.pokerBalance).toBe(before - 500);
    } finally {
      s.poker.botDelayMs = delay;
    }
  });

  it('room with 9 occupied seats shows full and rejects joins', async () => {
    const a = await registered(s.base);
    const b = await registered(s.base);
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.roomId;
    for (let i = 0; i < 8; i++) await a.post(`/api/rooms/${id}/poker/bots`, {});
    expect((await a.post(`/api/rooms/${id}/poker/bots`, {})).body.error.code).toBe('ROOM_FULL');
    expect((await b.get('/api/rooms')).body.rooms.find((r: { id: string }) => r.id === id)).toMatchObject({ full: true, playerCount: 9 });
    expect((await b.post(`/api/rooms/${id}/join`)).body.error.code).toBe('ROOM_FULL');
    await a.post(`/api/rooms/${id}/leave`);
  });
});
