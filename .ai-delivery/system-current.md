# 系统现状：DeonGame 对战游戏大厅

本文只记录仓库代码中已有的事实，每条注明出处（仓库相对路径）。内容对应交付 DLV-20261128-90CA4111273F V1 发布后的代码。

## 1. 系统概览

- 网页游戏大厅，提供账号（注册、登录、退出）、大厅与房间，以及两款游戏：盲棋（揭棋）中国象棋（联机双人或对电脑）、无限注德州扑克（2–9 座，可加电脑补位）（出处：`server/app.ts`、`server/hub.ts`、`web/src/pages/LobbyPage.tsx`）。
- 单个服务进程同时提供 REST `/api/*`、WebSocket `/ws`、健康检查 `/healthz` 和构建后的静态网页（出处：`server/app.ts`、`docs/deployment.json`）。
- 账号、会话、盲棋积分、德州扑克筹码和测试造数开关存在 PostgreSQL 中；房间和进行中的对局只保存在服务进程内存中，不写数据库（出处：`server/db.ts`、`server/hub.ts` 中的 `Hub.rooms`/`Hub.userRoom`、`docs/dependencies.json` 中的 `purpose`）。
- 部署形态为单实例服务（出处：`docs/deployment.json` 中的 `description`“单实例”）。

## 2. 模块与目录

| 路径 | 职责 | 出处 |
|---|---|---|
| `server/main.ts` | 进程入口：按环境变量建连接池，迁移失败时每 2 秒重试，最多重试 30 次，然后在 `0.0.0.0:${PORT}`（默认 8080）上监听；未处理的 rejection 或异常以 `fatal` 记日志后退出 | `server/main.ts` |
| `server/app.ts` | Fastify 应用：路由、错误映射、同源校验、会话 Cookie、WebSocket 连接表与推送、持久层实现（`Persistence`）、测试造数开关、静态网页 | `server/app.ts` |
| `server/hub.ts` | 内存中的房间与对局状态机（`Hub`）：大厅列表、建房/加入/离开、盲棋与德州扑克动作、电脑调度、结算重试、按观察者过滤的视图 | `server/hub.ts` |
| `server/auth.ts` | 账号与会话存取（`AuthStore`）、口令散列 | `server/auth.ts` |
| `server/db.ts` | 连接池构建（`poolFromEnv`）与建表迁移（`migrate`） | `server/db.ts` |
| `server/errors.ts` | 业务错误 `AppError` 及错误码与 HTTP 状态的对照表 `E` | `server/errors.ts` |
| `server/rng.ts` | 可设种子的伪随机数生成器 `Rng`（sfc32）；未给种子时用 `crypto.randomBytes(16)` 作种子 | `server/rng.ts` |
| `server/testSetup.ts` | 校验建房请求中的测试造数参数 `testSetup` | `server/testSetup.ts` |
| `server/games/xiangqi/engine.ts` | 盲棋规则引擎（纯逻辑） | `server/games/xiangqi/engine.ts` |
| `server/games/xiangqi/bot.ts` | 盲棋电脑 | `server/games/xiangqi/bot.ts` |
| `server/games/poker/hand.ts` | 一手无限注德州扑克的规则（纯逻辑） | `server/games/poker/hand.ts` |
| `server/games/poker/cards.ts` | 牌、整副牌、7 选 5 牌型比较 | `server/games/poker/cards.ts` |
| `server/games/poker/bot.ts` | 德州扑克电脑 | `server/games/poker/bot.ts` |
| `shared/types.ts` | 前后端共用的类型（`UserSelf`、`LobbyRoom`、`RoomView`、`XiangqiView`、`PokerView` 等） | `shared/types.ts` |
| `web/` | React 单页应用（入口 `web/index.html` → `web/src/main.tsx` → `web/src/App.tsx`），由 Vite 构建到 `dist/web` | `vite.config.ts`、`web/src/*` |
| `tests/integration/` | 集成测试（Vitest，在进程内启动服务，连接真实的 PostgreSQL） | `tests/support/server.ts`、`vitest.integration.config.ts` |
| `tests/e2e/` | 端到端测试（Playwright） | `playwright.config.ts` |
| `server/**/*.test.ts` | 单元测试，与源码放在同一目录 | `vitest.unit.config.ts` |
| `docs/` | 依赖声明 `dependencies.json`、部署声明 `deployment.json`、探测脚本 `probes/postgres-probe.sh` | `docs/*` |

