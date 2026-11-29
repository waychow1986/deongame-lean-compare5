import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { TEST_TOKEN, TestServer, registered, startServer, waitFor } from './helpers.js';

// Repro for G3 TS-53 / TS-56(f): the state shown to the remaining player must match the real state.
let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => s?.close());

const hook = { 'x-test-hooks-token': TEST_TOKEN };

describe('displayed state after leaving (TS-53, TS-56)', () => {
  it('chess: a player who left mid-game keeps their name and is shown as left, not disconnected', async () => {
    const a = await registered(s.base, 'a');
    const b = await registered(s.base, 'b');
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'online' })).body.roomId;
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/chess/start`);
    await b.post(`/api/rooms/${id}/chess/start`);
    await a.post(`/api/rooms/${id}/leave`);
    const v = (await b.get(`/api/rooms/${id}/state`)).body.chess;
    expect(v.result.reason).toBe('left');
    const leaver = v.players.find((p: { username: string | null }) => p.username !== b.username);
    expect(leaver.username).toBe(a.username);
    expect(leaver.left).toBe(true);
    const stayer = v.players.find((p: { username: string | null }) => p.username === b.username);
    expect(stayer.left).toBe(false);
    expect(stayer.connected).toBe(true);
    await b.post(`/api/rooms/${id}/leave`);
  });

  it('poker: once the table is waiting for players, the previous hand pot and commitments are not shown', async () => {
    const a = await registered(s.base, 'a');
    const b = await registered(s.base, 'b');
    const id = (await a.post('/api/rooms', { game: 'poker' })).body.roomId;
    await a.post(`/api/test/rooms/${id}/poker/next-hand`, { buttonSeat: 0 }, hook);
    await b.post(`/api/rooms/${id}/join`);
    await waitFor(async () => (await a.get(`/api/rooms/${id}/state`)).body.poker.phase === 'preflop');
    await b.post(`/api/rooms/${id}/leave`);
    const p = await waitFor(async () => {
      const v = (await a.get(`/api/rooms/${id}/state`)).body.poker;
      return v.phase === 'waiting' && v;
    });
    expect(p.lastHand?.handNumber).toBe(1);
    expect(p.pots).toEqual([]);
    expect(p.board).toEqual([]);
    expect(p.seats[0].occupant.committedThisHand).toBe(0);
    expect(p.seats[0].occupant.inHand).toBe(false);
    await a.post(`/api/rooms/${id}/leave`);
  });
});
