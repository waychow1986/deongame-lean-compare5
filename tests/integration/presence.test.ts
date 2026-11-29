import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, TestServer, registered, startServer } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => s?.close());

describe('disconnect and return (AC-20)', () => {
  it('a player who stops polling is shown disconnected; logging back in returns them to the same game', async () => {
    const a = await registered(s.base, 'a');
    const b = await registered(s.base, 'b');
    const id = (await a.post('/api/rooms', { game: 'chess', mode: 'online' })).body.roomId;
    await b.post(`/api/rooms/${id}/join`);
    await a.post(`/api/rooms/${id}/chess/start`);
    await b.post(`/api/rooms/${id}/chess/start`);
    // b logs out (treated as disconnect, H-18)
    await b.post('/api/auth/logout');
    let v = (await a.get(`/api/rooms/${id}/state`)).body;
    expect(v.members.find((m: { username: string }) => m.username === b.username).connected).toBe(false);
    expect(v.chess.status).toBe('playing');
    // stale poll: a stops polling for > 10 s
    s.rooms.scanPresence(Date.now() + 11_000);
    const b2 = new Client(s.base);
    const login = await b2.post('/api/auth/login', { username: b.username, password: 'secret123' });
    expect(login.body.currentRoomId).toBe(id);
    v = (await b2.get(`/api/rooms/${id}/state`)).body;
    expect(v.chess.status).toBe('playing');
    expect(v.members.find((m: { username: string }) => m.username === b.username).connected).toBe(true);
    expect(v.members.find((m: { username: string }) => m.username === a.username).connected).toBe(false);
    // waiting side can resign
    await a.post(`/api/rooms/${id}/chess/resign`);
    expect((await b2.get(`/api/rooms/${id}/state`)).body.chess.result.reason).toBe('resign');
    await a.post(`/api/rooms/${id}/leave`);
    await b2.post(`/api/rooms/${id}/leave`);
  });
});