## 3. 技术栈和版本

- 运行时：Node.js，`engines.node` 要求 `>=22`；镜像的构建阶段与运行阶段都基于 `node:22-bookworm-slim`（出处：`package.json`、`Dockerfile`）。
- 语言：TypeScript，ES 模块（`"type": "module"`）。服务端用 `module`/`moduleResolution` 为 `NodeNext`，网页用 `ESNext`/`Bundler`，均开启 `strict`（出处：`package.json`、`tsconfig.json`、`web/tsconfig.json`）。
- 运行依赖（`package.json` 声明的范围 → `package-lock.json` 中锁定的版本）：`fastify` ^5.2.1 → 5.12.8；`@fastify/websocket` ^11.0.2 → 11.3.7；`@fastify/static` ^8.1.0 → 8.3.0；`pg` ^8.13.1 → 8.23.1（出处：`package.json`、`package-lock.json`）。
- 前端（放在 devDependencies 中，构建时打包）：`react`/`react-dom` 18.3.1、`react-router-dom` 6.30.6、`vite` 6.4.6、`@vitejs/plugin-react`（出处：`package.json`、`package-lock.json`）。
- 测试与检查：`vitest` 2.1.9、`@playwright/test` 固定为 1.65.1（只用 chromium 项目）、`ws` 8.23.1（集成测试中作 WebSocket 客户端）、`eslint` 9.39.5 + `typescript-eslint`、`typescript` 5.9.3（出处：`package.json`、`package-lock.json`、`playwright.config.ts`）。
- 数据库：PostgreSQL，依赖声明要求 13 或更高版本；平台以容器形式运行时用 `postgres:16-bookworm` 镜像（出处：`docs/dependencies.json`）。

## 4. 命令

| 用途 | 命令 | 出处 |
|---|---|---|
| 安装依赖 | `npm ci --no-audit --no-fund` | `Dockerfile`、`.ai-delivery/features/001-v1/runtime/deployment.json` |
| 网页开发服务器 | `npm run dev:web`（Vite，`/api` 与 `/ws` 代理到 `localhost:8080`） | `package.json`、`vite.config.ts` |
| 构建 | `npm run build`（先 `vite build` 输出到 `dist/web`，再 `tsc -p tsconfig.server.json` 输出到 `dist/server`，不编译 `server/**/*.test.ts`） | `package.json`、`vite.config.ts`、`tsconfig.server.json` |
| 启动 | `npm start`（`node dist/server/server/main.js`） | `package.json` |
| 静态检查 | `npm run lint`、`npm run typecheck` | `package.json` |
| 单元测试 | `npm run test:unit`（`server/**/*.test.ts`、`shared/**/*.test.ts`） | `vitest.unit.config.ts` |
| 集成测试 | `npm run test:integration`（`tests/integration/**/*.test.ts`，测试与钩子超时均为 30 秒，测试文件并行执行；需要 `AIDH_DEP_POSTGRES_*`） | `vitest.integration.config.ts`、`tests/support/server.ts` |
| 端到端测试 | `npm run test:e2e`（Playwright；`baseURL` 取 `AIDH_SERVICE_DEONGAME_URL`，没有时用 `http://localhost:8080`；2 个 worker，不重试，单个用例超时 90 秒，视口 1366×768；`globalSetup` 需要连接数据库） | `playwright.config.ts`、`tests/e2e/global-setup.ts` |

## 5. 外部依赖和配置

### 5.1 外部依赖

- 唯一的外部依赖是 PostgreSQL（依赖名 `postgres`）。接入字段为 `ENDPOINT`、`DATABASE`、`USERNAME`、`PASSWORD`（机密）、`SSLMODE`；平台以容器提供时，镜像、端口、存储和连接映射见声明本身。依赖声明中有探测脚本 `docs/probes/postgres-probe.sh`（只用 bash 和 python3 标准库，支持 cleartext、md5、SCRAM-SHA-256 三种认证）（出处：`docs/dependencies.json`、`docs/probes/postgres-probe.sh`）。
- 依赖声明中的 `secrets` 为空数组（出处：`docs/dependencies.json`）。

### 5.2 环境变量

