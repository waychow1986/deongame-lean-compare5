import pg from 'pg';
import type { Config } from './config.js';

export type Db = pg.Pool;

export interface UserRow {
  id: string;
  username: string;
  password_hash: string;
  chess_rating: number;
  chess_wins: number;
  chess_losses: number;
  chess_draws: number;
  poker_balance: string;
}

export function createPool(cfg: Config): Db {
  return new pg.Pool({
    host: cfg.db.host,
    port: cfg.db.port,
    database: cfg.db.database,
    user: cfg.db.user,
    password: cfg.db.password,
    ssl: cfg.db.ssl ? { rejectUnauthorized: false } : undefined,
    max: 10,
    options: `-c search_path=${cfg.schema}`,
  });
}

/** Idempotent DDL (TD-14). */
export async function migrate(db: Db, schema: string) {
  await db.query(`CREATE SCHEMA IF NOT EXISTS ${schema}`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS users (
      id bigserial PRIMARY KEY,
      username text NOT NULL,
      password_hash text NOT NULL,
      chess_rating integer NOT NULL DEFAULT 1000 CHECK (chess_rating >= 0),
      chess_wins integer NOT NULL DEFAULT 0,
      chess_losses integer NOT NULL DEFAULT 0,
      chess_draws integer NOT NULL DEFAULT 0,
      poker_balance bigint NOT NULL DEFAULT 1000,
      created_at timestamptz NOT NULL DEFAULT now()
    )`);
  await db.query(`CREATE UNIQUE INDEX IF NOT EXISTS users_username_key ON users (username)`);
  await db.query(`CREATE INDEX IF NOT EXISTS users_leaderboard_idx ON users (chess_rating DESC, username COLLATE "C")`);
  await db.query(`
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY,
      user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL
    )`);
  await db.query(`CREATE TABLE IF NOT EXISTS schema_meta (version integer NOT NULL)`);
  await db.query(`INSERT INTO schema_meta (version) SELECT 1 WHERE NOT EXISTS (SELECT 1 FROM schema_meta)`);
}

export function userSummary(u: UserRow) {
  return {
    id: String(u.id),
    username: u.username,
    chessRating: u.chess_rating,
    pokerBalance: Number(u.poker_balance),
    chessStats: { wins: u.chess_wins, losses: u.chess_losses, draws: u.chess_draws, total: u.chess_wins + u.chess_losses + u.chess_draws },
  };
}
export type UserSummary = ReturnType<typeof userSummary>;

export async function withRetry<T>(fn: () => Promise<T>, onRetry: (e: unknown, n: number) => void): Promise<T> {
  const delays = [500, 1000, 2000];
  for (let n = 0; ; n++) {
    try {
      return await fn();
    } catch (e) {
      if (n >= delays.length) throw e;
      onRetry(e, n + 1);
      await new Promise((r) => setTimeout(r, delays[n]));
    }
  }
}

export async function tx<T>(db: Db, fn: (c: pg.PoolClient) => Promise<T>): Promise<T> {
  const c = await db.connect();
  try {
    await c.query('BEGIN');
    const r = await fn(c);
    await c.query('COMMIT');
    return r;
  } catch (e) {
    await c.query('ROLLBACK').catch(() => {});
    throw e;
  } finally {
    c.release();
  }
}
