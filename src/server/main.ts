import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { buildApp } from './app.js';

async function main() {
  let cfg;
  try {
    cfg = loadConfig();
  } catch (e) {
    console.log(JSON.stringify({ level: 'fatal', time: Date.now(), msg: (e as Error).message }));
    process.exit(1);
  }
  const db = createPool(cfg);
  db.on('error', () => {});
  const here = path.dirname(fileURLToPath(import.meta.url));
  try {
    const { app } = await buildApp({ cfg, db, webRoot: path.resolve(here, '../web') });
    await app.listen({ port: cfg.port, host: '0.0.0.0' });
  } catch (e) {
    console.log(JSON.stringify({ level: 'fatal', time: Date.now(), msg: '启动失败', err: { type: (e as Error).name, message: (e as Error).message } }));
    process.exit(1);
  }
}

void main();