| 变量 | 作用 | 出处 |
|---|---|---|
| `AIDH_DEP_POSTGRES_ENDPOINT` | `主机:端口`，按最后一个冒号拆分，会去掉 IPv6 地址两侧的方括号；没有端口时用 5432 | `server/db.ts` |
| `AIDH_DEP_POSTGRES_DATABASE` | 库名；为空时用用户名作库名 | `server/db.ts` |
| `AIDH_DEP_POSTGRES_USERNAME`、`AIDH_DEP_POSTGRES_PASSWORD` | 数据库登录凭据 | `server/db.ts` |
| `AIDH_DEP_POSTGRES_SSLMODE` | 为 `disable` 时不用 TLS（默认值）；其他取值都启用 TLS 并校验证书（`rejectUnauthorized: true`） | `server/db.ts` |
| `PORT` | 监听端口，默认 8080；镜像中设为 8080 | `server/main.ts`、`Dockerfile` |
| `LOG_LEVEL` | 日志级别，默认 `info` | `server/app.ts` |
| `NODE_ENV` | 镜像中设为 `production`；代码中没有读取它的地方 | `Dockerfile` |
| `AIDH_SERVICE_DEONGAME_URL` | 端到端测试的目标地址 | `playwright.config.ts` |
| `TEST_RUN_ID` | 测试账号用户名前缀中的运行标识；没有时由时间和随机数生成 | `tests/support/server.ts`、`tests/e2e/helpers.ts` |

- 连接池：最多 10 个连接，连接超时 5000 ms（出处：`server/db.ts`）。

### 5.3 代码中固定的参数

| 参数 | 值 | 出处 |
|---|---|---|
| 请求体上限 | 64 KiB；超过时返回 413 `PAYLOAD_TOO_LARGE` | `server/app.ts` |
| WebSocket 单条消息上限 | 4096 字节 | `server/app.ts` |
| 会话有效期 | 30 天（数据库中的 `expires_at` 与 Cookie 的 `Max-Age` 一致） | `server/auth.ts`、`server/app.ts` |
| 口令散列 | scrypt，N=16384、r=8、p=1、16 字节盐、64 字节输出，存储格式 `scrypt$N$r$p$盐$散列`（base64） | `server/auth.ts` |
| 盲棋计分 | 胜方 +10；负方 −10，但不低于 0（`GREATEST(score - 10, 0)`）；和棋不变；电脑一方不写库；新账号初始积分 1000 | `server/app.ts`、`server/db.ts` |
| 德州扑克 | 小盲 10、大盲 20；每人每手累计投入上限 `HAND_CAP` 为 1000，达到上限即视为全下；新账号初始筹码 1000；电脑玩家入座时筹码 1000；筹码没有下限 | `server/games/poker/hand.ts`、`server/db.ts`、`server/hub.ts` |
| 电脑思考间隔 | 盲棋 600 ms，德州扑克 800 ms；`testSetup.fastTimers` 为 true 时都改为 50 ms | `server/hub.ts` |
| 两手牌之间的间隔 | 3000 ms（`fastTimers` 时 50 ms） | `server/hub.ts` |
| 结算写库重试 | 失败后按 200 ms、1 s、3 s 重试 3 次；可通过 `Hub` 构造参数 `retryDelays` 注入 | `server/hub.ts` |
| 对局结束后房间保留时长 | 盲棋对局结束后，房间在内存中再保留 10 分钟 | `server/hub.ts` |
| 在线判定 | 有打开的 WebSocket，或 10 秒内有请求或消息；WebSocket 关闭 5 秒后重新判定；`sweep()` 每 2 秒检查一次在线状态的变化 | `server/hub.ts`、`server/app.ts` |
| 测试造数开关缓存 | 5 秒 | `server/app.ts` |
| 迁移建表锁 | `pg_advisory_lock(424242)` | `server/db.ts` |

## 6. 数据模型

### 6.1 持久化（PostgreSQL `public` schema，启动时 `CREATE TABLE IF NOT EXISTS`）

出处：`server/db.ts`。

