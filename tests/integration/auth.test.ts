import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client, startServer, type TestServer } from '../support/server.js';

let s: TestServer;
beforeAll(async () => { s = await startServer(); });
afterAll(async () => { await s.close(); });

describe('账号（AC-1）', () => {
  it('注册即登录，初始积分与筹码 1000；可退出再登录', async () => {
    const c = new Client(s.base);
    const u = `${s.prefix}alice`;
    const r = await c.post('/api/auth/register', { username: `  ${u} `, password: 'pw1' });
    expect(r.status).toBe(201);
    expect(r.body.user).toMatchObject({ username: u, score: 1000, chips: 1000 });
    expect((await c.get('/api/me')).body.currentRoomId).toBeNull();
    expect((await c.post('/api/auth/logout')).status).toBe(204);
    c.cookie = '';
    expect((await c.get('/api/me')).status).toBe(401);
    const l = await c.post('/api/auth/login', { username: u, password: 'pw1' });
    expect(l.status).toBe(200);
  });
  it('错误密码与不存在用户提示相同；重名注册失败；空值校验', async () => {
    const c = new Client(s.base);
    const u = `${s.prefix}bob`;
    await c.post('/api/auth/register', { username: u, password: 'x' });
    const bad = await c.post('/api/auth/login', { username: u, password: 'y' });
    expect(bad.status).toBe(401);
    expect(bad.body.error).toMatchObject({ code: 'INVALID_CREDENTIALS', message: '用户名或密码错误' });
    const none = await c.post('/api/auth/login', { username: `${s.prefix}nobody`, password: 'y' });
    expect(none.body.error.message).toBe('用户名或密码错误');
    const dup = await new Client(s.base).post('/api/auth/register', { username: u, password: 'z' });
    expect(dup.status).toBe(409);
    expect(dup.body.error.message).toBe('该用户名已存在');
    const empty = await new Client(s.base).post('/api/auth/register', { username: ' ', password: '' });
    expect(empty.status).toBe(400);
    expect(empty.body.error.fields).toMatchObject({ username: '请填写用户名', password: '请填写密码' });
  });
  it('超长用户名可注册（不设长度上限）', async () => {
    const u = `${s.prefix}${'长'.repeat(3000)}`;
    const r = await new Client(s.base).post('/api/auth/register', { username: u, password: 'p' });
    expect(r.status).toBe(201);
    expect(r.body.user.username).toBe(u);
  });
  it('跨站请求被拒绝', async () => {
    const res = await fetch(`${s.base}/api/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', origin: 'http://evil.example' }, body: '{"username":"a","password":"b"}' });
    expect(res.status).toBe(403);
  });
});
