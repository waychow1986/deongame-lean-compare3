import type { FastifyInstance } from 'fastify';
import type pg from 'pg';
import { buildApp } from '../../server/app.js';
import { migrate, poolFromEnv } from '../../server/db.js';
import type { Hub } from '../../server/hub.js';

/** 集成测试：进程内启动服务（随机端口），连依赖 postgres 的 dev 实例。 */
export interface TestServer { app: FastifyInstance; hub: Hub; pool: pg.Pool; base: string; prefix: string; close(): Promise<void> }

export async function startServer(): Promise<TestServer> {
  const pool = poolFromEnv();
  await migrate(pool);
  await pool.query("INSERT INTO app_flags(key,value) VALUES('test_hooks_enabled','true') ON CONFLICT (key) DO UPDATE SET value='true'");
  const { app, hub } = await buildApp({ pool, logLevel: 'warn', webRoot: '/nonexistent' });
  await app.listen({ host: '127.0.0.1', port: 0 });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  const run = process.env.TEST_RUN_ID ?? `${Date.now()}${Math.floor(Math.random() * 10000)}`;
  const prefix = `it-${run}-${process.pid}-`;
  return {
    app, hub, pool, base: `http://127.0.0.1:${port}`, prefix,
    async close() {
      await pool.query('DELETE FROM users WHERE username LIKE $1', [`${prefix}%`]);
      await app.close();
      await pool.end();
    },
  };
}

/** 带 Cookie 的简易客户端。 */
export class Client {
  cookie = '';
  constructor(private base: string) {}
  async req(method: string, path: string, body?: unknown): Promise<{ status: number; body: any }> {
    const res = await fetch(this.base + path, {
      method,
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(this.cookie ? { cookie: this.cookie } : {}), origin: this.base },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const sc = res.headers.get('set-cookie');
    if (sc) this.cookie = sc.split(';')[0];
    const text = await res.text();
    return { status: res.status, body: text ? JSON.parse(text) : null };
  }
  post(path: string, body?: unknown) { return this.req('POST', path, body); }
  get(path: string) { return this.req('GET', path); }
}

export async function waitFor<T>(fn: () => Promise<T | undefined | null | false>, ms = 5000): Promise<T> {
  const end = Date.now() + ms;
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() > end) throw new Error('waitFor timeout');
    await new Promise((r) => setTimeout(r, 50));
  }
}
