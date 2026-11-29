import { randomBytes } from 'node:crypto';
import pg from 'pg';
import { loadConfig } from '../../src/server/config.js';
import { createPool } from '../../src/server/db.js';
import { buildApp } from '../../src/server/app.js';
import type { RoomManager } from '../../src/server/rooms.js';
import type { PokerRooms } from '../../src/server/poker-room.js';

const runId = randomBytes(4).toString('hex');

export const TEST_TOKEN = 'integration-test-hooks-token-0123456789abcdef';

export interface TestServer {
  base: string;
  rooms: RoomManager;
  poker: PokerRooms;
  close(): Promise<void>;
  db: pg.Pool;
}

/** Starts the service in-process on port 0 with its own schema (design: 并行与隔离). */
export async function startServer(): Promise<TestServer> {
  const schema = `it_${runId}_${process.env.VITEST_POOL_ID ?? '0'}_${randomBytes(2).toString('hex')}`;
  const cfg = { ...loadConfig({ ...process.env, DEONGAME_DB_SCHEMA: schema }), testHooksToken: TEST_TOKEN };
  const db = createPool(cfg);
  const { app, rooms, poker } = await buildApp({ cfg, db, logger: false });
  rooms.aiDelayMs = 20;
  poker.botDelayMs = 20;
  poker.showResultMs = 300;
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return {
    base: `http://127.0.0.1:${port}`,
    rooms,
    poker,
    db,
    async close() {
      await app.close();
      await db.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
      await db.end();
    },
  };
}

export class Client {
  cookie = '';
  constructor(private base: string) {}
  async req(method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
    const h: Record<string, string> = { ...headers };
    if (this.cookie) h.cookie = this.cookie;
    if (method !== 'GET') h['content-type'] = 'application/json';
    const res = await fetch(this.base + path, { method, headers: h, body: method === 'GET' ? undefined : JSON.stringify(body ?? {}) });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const text = await res.text();
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    return { status: res.status, body: (text ? JSON.parse(text) : null) as any };
  }
  get = (p: string) => this.req('GET', p);
  post = (p: string, b?: unknown, h?: Record<string, string>) => this.req('POST', p, b, h);
}

export const uname = (n = '') => 't' + randomBytes(6).toString('hex').slice(0, 9) + n;

export async function registered(base: string, n = '') {
  const c = new Client(base);
  const username = uname(n);
  await c.post('/api/auth/register', { username, password: 'secret123' });
  const r = await c.post('/api/auth/login', { username, password: 'secret123' });
  if (r.status !== 200) throw new Error('login failed');
  return Object.assign(c, { username });
}

export async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, timeoutMs = 5000): Promise<T> {
  const end = Date.now() + timeoutMs;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, 50));
  }
}
