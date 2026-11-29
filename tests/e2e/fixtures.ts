import { test as base, expect, Page, APIRequestContext, Browser, BrowserContext } from '@playwright/test';
import { randomBytes } from 'node:crypto';
import pg from 'pg';

export const TOKEN = process.env.AIDH_SECRET_TEST_HOOKS_TOKEN ?? '';
export const PASSWORD = 'secret123';
export const uname = (n = '') => 't' + randomBytes(6).toString('hex').slice(0, 9) + n;

let pool: pg.Pool | null = null;
/** Direct DB access, only for this test's own users (design: 造数与清理入口). */
export function db(): pg.Pool {
  if (!pool) {
    const addr = process.env.AIDH_DEP_POSTGRES_ADDRESS ?? 'localhost:5432';
    const i = addr.lastIndexOf(':');
    pool = new pg.Pool({
      host: addr.slice(0, i),
      port: Number(addr.slice(i + 1)),
      database: process.env.AIDH_DEP_POSTGRES_DATABASE,
      user: process.env.AIDH_DEP_POSTGRES_USERNAME,
      password: process.env.AIDH_DEP_POSTGRES_PASSWORD,
      ssl: (process.env.AIDH_DEP_POSTGRES_SSLMODE ?? 'disable') === 'require' ? { rejectUnauthorized: false } : undefined,
      max: 2,
    });
  }
  return pool;
}

export interface Player {
  username: string;
  context: BrowserContext;
  page: Page;
  api: APIRequestContext;
}

/** Register through the public API and log in a fresh browser context. */
export async function newPlayer(browser: Browser, created: Player[], suffix = ''): Promise<Player> {
  const context = await browser.newContext();
  const page = await context.newPage();
  const username = uname(suffix);
  const api = context.request;
  const r = await api.post('/api/auth/register', { data: { username, password: PASSWORD } });
  expect(r.status()).toBe(201);
  const l = await api.post('/api/auth/login', { data: { username, password: PASSWORD } });
  expect(l.status()).toBe(200);
  const p = { username, context, page, api };
  created.push(p);
  return p;
}

export async function cleanup(created: Player[]) {
  for (const p of created) {
    try {
      const me = await p.api.get('/api/me');
      if (me.ok()) {
        const room = (await me.json()).currentRoomId;
        if (room) await p.api.post(`/api/rooms/${room}/leave`, { data: {} });
      }
    } catch {
      /* ignore */
    }
    await p.context.close().catch(() => {});
  }
  const names = created.map((p) => p.username);
  if (names.length) await db().query('DELETE FROM users WHERE username = ANY($1)', [names]);
  created.length = 0;
}

export async function roomState(p: Player, roomId: string) {
  const r = await p.api.get(`/api/rooms/${roomId}/state`);
  return r.json();
}

export const test = base.extend<{ created: Player[] }>({
  // eslint-disable-next-line no-empty-pattern
  created: async ({}, use) => {
    const created: Player[] = [];
    await use(created);
    await cleanup(created);
  },
});
export { expect };