- `users`：`id bigserial PK`、`username text`（保留原样，注册时会去掉首尾空白，见 `server/app.ts` 的 `readCreds`）、`username_key bytea UNIQUE`（用户名 UTF-8 字节的 SHA-256，因此用户名区分大小写、按字节判重，见 `server/auth.ts` 的 `usernameKey`）、`password_hash text`、`score integer DEFAULT 1000 CHECK (score >= 0)`、`chips bigint DEFAULT 1000`（可为负）、`created_at timestamptz`。
- `sessions`：`token_hash text PK`（会话令牌的 SHA-256 十六进制，令牌本身不入库）、`user_id bigint` 引用 `users(id)`，`ON DELETE CASCADE`、`created_at`、`expires_at`。代码中没有清理过期会话的逻辑，过期会话只在查询时按 `expires_at > now()` 排除（出处：`server/auth.ts`）。
- `app_flags`：`key text PK`、`value text`。代码只读取 `test_hooks_enabled` 这个键，值为 `'true'` 时接受测试造数（出处：`server/app.ts`）。应用代码不写这张表；集成测试和端到端测试的 `globalSetup` 会写入 `test_hooks_enabled='true'`（出处：`tests/support/server.ts`、`tests/e2e/global-setup.ts`）。
- 结算写库：盲棋在一个事务内先 `SELECT … FOR UPDATE` 读出参与者的积分，再更新胜负双方；德州扑克在一个事务内对每个真人执行 `chips = chips + delta`（出处：`server/app.ts` 中的 `settleXiangqi`、`addChips`）。

### 6.2 内存模型（服务进程内，重启即丢失）

出处：`server/hub.ts`。

- `Hub.rooms`：房间 ID（`randomUUID()`）→ `Room`；`Hub.userRoom`：用户 ID → 当前房间 ID，一个账号同一时间只能在一个房间中（`ensureFree` 不满足时报 `ALREADY_IN_ROOM`）。
- `Room`：`game`、`hostUserId`、`version`（每次变化加 1）、`status`（`waiting`/`playing`/`finished`）、`members`、`formerMembers`（盲棋对局结束后已解绑、仍可查看结果的成员）、`rng`、`fast`、`testSetup`，以及 `x`（盲棋状态）或 `p`（德州扑克状态）。
- 盲棋状态 `XState`：`mode`（`online`/`bot`）、`board`、`turn`、`red`/`black`、`lastMove`、`captured`、`drawOffer`、`botThinking`、`result`。建房者执红；人机对局中电脑执黑，名为“电脑”。
- 德州扑克状态 `PState`：9 个座位、`reserved`（本手中途离开者的座位，保留到本手结束）、`hand`、`phase`、`handNo`、`dealerSeat`、`lastHandResult`、`nextHandAt`、`leftInHand`、`botCount`。座位上的 `balance` 在建房或加入时取自账号筹码，每手结算写库成功后才更新。

### 6.3 坐标与编码

- 棋盘格子写作 `文件 a–i` + `行 0–9`，例如 `e0`；红方在 0–4 行，黑方开局位置是红方开局位置按行镜像（`y → 9 − y`）（出处：`server/games/xiangqi/engine.ts`）。
- 棋子类型：`K` 将帅、`A` 士、`B` 象、`N` 马、`R` 车、`C` 炮、`P` 兵卒（出处：`shared/types.ts`）。
- 扑克牌写作两个字符：点数 `23456789TJQKA` + 花色 `shdc`，例如 `As`（出处：`server/games/poker/cards.ts`）。

## 7. 接口

### 7.1 通用约定

出处：`server/app.ts`、`server/errors.ts`。

- 请求和响应都是 JSON。出错时返回 `{"error":{"code","message",...}}`，可能附带 `fields`（字段级提示）或 `currentRoomId`。
- 错误码与状态：`VALIDATION_ERROR` 400、`UNAUTHENTICATED` 401、`INVALID_CREDENTIALS` 401、`FORBIDDEN_ORIGIN` 403、`NOT_IN_ROOM` 403、`NOT_HOST` 403、`TEST_HOOKS_DISABLED` 403、`ROOM_NOT_FOUND` 404、`NOT_FOUND` 404（未知的 `/api/*` 路径或非 GET 请求，只在静态网页目录存在时注册）、`USERNAME_TAKEN` 409、`ALREADY_IN_ROOM` 409、`ROOM_FULL` 409、`GAME_STARTED` 409、`NOT_YOUR_TURN` 409、`GAME_NOT_ACTIVE` 409、`NOT_ENOUGH_PLAYERS` 409、`PAYLOAD_TOO_LARGE` 413、`ILLEGAL_MOVE` 422、`ILLEGAL_ACTION` 422、`INTERNAL` 500。Fastify 请求体结构校验失败和其他 4xx 一律映射为 `VALIDATION_ERROR`。
- 身份：会话 Cookie `sid`，属性为 `Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000`；请求为 HTTPS 或带 `x-forwarded-proto: https` 时再加 `Secure`。只有 `/api/*` 和 `/ws` 会解析会话。
- 同源校验：所有 POST 请求和 `/ws` 升级请求，如果带了 `Origin` 头，其 host 必须等于 `x-forwarded-host` 的第一个值或 `Host`，否则返回 403 `FORBIDDEN_ORIGIN`；没有 `Origin` 头的请求不校验。
- 需要登录的接口在未登录时返回 401 `UNAUTHENTICATED`。

