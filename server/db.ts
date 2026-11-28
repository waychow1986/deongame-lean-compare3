import pg from 'pg';

/** 数据库连接：只从注入的 AIDH_DEP_POSTGRES_* 读取（TD-003）。 */
export function poolFromEnv(): pg.Pool {
  const endpoint = process.env.AIDH_DEP_POSTGRES_ENDPOINT ?? '';
  const idx = endpoint.lastIndexOf(':');
  const host = (idx > 0 ? endpoint.slice(0, idx) : endpoint).replace(/^\[|\]$/g, '');
  const port = idx > 0 ? Number(endpoint.slice(idx + 1)) : 5432;
  const sslmode = (process.env.AIDH_DEP_POSTGRES_SSLMODE ?? 'disable').toLowerCase();
  return new pg.Pool({
    host,
    port,
    user: process.env.AIDH_DEP_POSTGRES_USERNAME,
    password: process.env.AIDH_DEP_POSTGRES_PASSWORD,
    database: process.env.AIDH_DEP_POSTGRES_DATABASE || process.env.AIDH_DEP_POSTGRES_USERNAME,
    ssl: sslmode === 'disable' ? false : { rejectUnauthorized: true },
    max: 10,
    connectionTimeoutMillis: 5000,
  });
}

export async function migrate(pool: pg.Pool): Promise<void> {
  const c = await pool.connect();
  try {
    await c.query('SELECT pg_advisory_lock(424242)');
    await c.query(`CREATE TABLE IF NOT EXISTS users (
      id bigserial PRIMARY KEY,
      username text NOT NULL,
      username_key bytea NOT NULL UNIQUE,
      password_hash text NOT NULL,
      score integer NOT NULL DEFAULT 1000 CHECK (score >= 0),
      chips bigint NOT NULL DEFAULT 1000,
      created_at timestamptz NOT NULL DEFAULT now())`);
    await c.query(`CREATE TABLE IF NOT EXISTS sessions (
      token_hash text PRIMARY KEY,
      user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at timestamptz NOT NULL DEFAULT now(),
      expires_at timestamptz NOT NULL)`);
    await c.query('CREATE TABLE IF NOT EXISTS app_flags (key text PRIMARY KEY, value text NOT NULL)');
  } finally {
    await c.query('SELECT pg_advisory_unlock(424242)').catch(() => undefined);
    c.release();
  }
}
