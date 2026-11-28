import { expect, test } from '@playwright/test';
import { cleanup, newPlayer, prefix } from './helpers.js';

test.describe('账号与大厅', () => {
  let pfx = '';
  test.beforeEach(({}, info) => { pfx = `${prefix(info.workerIndex)}acct${info.repeatEachIndex}${Date.now() % 100000}-`; });
  test.afterEach(async () => { await cleanup(pfx); });

  test('AC-1 注册、退出、登录、错误提示', async ({ browser }) => {
    const u = `${pfx}alice`;
    const page = await newPlayer(browser, u);
    await expect(page.getByRole('status', { name: '盲棋积分' })).toHaveText('1000');
    await expect(page.getByRole('status', { name: '德州扑克筹码' })).toHaveText('1000');
    await page.getByRole('button', { name: '退出登录' }).click();
    await expect(page).toHaveURL(/\/login$/);
    await page.goto('/lobby');
    await expect(page).toHaveURL(/\/login$/);
    await page.getByLabel('用户名').fill(u);
    await page.getByLabel('密码').fill('wrong');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('alert')).toHaveText('用户名或密码错误');
    await page.getByLabel('密码').fill('pw-e2e');
    await page.getByRole('button', { name: '登录' }).click();
    await expect(page.getByRole('status', { name: '当前玩家' })).toHaveText(u);
    await page.getByRole('button', { name: '退出登录' }).click();
    await page.getByRole('link', { name: '注册账号' }).click();
    await page.getByLabel('用户名').fill(u);
    await page.getByLabel('密码').fill('x');
    await page.getByRole('button', { name: '注册' }).click();
    await expect(page.getByRole('alert')).toHaveText('该用户名已存在');
    await expect(page.getByLabel('密码')).toHaveAttribute('type', 'password');
  });

  test('AC-2 创建房间出现在他人列表，加入后双方看到对方', async ({ browser }) => {
    const a = await newPlayer(browser, `${pfx}host`);
    const b = await newPlayer(browser, `${pfx}guest`);
    await a.getByRole('button', { name: '创建房间' }).click();
    const dlg = a.getByRole('dialog', { name: '创建房间' });
    await dlg.getByRole('radio', { name: /联机玩家/ }).check();
    await dlg.getByRole('button', { name: '确定' }).click();
    await expect(a.getByRole('status', { name: '对局状态' })).toHaveText('等待对手加入');
    const item = b.getByRole('list', { name: '房间列表' }).getByRole('listitem').filter({ hasText: `${pfx}host` });
    await expect(item).toContainText('1/2');
    await expect(item).toContainText('等待中');
    await b.getByRole('button', { name: `加入 ${pfx}host 的房间` }).click();
    await expect(b.getByText(`${pfx}host`, { exact: true })).toBeVisible();
    await expect(a.getByText(`${pfx}guest`, { exact: true })).toBeVisible();
    await expect(a.getByRole('status', { name: '对局状态' })).toHaveText('轮到红方');
    await a.getByRole('button', { name: '离开房间' }).click();
    await b.getByRole('button', { name: '返回大厅' }).click();
    // 德州扑克房间
    await a.getByRole('tab', { name: '德州扑克' }).click();
    await a.getByRole('button', { name: '创建房间' }).click();
    await expect(a.getByRole('region', { name: '牌桌' })).toBeVisible();
    await b.getByRole('tab', { name: '德州扑克' }).click();
    await b.getByRole('button', { name: `加入 ${pfx}host 的房间` }).click();
    await expect(a.getByRole('group', { name: new RegExp(`座位 \\d ${pfx}guest`) })).toBeVisible();
    await expect(b.getByRole('group', { name: new RegExp(`座位 \\d ${pfx}host`) })).toBeVisible();
    await a.getByRole('button', { name: '离开房间' }).click();
    await b.getByRole('button', { name: '离开房间' }).click();
  });
});