### 7.2 REST

| 方法与路径 | 请求 | 成功响应 | 出处 |
|---|---|---|---|
| `GET /healthz` | — | `200 {status:'ok'}`（执行 `SELECT 1`）；数据库不可用时 `503 {status:'db-unavailable'}`，并记一条 `event: db-unavailable` 的 warn 日志 | `server/app.ts` |
| `POST /api/auth/register` | `{username, password}`（不允许额外字段；用户名去掉首尾空白后不能为空，口令不能为空；没有长度或字符集限制） | `201 {user}` 并设置 `sid`；用户名已存在时 409 `USERNAME_TAKEN` | `server/app.ts`、`server/auth.ts` |
| `POST /api/auth/login` | `{username, password}` | `200 {user}` 并设置 `sid`；用户名不存在或口令错误时都返回 401 `INVALID_CREDENTIALS`（用户名不存在时也会计算一次散列） | `server/app.ts`、`server/auth.ts` |
| `POST /api/auth/logout` | — | `204`；已登录时先按主动离开处理当前房间，再删除会话，并清除 Cookie | `server/app.ts` |
| `GET /api/me` | — | `{user: {id, username, score, chips}, currentRoomId}` | `server/app.ts` |
| `GET /api/rooms?game=xiangqi\|poker` | — | `{version, rooms: LobbyRoom[]}` | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms` | `{game, opponent?: 'human'\|'bot', testSetup?}`；盲棋必须给 `opponent` | `201 {roomId, state}` | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms/:id/join` | — | `{state}`；已在该房间时直接返回 | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms/:id/leave` | — | `{state \| null}` | `server/app.ts`、`server/hub.ts` |
| `GET /api/rooms/:id/state` | — | `{state}`；现成员和 `formerMembers` 可以读取 | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms/:id/xiangqi/move` | `{from, to}`，两者都须匹配 `^[a-i][0-9]$` | `{state}` | `server/app.ts` |
| `POST /api/rooms/:id/xiangqi/resign` | — | `{state}` | `server/app.ts` |
| `POST /api/rooms/:id/xiangqi/offer-draw` | — | `{state}`；人机对局不能提和 | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms/:id/xiangqi/respond-draw` | `{accept: boolean}` | `{state}` | `server/app.ts` |
| `POST /api/rooms/:id/poker/add-bot` | — | `{state}`；只有房主可以调用，只能在 `waiting` 或 `between-hands` 阶段调用 | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms/:id/poker/start` | — | `{state}`；只有房主可以调用，只能在 `waiting` 阶段调用，至少要有 2 个可参加的座位 | `server/app.ts`、`server/hub.ts` |
| `POST /api/rooms/:id/poker/action` | `{type: fold\|check\|call\|bet\|raise\|allin, amount?: 正整数}`；`bet`/`raise` 必须带 `amount`，表示“加到”的金额 | `{state}` | `server/app.ts`、`server/games/poker/hand.ts` |

- 除 `/healthz` 和 `register`/`login`/`logout` 外，上表中的接口都要求登录（出处：`server/app.ts` 中的 `requireUser`）。
- `state` 是 `RoomView`，按请求者过滤（见 7.4）（出处：`server/hub.ts` 中的 `view`）。

### 7.3 WebSocket `/ws`

出处：`server/app.ts`、`web/src/api.ts`。

