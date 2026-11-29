import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, TestServer, startServer, uname } from './helpers.js';

let s: TestServer;
beforeAll(async () => {
  s = await startServer();
});
afterAll(async () => s?.close());

describe('accounts (AC-1, AC-2, AC-15)', () => {
  it('register, login, duplicate username, wrong password', async () => {
    const c = new Client(s.base);
    const username = uname();
    const r = await c.post('/api/auth/register', { username, password: 'secret123' });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ username, chessRating: 1000, pokerBalance: 1000, chessStats: { wins: 0, losses: 0, draws: 0, total: 0 } });
    const dup = await c.post('/api/auth/register', { username, password: 'other123' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.code).toBe('USERNAME_TAKEN');
    expect(dup.body.error.message).toContain('用户名已存在');
    const bad = await c.post('/api/auth/login', { username, password: 'wrongpass' });
    expect(bad.status).toBe(401);
    expect(bad.body.error.code).toBe('INVALID_CREDENTIALS');
    expect((await c.get('/api/me')).status).toBe(401);
    const ok = await c.post('/api/auth/login', { username, password: 'secret123' });
    expect(ok.status).toBe(200);
    expect(ok.body.currentRoomId).toBeNull();
    const me = await c.get('/api/me');
    expect(me.body.user.username).toBe(username);
  });

  it('unknown username gives the same error as a wrong password (H-2)', async () => {
    const r = await new Client(s.base).post('/api/auth/login', { username: uname(), password: 'whatever1' });
    expect(r.body.error).toEqual({ code: 'INVALID_CREDENTIALS', message: '用户名或密码错误' });
  });

  it('validates username and password (H-1)', async () => {
    const c = new Client(s.base);
    expect((await c.post('/api/auth/register', { username: 'a', password: 'secret123' })).body.error.field).toBe('username');
    expect((await c.post('/api/auth/register', { username: 'bad name', password: 'secret123' })).body.error.field).toBe('username');
    expect((await c.post('/api/auth/register', { username: uname(), password: '123' })).body.error.field).toBe('password');
    expect((await c.post('/api/auth/register', { username: '中文_' + uname().slice(0, 5), password: 'secret123' })).status).toBe(201);
  });

  it('anonymous users cannot create or join rooms; logout ends the session', async () => {
    const anon = new Client(s.base);
    expect((await anon.post('/api/rooms', { game: 'chess', mode: 'online' })).body.error.code).toBe('UNAUTHENTICATED');
    const c = new Client(s.base);
    const username = uname();
    await c.post('/api/auth/register', { username, password: 'secret123' });
    await c.post('/api/auth/login', { username, password: 'secret123' });
    const created = await c.post('/api/rooms', { game: 'chess', mode: 'online' });
    expect(created.status).toBe(201);
    expect((await anon.post(`/api/rooms/${created.body.roomId}/join`)).status).toBe(401);
    const saved = c.cookie;
    expect((await c.post('/api/auth/logout')).status).toBe(204);
    c.cookie = saved; // stale cookie must not work
    expect((await c.get('/api/me')).status).toBe(401);
    expect((await anon.get('/api/leaderboard')).status).toBe(200);
  });

  it('write requests require JSON', async () => {
    const r = await fetch(s.base + '/api/auth/login', { method: 'POST', body: 'x', headers: { 'content-type': 'text/plain' } });
    expect(r.status).toBe(415);
  });
});
