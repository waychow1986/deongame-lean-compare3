import { expect, test } from '@playwright/test';
import { poolFromEnv } from '../../server/db.js';
import { cleanup, newPlayer, prefix } from './helpers.js';

test.describe('德州扑克', () => {
  let pfx = '';
  test.beforeEach(({}, info) => { pfx = `${prefix(info.workerIndex)}pk${Date.now() % 100000}-`; });
  test.afterEach(async () => { await cleanup(pfx); });

  test('AC-9/AC-10/AC-11 一手牌到摊牌，负数筹码，底牌不外泄', async ({ browser }) => {
    const a = await newPlayer(browser, `${pfx}host`);
    const b = await newPlayer(browser, `${pfx}guest`);
    const pool = poolFromEnv();
    await pool.query('UPDATE users SET chips = 10 WHERE username = $1', [`${pfx}guest`]);
    await pool.end();
    const frames: string[] = [];
    b.on('websocket', (ws) => ws.on('framereceived', (f) => frames.push(String(f.payload))));
    // 庄家(房主)=小盲：房主 As Ad，客人 2c 7d；公共牌 Kh 8s 3d 4c 9h
    const deck = ['As', '2c', 'Ad', '7d', 'Kh', '8s', '3d', '4c', '9h'];
    const res = await a.request.post('/api/rooms', { data: { game: 'poker', testSetup: { pokerDecks: [deck], fastTimers: false } } });
    const { roomId } = await res.json();
    await a.goto(`/rooms/${roomId}`);
    await b.reload();
    await b.getByRole('tab', { name: '德州扑克' }).click();
    await b.getByRole('button', { name: `加入 ${pfx}host 的房间` }).click();
    await expect(a.getByRole('group', { name: new RegExp(`${pfx}guest$`) })).toBeVisible();
    await a.getByRole('button', { name: '开始游戏' }).click();
    const hostSeatOnB = b.getByRole('group', { name: new RegExp(`${pfx}host$`) });
    await expect(hostSeatOnB.getByRole('img', { name: '背面' })).toHaveCount(2);
    await expect(a.getByRole('group', { name: new RegExp(`${pfx}host$`) }).getByRole('img', { name: '黑桃A' })).toBeVisible();
    await expect(b.getByRole('status', { name: '牌局阶段' })).toHaveText('翻牌前');
    await a.getByRole('button', { name: '跟注 20' }).click();
    await b.getByRole('button', { name: '过牌' }).click();
    await expect(a.getByRole('list', { name: '公共牌' }).getByRole('img')).toHaveCount(3);
    await expect(b.getByRole('status', { name: '牌局阶段' })).toHaveText('翻牌');
    await expect(b.getByRole('button', { name: '下注' })).toBeVisible();
    await b.getByLabel('下注金额').fill('100');
    await b.getByRole('button', { name: '下注' }).click();
    await a.getByRole('button', { name: '跟注 100' }).click();
    await expect(b.getByRole('status', { name: '牌局阶段' })).toHaveText('转牌');
    await expect(b.getByRole('group', { name: new RegExp(`${pfx}guest$`) }).getByRole('status', { name: '筹码' })).toHaveText('-110');
    await b.getByRole('button', { name: '过牌' }).click();
    await a.getByRole('button', { name: '过牌' }).click();
    await expect(a.getByRole('list', { name: '公共牌' }).getByRole('img')).toHaveCount(5);
    // 底牌在摊牌前不下发给对方
    expect(frames.join('\n')).not.toMatch(/"holeCards":\["As"/);
    await b.getByRole('button', { name: '过牌' }).click();
    await a.getByRole('button', { name: '过牌' }).click();
    await expect(b.getByRole('status', { name: '牌局阶段' })).toHaveText('本手结束');
    await expect(hostSeatOnB.getByRole('img', { name: '方块A' })).toBeVisible();
    await expect(b.getByRole('group', { name: new RegExp(`${pfx}guest$`) }).getByRole('status', { name: '筹码' })).toHaveText('-110');
    // 负数筹码的玩家仍参加下一手
    await expect(b.locator('main')).toHaveAttribute('data-hand-no', '2', { timeout: 15000 });
    await expect(b.getByRole('group', { name: new RegExp(`${pfx}guest$`) }).getByRole('img')).toHaveCount(2);
    await a.getByRole('button', { name: '离开房间' }).click();
    await b.getByRole('button', { name: '离开房间' }).click();
    await expect(b.getByRole('status', { name: '德州扑克筹码' })).toHaveText(/^-/);
  });
});