- 升级前先做同源校验和会话校验，未登录时以 401 拒绝；连接建立时如果用户在某个房间中，会立即推送一次 `room`。
- 客户端 → 服务端：`{type:'ping'}`（服务端回 `{type:'pong'}`）、`{type:'subscribe-lobby', game}`（服务端立即回一次 `lobby`）、`{type:'unsubscribe-lobby'}`；无法解析的消息直接忽略。每条消息都会刷新发送者的在线时间。
- 服务端 → 客户端：`{type:'lobby', game, version, rooms}`；`{type:'room', state}`（发给房间成员和 `formerMembers`，每人收到按自己过滤的视图）；`{type:'me', user}`（结算后）；`{type:'room-closed', roomId, reason}`，`reason` 为 `empty` 或 `settle-failed`。
- 网页客户端：优先用 WebSocket，每 20 秒发一次 ping。5 秒内没有连上，或连续断开 3 次后，改为每秒轮询 `GET /api/rooms`、`GET /api/me`、`GET /api/rooms/:id/state`，同时每 15 秒重试一次 WebSocket；断开后重连的间隔依次为 1、2、5 秒（出处：`web/src/api.ts` 中的 `useLive`）。

### 7.4 视图与隐藏信息

出处：`server/hub.ts`、`shared/types.ts`。

- REST 和 WebSocket 都通过 `Hub.view(room, viewerId)` 生成视图。
- 盲棋：`pieces` 中只有已翻开的棋子带 `type`，盖着的棋子只有 `square`、`side`、`revealed:false`。被吃掉的暗子会在 `captured` 和 `lastMove.captured` 中公开身份并标记 `wasHidden`。
- 德州扑克：每个座位的 `holeCards` 只对本人返回；摊牌时，只在 `between-hands` 阶段按 `lastHandResult.showdown` 返回参与摊牌者的底牌；其他情况为 `null`。座位上显示的 `chips` 等于桌上余额减去本手已投入的筹码。
- 盲棋电脑只接收按其所执一方过滤后的棋子列表；德州扑克电脑只接收自己的底牌和公共牌（出处：`server/hub.ts` 中的 `schedule`/`schedulePoker`、`server/games/xiangqi/bot.ts`、`server/games/poker/bot.ts`）。

### 7.5 测试造数 `testSetup`

出处：`server/app.ts`、`server/testSetup.ts`、`server/hub.ts`。

- 只有 `app_flags.test_hooks_enabled = 'true'` 时，`POST /api/rooms` 才接受 `testSetup`，否则返回 403 `TEST_HOOKS_DISABLED`；参数不合法时返回 400 `VALIDATION_ERROR`。
- 允许的字段：`seed`（字符串，作为 `Rng` 的种子）、`fastTimers`（布尔值）、`xiangqiLayout`（`{red, black}`，每方 15 个非将帅开局格到类型的映射，类型组合必须与标准开局一致）、`xiangqiPosition`（`{pieces:[{square, side, type, revealed}], turn}`：盖着的棋子必须位于本方的非将帅开局格，每方恰好一个将帅；与 `xiangqiLayout` 不能同时给）、`pokerDecks`（每手预置的牌序，牌不能重复，每副最多 52 张；剩余的牌随机洗）。

## 8. 游戏规则的实现

### 8.1 盲棋

出处：`server/games/xiangqi/engine.ts`、`server/hub.ts`。

- 开局：将帅在标准位置且翻开；每方其余 15 枚棋子（车 2、马 2、象 2、士 2、炮 2、兵 5）只在本方 15 个开局格之间洗牌，两方各用 `Rng` 独立洗（`randomLayout`）。红方先走。
- 走法：盖着的棋子按所在开局格对应的类型走（`positionType`），走过一次即翻开（`apply` 把 `revealed` 设为 true）；翻开的棋子按真实身份走。
- 士：盖着时只能在九宫内走；翻开后不受九宫限制，全盘斜走一格。象：盖着时不能过河；翻开后可以过河；无论是否翻开都受塞象眼限制。兵：按当前所在半场决定能否横走，只能向对方方向前进一格；没有翻开后改变方向的逻辑。将帅不出九宫。
- 合法着法不能让自己被将，也不能让将帅照面（`isSafe`）。
- 走子后，如果轮到的一方没有合法着法：被将时判 `checkmate`，否则判 `stalemate`，两种情况都是走子方胜。
- 其他结束方式：认输（`resign`）；对局进行中主动离开或退出登录（`leave`），判离开方负；双方同意和棋（`draw`）。断线不会结束对局，也没有计时。
- 提和：只在联机对局中可用；同一时间只能有一个待答复的提和；被提和的一方不答复而直接走子，视为拒绝；提和方自己走子不会撤销提和。
- 结束后：成员从 `userRoom` 解绑，计入 `formerMembers`，可以立即去开新房间；随后结算写库，成功后把 `result.scoreChanges` 推送给双方，并向每人推送一次 `me`。
- 大厅中只列出联机模式、`waiting` 状态、只有 1 名成员的盲棋房间；第二人加入后对局立即开始。等待中的房主离开时房间关闭（`room-closed`，`reason` 为 `empty`）。
- 电脑：用 2 层极小化搜索并做剪枝；暗子的估值按该方尚未出现的棋子类型的平均价值计算；分值相同的着法用 `Rng` 随机选一个（出处：`server/games/xiangqi/bot.ts`）。

