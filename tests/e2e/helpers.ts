import { expect, type Browser, type Page } from '@playwright/test';
import { poolFromEnv } from '../../server/db.js';

export const RUN = process.env.TEST_RUN_ID ?? `${Date.now()}${Math.floor(Math.random() * 10000)}`;
export const prefix = (worker: number) => `e2e-${RUN}-${process.pid}-${worker}-`;

export async function newPlayer(browser: Browser, username: string): Promise<Page> {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  await page.goto('/register');
  await page.getByLabel('用户名').fill(username);
  await page.getByLabel('密码').fill('pw-e2e');
  await page.getByRole('button', { name: '注册' }).click();
  await expect(page.getByRole('status', { name: '当前玩家' })).toHaveText(username);
  return page;
}

/** 删除本前缀的测试账号（会话级联删除）。 */
export async function cleanup(pfx: string): Promise<void> {
  const pool = poolFromEnv();
  try { await pool.query('DELETE FROM users WHERE username LIKE $1', [`${pfx}%`]); } finally { await pool.end(); }
}

export async function setScore(username: string, score: number): Promise<void> {
  const pool = poolFromEnv();
  try { await pool.query('UPDATE users SET score = $2 WHERE username = $1', [username, score]); } finally { await pool.end(); }
}
