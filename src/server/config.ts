export interface Config {
  port: number;
  db: { host: string; port: number; database: string; user: string; password: string; ssl: boolean };
  schema: string;
  testHooksToken: string | null;
}

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const addr = env.AIDH_DEP_POSTGRES_ADDRESS;
  const database = env.AIDH_DEP_POSTGRES_DATABASE;
  const user = env.AIDH_DEP_POSTGRES_USERNAME;
  const password = env.AIDH_DEP_POSTGRES_PASSWORD;
  if (!addr || !database || !user || password === undefined) {
    throw new Error('缺少数据库配置（AIDH_DEP_POSTGRES_ADDRESS / DATABASE / USERNAME / PASSWORD）');
  }
  const i = addr.lastIndexOf(':');
  const host = i > 0 ? addr.slice(0, i) : addr;
  const port = i > 0 ? Number(addr.slice(i + 1)) : 5432;
  const schema = env.DEONGAME_DB_SCHEMA || 'public';
  if (!/^[a-z_][a-z0-9_]{0,62}$/.test(schema)) throw new Error('DEONGAME_DB_SCHEMA 不合法');
  return {
    port: Number(env.PORT || 8080),
    db: { host, port, database, user, password, ssl: (env.AIDH_DEP_POSTGRES_SSLMODE || 'disable').toLowerCase() === 'require' },
    schema,
    testHooksToken: env.AIDH_SECRET_TEST_HOOKS_TOKEN || null,
  };
}