### 8.2 德州扑克

出处：`server/games/poker/hand.ts`、`server/games/poker/cards.ts`、`server/hub.ts`。

- 无限注，最多 9 座。建房者坐 0 号座；后来的人按座位号从小到大坐第一个空座（被 `reserved` 的座位除外）。大厅列出入座人数加保留座位数少于 9 的房间。
- 房主可以加入电脑（名为“电脑N”）；房主点“开始”后连续发牌，每手结束后间隔 3 秒自动开始下一手。可参加一手的座位是电脑或在线的真人；不足 2 个时回到 `waiting`。
- 庄家：第一手为座位号最小的可参加座位，之后每手顺时针移到下一个可参加座位。只有 2 人时庄家下小盲；否则庄家左侧依次为小盲、大盲。从小盲起逐人发底牌，每人 2 张。
- 下注：最小下注额为大盲；最小加注额为上一次的完整加注额。不完整的加注不会重新开放已行动玩家的加注权。每人每手投入达到 1000 时即视为全下。
- 只按全下玩家的投入额分层计算主池和边池；摊牌时取 7 张中最好的 5 张比较大小；平分时的余数给庄家左侧最近的赢家；只剩一人未弃牌时，该玩家直接赢得全部投入。
- 结算：进入 `settling` 阶段，只为真人写库，写库成功后才更新桌上余额，再进入 `between-hands`。筹码没有下限，余额为零或负数的玩家照常参加下一手。
- 一手进行中主动离开：按弃牌处理；该玩家本手已投入的筹码立即从账号中扣除；其座位保留到本手结束。房主离开后，最早加入的真人成为新房主；没有真人时房间关闭。断线不会被弃牌，但断线玩家不参加下一手。
- 电脑：翻牌前按两张底牌的点数估算牌力，翻牌后按牌型类别估算，再加一点随机扰动；按牌力在加注、过牌、跟注、弃牌中选择（出处：`server/games/poker/bot.ts`）。

### 8.3 结算失败

- 结算写库首次失败后最多重试 3 次，仍然失败时房间解散，成员收到 `room-closed`（`reason` 为 `settle-failed`），积分和筹码保持不变。网页提示“结算失败，本局作废，房间已解散（积分与筹码未变）”（出处：`server/hub.ts` 中的 `settleWithRetry`、`web/src/pages/RoomPage.tsx`）。

## 9. 网页

出处：`web/src/App.tsx`、`web/src/pages/*`、`web/src/api.ts`。

- 路由：`/login`、`/register`（`AuthPage`）；`/lobby`（`LobbyPage`，需要登录）；`/rooms/:id`（`RoomPage`，需要登录，内部按游戏渲染 `XiangqiRoom` 或 `PokerRoom`）。其他路径根据 `GET /api/me` 的结果跳转：未登录去 `/login`，在房间中去该房间，否则去大厅。
- 服务端只在 `dist/web` 存在时托管静态网页；GET 请求访问非 `/api/*` 的未知路径时返回 `index.html`（出处：`server/app.ts`）。
- 页面文案为中文（`<html lang="zh-CN">`）。关键控件带有无障碍角色和可见名称，例如 `role="status"` 的“当前玩家”“盲棋积分”“德州扑克筹码”“对局状态”“牌局阶段”“底池”“筹码”，`role="grid"` 的“棋盘”，`role="region"` 的“牌桌”，`role="tablist"` 的“选择游戏”，以及“房间列表”“公共牌”。代码中没有使用 `data-testid`（出处：`web/index.html`、`web/src/pages/*.tsx`）。
- 顶栏的“退出登录”调用 `POST /api/auth/logout`；认输、离开房间没有二次确认框（出处：`web/src/pages/TopBar.tsx`、`web/src/pages/XiangqiRoom.tsx`、`web/src/pages/RoomPage.tsx`）。

