import { migrate, poolFromEnv } from '../../server/db.js';

/** 开启测试造数入口（可测性约定 4）：写依赖 postgres 的 dev/test 实例的 app_flags。 */
export default async function globalSetup(): Promise<void> {
  const pool = poolFromEnv();
  try {
    await migrate(pool);
    await pool.query("INSERT INTO app_flags(key,value) VALUES('test_hooks_enabled','true') ON CONFLICT (key) DO UPDATE SET value='true'");
  } catch (err) {
    throw new Error(`无法连接测试库以开启造数入口：${(err as Error).message}`);
  } finally {
    await pool.end();
  }
}
