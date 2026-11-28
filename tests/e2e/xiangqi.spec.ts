import { expect, test, type Page } from '@playwright/test';
import { cleanup, newPlayer, prefix } from './helpers.js';

const RED = { a0: 'N', b0: 'R', c0: 'A', d0: 'B', f0: 'B', g0: 'A', h0: 'R', i0: 'N', b2: 'C', h2: 'C', a3: 'P', c3: 'P', e3: 'P', g3: 'P', i3: 'P' };
const BLACK = { a9: 'R', b9: 'N', c9: 'B', d9: 'A', f9: 'A', g9: 'B', h9: 'N', i9: 'R', b7: 'C', h7: 'C', a6: 'P', c6: 'P', e6: 'P', g6: 'P', i6: 'P' };

const cell = (p: Page, sq: string) => p.getByRole('gridcell', { name: new RegExp(`^${sq} `) });

test.describe('盲棋', () => {
  let pfx = '';
  test.beforeEach(({}, info) => { pfx = `${prefix(info.workerIndex)}xq${Date.now() % 100000}-`; });
  test.afterEach(async () => { await cleanup(pfx); });

  test('AC-4/AC-6/AC-8/AC-11 联机：按位置走、翻开同步、隐藏信息不下发、认输计分', async ({ browser }) => {
    const a = await newPlayer(browser, `${pfx}red`);
    const b = await newPlayer(browser, `${pfx}black`);
    const frames: string[] = [];
    b.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(String(f.payload))));
    b.on('response', async (r) => { if (r.url().includes('/api/')) frames.push(await r.text().catch(() => '')); });
    const res = await a.request.post('/api/rooms', { data: { game: 'xiangqi', opponent: 'human', testSetup: { xiangqiLayout: { red: RED, black: BLACK } } } });
    expect(res.status()).toBe(201);
    const { roomId } = await res.json();
    await a.goto(`/rooms/${roomId}`);
    await b.reload();
    await b.getByRole('button', { name: `加入 ${pfx}red 的房间` }).click();
    await expect(cell(b, 'b0')).toHaveAccessibleName('b0 红方 暗子');
    await expect(cell(a, 'e0')).toHaveAccessibleName('e0 红方 帅');
    // 不轮到黑方：点子无效
    await cell(b, 'b9').click();
    await cell(b, 'c7').click();
    await expect(cell(b, 'b9')).toHaveAccessibleName('b9 黑方 暗子');
    // b0 是马位（真实为车）：不符合马走法的 b1 无法落子
    await cell(a, 'b0').click();
    await cell(a, 'b1').click();
    await expect(cell(a, 'b0')).toHaveAccessibleName('b0 红方 暗子');
    await expect(a.locator('main')).toHaveAttribute('data-turn', 'red');
    await cell(a, 'b0').click();
    await cell(a, 'c2').click();
    await expect(cell(a, 'c2')).toHaveAccessibleName('c2 红方 车');
    await expect(cell(b, 'c2')).toHaveAccessibleName('c2 红方 车');
    await expect(b.getByRole('status', { name: '对局状态' })).toHaveText('轮到黑方');
    // AC-11：浏览器收到的数据中，盖着的棋子没有身份
    for (const f of frames) {
      if (!f.includes('"pieces"')) continue;
      const data = JSON.parse(f);
      const state = data.state ?? data;
      for (const p of state.xiangqi?.pieces ?? []) if (!p.revealed) expect(p.type).toBeUndefined();
    }
    await b.getByRole('button', { name: '认输' }).click();
    await expect(a.getByRole('dialog', { name: '对局结束' })).toContainText('红方胜（认输）');
    await expect(a.getByRole('dialog', { name: '对局结束' })).toContainText('积分 +10');
    await expect(b.getByRole('dialog', { name: '对局结束' })).toContainText('积分 -10');
    await a.getByRole('button', { name: '返回大厅' }).click();
    await expect(a.getByRole('status', { name: '盲棋积分' })).toHaveText('1010');
  });

  test('AC-7 人机：电脑自动走出一步', async ({ browser }) => {
    const a = await newPlayer(browser, `${pfx}solo`);
    await a.getByRole('button', { name: '创建房间' }).click();
    await a.getByRole('dialog', { name: '创建房间' }).getByRole('radio', { name: /电脑/ }).check();
    await a.getByRole('button', { name: '确定' }).click();
    await expect(a.getByRole('status', { name: '对局状态' })).toHaveText('轮到红方');
    await cell(a, 'a3').click();
    await cell(a, 'a4').click();
    await expect(a.locator('main')).toHaveAttribute('data-turn', 'black');
    await expect(a.locator('main')).toHaveAttribute('data-turn', 'red', { timeout: 15000 });
    await expect(a.getByText(/^黑方：/)).toBeVisible();
    await a.getByRole('button', { name: '认输' }).click();
    await expect(a.getByRole('dialog', { name: '对局结束' })).toContainText('黑方胜（认输）');
    await a.getByRole('button', { name: '返回大厅' }).click();
  });
});