## 10. 部署与运维

- 镜像：分两个阶段构建。构建阶段执行 `npm ci`、`npm run build`、`npm prune --omit=dev`；运行阶段只复制 `package.json`、`node_modules`、`dist`，以用户 `10001` 运行，暴露 8080，启动命令为 `node dist/server/server/main.js`。`.dockerignore` 排除了 `node_modules`、`dist`、`.git`、`.ai-delivery`、`tests` 等（出处：`Dockerfile`、`.dockerignore`）。
- 部署声明：服务名 `deongame`，端口 8080，健康检查路径 `/healthz`，对外暴露（出处：`docs/deployment.json`）。
- 数据库迁移在服务启动时执行，用咨询锁串行化，只做 `CREATE TABLE IF NOT EXISTS`；没有版本化的迁移脚本（出处：`server/db.ts`、`server/main.ts`）。
- 日志：Fastify 自带的 pino 输出 JSON，`level` 字段为文本标签。请求日志只记录方法和路由模板，响应日志只记录状态码。业务事件有 `xiangqi-settled`、`poker-settled`（含各人筹码变化）和 `db-unavailable`；结算失败与未预期的错误按 `error` 级别记录（出处：`server/app.ts`、`server/main.ts`）。
- 错误日志规则：`level` 为 `error` 或 `fatal`、匹配 Node 未捕获异常的文本行、5 分钟内出现 3 次 `event=db-unavailable`（出处：`docs/deployment.json` 中的 `operations.errorLogRules`）。
- 服务没有水平扩展能力：房间与对局只在单个进程的内存中，重启后进行中的对局全部丢失（出处：`server/hub.ts`、`docs/deployment.json`）。

## 11. 约定

- 目录：服务端 `server/`；游戏的纯逻辑和电脑放在 `server/games/<游戏>/`；前后端共用的类型放在 `shared/types.ts`；网页放在 `web/`（出处：仓库结构、`tsconfig.json`）。
- 服务端相对导入写 `.js` 后缀（NodeNext）；网页按 Bundler 解析，不写后缀（出处：`server/*.ts`、`web/src/*.tsx`）。
- 业务错误统一抛 `AppError`（通过 `E.*` 构造），由全局错误处理器转换成错误响应（出处：`server/errors.ts`、`server/app.ts`）。
- 随机性统一来自 `Rng`，每个房间一个实例，可以通过 `testSetup.seed` 固定（出处：`server/rng.ts`、`server/hub.ts`）。
- ESLint：在推荐规则基础上关闭 `no-explicit-any`；未使用的变量和参数以 `_` 开头时允许存在（出处：`eslint.config.js`）。
- 测试数据：集成测试账号的用户名前缀为 `it-<运行标识>-<pid>-`，端到端测试为 `e2e-<运行标识>-<pid>-<worker>-`，测试结束时按前缀删除这些账号（会话随账号级联删除）（出处：`tests/support/server.ts`、`tests/e2e/helpers.ts`）。
- 端到端测试通过“用户名”“密码”标签和“注册”按钮注册，以 `role=status` 的“当前玩家”判断已登录；`setScore` 辅助函数直接改数据库中的积分（出处：`tests/e2e/helpers.ts`）。

## 12. 测试现状

| 类别 | 文件 | 出处 |
|---|---|---|
| 单元测试 | `server/games/xiangqi/engine.test.ts`、`server/games/poker/hand.test.ts`、`server/hub.test.ts` | 仓库文件 |
| 集成测试（需要真实 PostgreSQL） | `tests/integration/auth.test.ts`、`xiangqi.test.ts`、`poker.test.ts`、`realtime.test.ts` | 仓库文件 |
| 端到端测试（需要运行中的服务和数据库） | `tests/e2e/account-lobby.spec.ts`、`xiangqi.spec.ts`、`poker.spec.ts` | 仓库文件 |

- 集成测试在进程内启动服务（随机端口，`webRoot` 设为不存在的路径），连接 `AIDH_DEP_POSTGRES_*` 指向的库，并在启动时开启测试造数开关（出处：`tests/support/server.ts`）。
