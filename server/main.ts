import { buildApp } from './app.js';
import { migrate, poolFromEnv } from './db.js';

async function main(): Promise<void> {
  const pool = poolFromEnv();
  const { app } = await buildApp({ pool });
  process.on('unhandledRejection', (err) => { app.log.fatal({ err }, 'unhandled rejection'); process.exit(1); });
  process.on('uncaughtException', (err) => { app.log.fatal({ err }, 'uncaught exception'); process.exit(1); });
  for (let i = 0; ; i++) {
    try { await migrate(pool); break; } catch (err) {
      app.log.warn({ event: 'db-unavailable', err: { message: (err as Error).message } }, 'database unavailable, retrying migration');
      if (i >= 30) throw err;
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  await app.listen({ host: '0.0.0.0', port: Number(process.env.PORT ?? 8080) });
}

void main();
