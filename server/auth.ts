import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import type pg from 'pg';
import type { UserSelf } from '../shared/types.js';

function scrypt(pw: string, salt: Buffer, len: number, n: number, r: number, p: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCb(pw, salt, len, { N: n, r, p, maxmem: 64 * 1024 * 1024 }, (err, key) => (err ? reject(err) : resolve(key)));
  });
}

export const usernameKey = (u: string): Buffer => createHash('sha256').update(Buffer.from(u, 'utf8')).digest();
export const tokenHash = (t: string): string => createHash('sha256').update(t).digest('hex');

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  const h = await scrypt(pw, salt, 64, 16384, 8, 1);
  return ['scrypt', '16384', '8', '1', salt.toString('base64'), h.toString('base64')].join('$');
}

export async function verifyPassword(pw: string, stored: string): Promise<boolean> {
  const parts = stored.split('$');
  const expected = Buffer.from(parts[5], 'base64');
  const h = await scrypt(pw, Buffer.from(parts[4], 'base64'), expected.length, Number(parts[1]), Number(parts[2]), Number(parts[3]));
  return timingSafeEqual(h, expected);
}

interface UserRow { id: string; username: string; score: number; chips: string; password_hash: string }
export const toSelf = (r: UserRow): UserSelf => ({ id: Number(r.id), username: r.username, score: Number(r.score), chips: Number(r.chips) });

const COLS = 'id, username, score, chips, password_hash';

export class AuthStore {
  constructor(private pool: pg.Pool) {}

  async register(username: string, password: string): Promise<UserSelf | 'taken'> {
    const ph = await hashPassword(password);
    const res = await this.pool.query<UserRow>(
      `INSERT INTO users (username, username_key, password_hash) VALUES ($1, $2, $3) ON CONFLICT (username_key) DO NOTHING RETURNING ${COLS}`,
      [username, usernameKey(username), ph],
    );
    return res.rows[0] ? toSelf(res.rows[0]) : 'taken';
  }

  async login(username: string, password: string): Promise<UserSelf | null> {
    const res = await this.pool.query<UserRow>(`SELECT ${COLS} FROM users WHERE username_key = $1`, [usernameKey(username)]);
    const row = res.rows[0];
    if (!row) { await hashPassword(password); return null; }
    return (await verifyPassword(password, row.password_hash)) ? toSelf(row) : null;
  }

  async createSession(userId: number): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.pool.query("INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + interval '30 days')", [tokenHash(token), userId]);
    return token;
  }

  async userBySession(token: string): Promise<UserSelf | null> {
    const res = await this.pool.query<UserRow>(
      'SELECT u.id, u.username, u.score, u.chips, u.password_hash FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = $1 AND s.expires_at > now()',
      [tokenHash(token)],
    );
    return res.rows[0] ? toSelf(res.rows[0]) : null;
  }

  async deleteSession(token: string): Promise<void> {
    await this.pool.query('DELETE FROM sessions WHERE token_hash = $1', [tokenHash(token)]);
  }

  async getUser(id: number): Promise<UserSelf | null> {
    const res = await this.pool.query<UserRow>(`SELECT ${COLS} FROM users WHERE id = $1`, [id]);
    return res.rows[0] ? toSelf(res.rows[0]) : null;
  }
}
