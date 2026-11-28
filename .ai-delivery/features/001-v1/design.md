# DeonGame 对战游戏大厅技术方案

> 依据：意图第 2 版（G1 已确认，含 Q1–Q5、R1–R5 的人工答案）、规格 `spec.md`（FR-001—FR-062、AC-1—AC-11、假设 A-1—A-19）、项目宪章、平台参考文档。本次没有 `g2Decisions`。
> 项目现状：仓库只有 `README.md` 与 `.ai-delivery/`，没有代码，也没有 `.ai-delivery/system-current.md`（交付输入 `project.hasSystemCurrentAndDeployment=false`）。因此本方案是从零搭建的全部架构决定；没有需要沿用的既有结构、构建、CI 或部署脚本。

## 技术上下文（Technical Context）

### 已由文档写明、直接引用的事实

| 编号 | 事实 | 出处 |
|---|---|---|
| D-1 | 执行环境预装 Node 22、Playwright 与 Chromium；可在 Pod 内 `localhost` 启动应用并用 Playwright 驱动 Chromium | `runtime/agent-pod.md` |
| D-2 | 服务镜像按 Dockerfile 构建，镜像用户必须是非 root 数值 UID；对外服务经平台网关得到 HTTPS 地址，TLS 在网关终止后以 HTTP 转发到服务端口 | `runtime/candidate.md` |
| D-3 | 服务、测试只从 `AIDH_DEP_{N}_*` 读依赖配置；对外服务地址为 `AIDH_SERVICE_{N}_URL`；`functionalTests` 部署后对着测试环境执行，并注入依赖 `test` 实例的 `AIDH_DEP_*` | `runtime/dependency-declaration.md`、`runtime/candidate.md` |
| D-4 | 容器依赖不以 root 运行，须在 `runAs` 写镜像内已有的非 root UID/GID；持久存储挂载根目录属主不是该用户，独占数据目录要放在子目录 | `runtime/dependency-declaration.md` |
| D-5 | 探测环境只有 `bash`、`timeout`、`grep`、`sed`、`head`、`curl`、`jq`、`openssl`、`python3`、`node`（没有 `psql`、没有 npm 包） | `runtime/catalog-facts.md` |
| D-6 | Playwright 可监听页面的 WebSocket 帧（`page.on('websocket')`、`ws.on('framereceived')`）与 HTTP 响应（`page.on('response')`），可据此检查浏览器收到的数据 | Playwright 官方文档 “Network → WebSockets”、`Page` 事件 |
| D-7 | Node 22 内置 `crypto.scrypt`、`crypto.randomBytes`、`crypto.timingSafeEqual`，口令散列无需第三方库 | Node.js 官方文档 `crypto` 模块 |
| D-8 | PostgreSQL 14 起 `password_encryption` 默认 `scram-sha-256`；官方镜像对 host 连接按该方式认证 | PostgreSQL 官方文档 “Password Authentication”；镜像入口脚本第 266–277 行（实验 E-2 读到） |

### 不确定项与结论

| 编号 | 不确定项（会改变的决定） | 结论 | 证据 |
|---|---|---|---|
| U-1 | 执行环境预装的 Chromium 对应哪个 `@playwright/test` 版本（决定 e2e 依赖锁定的版本；版本不匹配时 `npx playwright test` 找不到浏览器而失败） | 预装浏览器为 `chromium-1255`、`chromium_headless_shell-1255`，`PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`；对应版本是 `playwright-core` **1.65.1**（1.64.0 对应 1248）。锁定 `@playwright/test` 为精确版本 `1.65.1` | 实验 E-1 |
| U-2 | 官方 `postgres` 镜像以非 root 运行时用哪个 UID/GID、数据目录怎么放（决定依赖声明的 `runAs` 与 `PGDATA`） | `postgres:16-bookworm` 内建用户 `postgres` 为 uid 999 / gid 999；默认 `PGDATA=/var/lib/postgresql/data`；入口脚本以当前 uid 运行 `initdb`。按 D-4，把存储挂载在 `/var/lib/postgresql/data`，`PGDATA` 设为其子目录 `/var/lib/postgresql/data/pgdata`，`runAs` 999:999 | 实验 E-2 |
| U-3 | 平台网关是否转发 WebSocket 升级请求（决定实时通道能否只用 WebSocket） | **待验证假设 H-1**（本会话无法访问测试环境网关）。方案不依赖它：实时推送用 WebSocket，同时内置 HTTP 轮询后备（见 TD-005），网关不支持时自动降级，产品行为不变 | 见“开放决策” H-1 |
| U-4 | `functionalTests` 与 G3 的执行环境能否连到依赖 `test` 实例的 PostgreSQL（决定测试造数开关能否靠写库开启） | **待验证假设 H-2**。文档写明会注入 `test` 实例的 `AIDH_DEP_*`（D-3），按此推定可达；后备做法见“开放决策” H-2 | `runtime/candidate.md`；见 H-2 |

没有其他会改变决定的不确定项：象棋与扑克规则引擎、牌型比较、电脑走法均为项目自写的纯逻辑，没有第三方行为需要取证。

## 治理与技术约束

| 约束 | 出处 | 设计响应 |
|---|---|---|
| 优先最简单架构 | 宪章“产品与架构” | 单个服务（一个 Node 进程同时提供网页、REST 与 WebSocket）+ 一个 PostgreSQL；房间与进行中的对局只在服务内存中（TD-002、TD-004） |
| 凭据留在服务端；不记录 secret 或客户内容 | 宪章“安全与隐私” | 口令只存 scrypt 散列；会话令牌只存 SHA-256 散列；日志不写口令、令牌、Cookie、请求体、隐藏棋子身份与底牌（TD-009、TD-012） |
| 验证输入、least privilege | 宪章“安全与隐私” | 所有 REST 请求体用 JSON Schema 校验；服务端判定一切规则与权限；玩家只能操作自己所在房间与自己的棋子/座位（FR-062） |
| 每项用户可见能力有可独立执行的验收场景；外部集成针对真实测试服务 | 宪章“测试与质量” | 唯一外部依赖 PostgreSQL 在 dev/test 均为真实实例（`realInstance` 全 true）；端到端用例对着测试环境运行（TD-013） |
| 隐藏信息不下发浏览器 | FR-060、FR-061、AC-11 | 服务端按“观察者”生成视图，盖子身份与他人底牌永不进入任何响应或推送（TD-006） |
| 不设行动时限 | Q4、R2 答案、规格“产品质量要求” | 服务端不设走子/下注超时；只有电脑的“思考间隔”和两手牌之间的结果展示间隔这类展示节奏（可由测试造数调快） |

## 架构概览（Architecture）

```
浏览器（React SPA）
   │  HTTPS（平台网关终止 TLS）
   ▼
服务 deongame（Node 22 + TypeScript + Fastify，单实例，端口 8080）
   ├─ 静态网页（Vite 构建产物）
   ├─ REST /api/*：账号、大厅、房间、对局动作、对局视图
   ├─ WebSocket /ws：大厅列表与房间视图的推送（不可用时客户端改为轮询 REST）
   ├─ 内存：房间、对局状态（盲棋引擎 + 电脑；德州扑克引擎 + 电脑玩家）、在线状态
   └─ PostgreSQL 客户端（pg）
   ▼
依赖 postgres（PostgreSQL 16，平台以容器运行）：账号、会话、积分、筹码、测试开关
```

- 一切规则（走子合法性、翻开、终局、下注、比牌、结算）在服务端判定；浏览器只发“意图”（走哪一步、什么下注动作），只收按观察者过滤后的视图。
- 动作走 REST（请求-响应，便于错误码与测试），状态变化后服务端向相关连接推送新视图；任何时刻也可以用 `GET /api/rooms/{id}/state` 读到同一份视图。

## 技术决策与替代方案

| 决策 ID | 选择 | 理由 | 已考虑替代方案 | 证据 | 来源 |
|---|---|---|---|---|---|
| TD-001 | 服务端 Node 22 + TypeScript（ESM）+ Fastify 5；前端 React 18 + Vite + TypeScript；一个 npm 包（根目录 `package.json`）同时容纳前后端与测试 | 执行环境预装 Node 22（D-1）；前后端同一语言可共享视图类型；Fastify 自带 JSON Schema 输入校验与 JSON 日志（pino）；单包最简单 | Java/Spring 或 .NET（也预装，但前端仍需 JS，两套工具链）；Express（需另加校验与日志库）；npm workspaces 多包（本规模不需要） | D-1、D-7 | 宪章“最简单架构”、FR 全部 |
| TD-002 | 单个服务 `deongame`、单实例运行；房间、对局、在线状态放在进程内存 | 回合制、无时限，单实例足以；联机同步、断线重连只需同一进程内的状态；无需消息总线或共享缓存 | 多实例 + Redis 共享房间状态（增加依赖与一致性问题，无获批准的规模要求） | 规格“性能、可靠性”无额外要求 | FR-012—FR-017、FR-034、FR-053 |
| TD-003 | 持久化用 PostgreSQL 16（依赖 `postgres`，平台容器），驱动 `pg`；只存账号、会话、积分、筹码与测试开关 | 积分与筹码须“跟随账号长期保存”、重新登录一致（FR-039、FR-051），服务容器无持久存储；PostgreSQL 支持原子的 `UPDATE … SET score = GREATEST(score-10,0)` 与事务结算 | SQLite 文件（服务容器重建即丢数据）；只放内存（不满足 FR-039） | 实验 E-2、D-4、D-8 | FR-006、FR-038、FR-039、FR-051 |
| TD-004 | 进行中的对局不持久化；服务重启时进行中的房间与对局作废，积分、筹码只在结算时写库（盲棋在终局时、扑克在每手结算或玩家中途离开时） | 最简单；结算是原子写，作废的对局不会产生半截积分；无获批准的可用率要求 | 把对局状态写库以便重启后恢复（复杂度高，本次不需要） | — | FR-033、FR-038、FR-049 |
| TD-005 | 实时通道：WebSocket `/ws`（库 `@fastify/websocket`）推送；客户端 5 秒内连不上或连续断开 3 次时，改为每 1 秒轮询 `GET /api/rooms/{id}/state` 与 `GET /api/rooms`（带 `version` 跳过未变化的渲染），并每 15 秒重试 WebSocket | 回合制游戏推送即可满足“另一方看到相同结果”；轮询后备使方案不依赖网关是否支持 WebSocket（U-3/H-1）；轮询复用同一视图接口，额外工作量小 | 只用轮询（大厅与对局都有约 1 秒延迟）；Server-Sent Events（同样可能被网关缓冲，且仍需动作走 REST）；Socket.IO（多一层协议，收益不大） | 开放决策 H-1 | FR-012、FR-028、FR-034、FR-045、A-4 |
| TD-006 | 隐藏信息：服务端为每个观察者生成视图（`RoomView`），盖着且未被吃的棋子只带位置与阵营、不带身份；他人底牌与未发出的牌永不进入视图；推送与 REST 共用同一生成函数；电脑对手/电脑玩家的决策函数只接收同样过滤后的视图 | 满足 R4/AC-11，且同一函数保证两条通道一致；电脑“看不到”盖子与他人底牌（A-14、意图假设 4）由输入数据本身保证 | 下发全量数据由前端隐藏（违反 FR-060/061）；对数据加密下发（仍在浏览器内可解） | D-6（验收方式） | FR-036、FR-043、FR-060、FR-061 |
| TD-007 | 身份：用户名 + 口令；口令用 Node `crypto.scrypt`（N=16384, r=8, p=1, 16 字节随机盐）散列；登录成功签发 32 字节随机会话令牌，放 HttpOnly、SameSite=Lax 的 Cookie `sid`（经 HTTPS 访问时加 Secure），库中只存令牌的 SHA-256；会话 30 天有效；退出删除会话 | 无第三方依赖（D-7）；令牌泄露库也拿不到可用值；Cookie 自动随 WebSocket 升级请求发送，无需在前端保存令牌 | JWT（无法服务端吊销）；bcrypt/argon2 第三方库（需原生编译）；令牌存 localStorage（易被脚本读取） | D-7 | FR-001—FR-005、FR-007 |
| TD-008 | 跨站防护：所有改变状态的 `POST` 与 WebSocket 升级都校验 `Origin` 头的主机与请求 `Host`（或 `X-Forwarded-Host`）一致，不一致返回 403 `FORBIDDEN_ORIGIN` / 拒绝升级 | SameSite=Lax 之外再挡跨站 WebSocket 劫持；无需前端令牌 | CSRF 令牌（多一套状态） | — | FR-062 |
| TD-009 | 日志：Fastify 内置 pino 输出 JSON 行到标准输出，`level` 输出为文字（`info`/`warn`/`error`/`fatal`），消息字段 `msg`；关闭默认的请求体与头记录，只记方法、路由模板、状态码、耗时、用户 id；禁止记录口令、Cookie、令牌、盖子身份、底牌、牌堆 | 平台按 `errorLogRules` 从日志识别问题（`runtime/candidate.md`）；宪章不记 secret 与客户内容 | 默认 pino 数字级别（规则需按数字比较，可读性差） | `runtime/candidate.md` | 宪章“安全与隐私” |
| TD-010 | 随机性：盲棋洗子、发牌、电脑决策都用一个可设种子的伪随机数生成器（如 xoshiro128\*\*/sfc32，自写约 20 行）；正式运行时种子取自 `crypto.randomBytes`；测试造数可指定种子或直接指定布局/牌序（TD-014） | 正式运行不可预测；测试可复现 | `Math.random`（不可设种子） | — | FR-021、可测性 |
| TD-011 | 盲棋电脑：对合法着法做 2 层 alpha-beta 搜索，评估 = 子力价值和（盖子按其所在方剩余未翻开身份的平均价值计）+ 将军/被将惩罚；同分着法用种子随机选；每步出手前等待“思考间隔”600 ms（测试可调快） | 只要求“合法的一步”和一个难度（FR-036）；2 层搜索在 9×10 棋盘上毫秒级完成，又不至于乱走；平均价值估计符合“电脑看不到盖子”的约束 | 纯随机合法着法（太弱，体验差）；更深搜索/开源引擎（不支持揭棋规则） | — | FR-036、AC-7 |
| TD-012 | 德州扑克电脑玩家：按“底牌强度 + 已成牌型 + 需跟注额”的简单规则表决策（强牌加注、中等跟注/过牌、弱牌能过则过否则弃牌，含少量种子随机），只能读到自己的底牌与公开信息；出手前等待 800 ms（测试可调快） | FR-043 只要求合法行动与一种水平；规则表易测、确定 | 蒙特卡洛胜率估算（多花实现时间，收益不大） | — | FR-041、FR-043 |
| TD-013 | 测试栈：单元与集成测试 Vitest；端到端 `@playwright/test` 精确锁定 `1.65.1` 并使用预装浏览器（不执行 `playwright install`） | Vitest 原生支持 TypeScript/ESM，与 Vite 同源；Playwright 版本必须与预装 Chromium 1255 对应 | Jest（ESM 支持差）；浮动版本的 Playwright（版本不匹配时找不到浏览器） | 实验 E-1、D-1 | 宪章“测试与质量” |
| TD-014 | 测试造数入口：在正常的“创建房间”请求上增加可选字段 `testSetup`（种子、指定盲棋布局或整盘局面、指定若干手牌的牌序、调快展示节奏）；只有库表 `app_flags` 中 `test_hooks_enabled='true'` 时才接受，否则返回 403 `TEST_HOOKS_DISABLED`；该开关只由测试在 dev/test 实例中写入，正式环境的库从不写入 | 揭棋布局与发牌是随机的，象过河、将死、负数筹码、牌型比较等场景靠随机等不到，必须能指定（可测性要求）；挂在已有接口上，不另加测试专用端点；开关放在数据而非镜像或环境变量，同一镜像在正式环境天然关闭，且不依赖平台向服务容器注入额外变量 | 环境变量开关（部署声明不能给服务设环境变量，平台也未写明会向服务容器注入项目机密）；独立的 `/api/test/*` 端点（规则不鼓励为测试另加端点） | `runtime/candidate.md`（服务容器注入的变量只有 `AIDH_SERVICE_*`、`AIDH_DEP_*`）；H-2 | 可测性、FR-021、FR-026、FR-029、FR-048、FR-050 |
| TD-015 | 前端：React SPA，路由 `/login`、`/register`、`/lobby`、`/rooms/{id}`；棋盘与牌桌用 SVG/CSS 自绘（无图片素材依赖）；关键控件按“可测性约定”的角色与名称实现 | 无原型材料，自绘便于做出统一、精致的观感（LF-007）且可访问 | Canvas 绘制（无法按角色定位、无障碍差）；第三方棋盘组件（不支持暗子） | — | LF-001—LF-007 |
| TD-016 | 部署：一个 Dockerfile（多阶段：`node:22-bookworm-slim` 构建 → 运行镜像只含产物与生产依赖，`USER 10001`），服务端口 8080，健康检查 `/healthz`；数据库结构由服务启动时执行的迁移建立（`CREATE TABLE IF NOT EXISTS`，在 `pg_advisory_lock` 内执行，多进程同时启动不冲突） | 平台按部署声明构建与部署（D-2）；无迁移工具依赖；集成测试多进程并行启动时安全 | 独立迁移任务/工具（如 node-pg-migrate，多一个部署步骤） | `runtime/candidate.md` | — |

## 技术先后依赖

- 数据库迁移（`users`、`sessions`、`app_flags` 三张表）必须先于账号接口与积分/筹码结算，因为它们直接读写这些表。
- 视图类型（下文 `RoomView`、`LobbyRoom` 等，前后端共享的 TypeScript 类型）必须先于前端页面与服务端推送的实现定稿，因为两侧都按它编译；字段改动会同时影响两侧。
- 盲棋规则引擎（着法生成、将军判定、终局判定）必须先于盲棋电脑与盲棋房间动作接口，因为电脑只能从引擎给出的合法着法中选择，接口用引擎判定合法性。
- 扑克牌型比较与下注/边池结算必须先于扑克电脑玩家与扑克动作接口，原因同上。
- 观察者视图生成（TD-006）必须先于 WebSocket 推送与 `GET /api/rooms/{id}/state`，因为两者共用它；任何通道都不得绕过它直接序列化对局内部状态。
- `testSetup` 与 `app_flags` 开关（TD-014）必须先于依赖固定布局、固定牌序的集成与端到端用例，因为这些用例靠它构造场景。
- `@playwright/test` 必须锁定 1.65.1（实验 E-1），端到端用例才能使用执行环境预装的 Chromium 1255；改版本前必须确认预装浏览器同步升级。

## 领域与数据模型

### 持久化（PostgreSQL，库名由接入字段 `DATABASE` 给出，默认 schema `public`）

| 表 | 字段 | 类型与约束 | 说明 |
|---|---|---|---|
| `users` | `id` | `bigserial` 主键 | |
| | `username` | `text` not null，唯一；区分大小写；去掉首尾空格后 1–32 个字符（见下“输入校验”） | FR-001、FR-002、A-2 |
| | `password_hash` | `text` not null，格式 `scrypt$16384$8$1$<盐 base64>$<散列 base64>` | TD-007 |
| | `score` | `integer` not null default 1000，`check (score >= 0)` | 盲棋积分，FR-006、FR-038 |
| | `chips` | `bigint` not null default 1000（无下限） | 德州扑克筹码，FR-006、FR-050 |
| | `created_at` | `timestamptz` not null default now() | |
| `sessions` | `token_hash` | `text` 主键（会话令牌的 SHA-256 十六进制） | TD-007 |
| | `user_id` | `bigint` not null，外键 → `users.id` `on delete cascade` | |
| | `created_at`、`expires_at` | `timestamptz` not null；`expires_at = created_at + 30 天` | |
| `app_flags` | `key` | `text` 主键 | TD-014 |
| | `value` | `text` not null | 本次只用 `test_hooks_enabled`（值 `'true'` 时开启测试造数） |

- 结算写法：盲棋终局在一个事务内更新双方：胜方 `score = score + 10`，负方 `score = GREATEST(score - 10, 0)`，和棋不写（FR-038）；电脑一方不写。扑克每手结算按每名真人玩家的净变化 `chips = chips + delta` 写一次（一个事务）；中途离开的玩家在离开时立即写 `-已投入`，结算时不再计入（FR-052）。
- 不保存对局记录（Q5 答案）。

### 内存模型（服务进程内，不持久化）

- **房间 Room**：`id`（UUID）、`game`（`xiangqi` / `poker`）、`hostUserId`、成员（真人与电脑座位）、`status`（`waiting` / `playing` / `finished`）、`version`（每次状态变化 +1）、`createdAt`、可选 `testSetup`。玩家 → 房间的映射保证“一个账号同一时间只在一个房间”（FR-016）。
- **盲棋对局**：棋盘 9×10；每枚棋子 `{side, actualType, revealed, square}`，盖子的 `actualType` 只存在服务端；`turn`、`drawOffer`、`lastMove`、`captured`、`result`。
- **扑克牌桌**：9 个座位、`dealerSeat`、牌堆（服务端私有）、每座底牌（私有）、公共牌、`phase`、每手投入 `committed`（上限 1000，FR-046）、本轮下注、边池、`toActSeat`、上一手结果。
- **在线状态**：每个用户最近一次 WebSocket 消息或 HTTP 请求的时间；WebSocket 连接打开期间视为在线；关闭且 5 秒内无新连接、或使用轮询时 10 秒内无请求，视为断线（FR-034、FR-053 的“断线”）。

### 坐标与编码约定（接口与视图共用）

- 盲棋格子：`<列><行>`，列 `a`—`i`（从红方左手边起），行 `0`—`9`（红方底线为 0，黑方底线为 9）。例：红帅 `e0`，黑将 `e9`，红方左车位 `a0`。
- 棋子类型：`K` 将/帅、`A` 士/仕、`B` 象/相、`N` 马、`R` 车、`C` 炮、`P` 兵/卒。阵营 `red` / `black`。
- 扑克牌：两字符，点数 `2-9 T J Q K A` + 花色 `s h d c`，例 `As`、`Td`。座位号 `0`—`8`。

## Component 边界与项目结构

| 目录（一级） | 组件 | 职责与边界 |
|---|---|---|
| `server/` | HTTP/WebSocket 服务 | 启动、配置读取（只读 `PORT` 与 `AIDH_DEP_POSTGRES_*`）、迁移、账号与会话、房间管理、在线状态、视图生成、推送、结算写库、静态网页托管、测试造数开关 |
| `server/games/xiangqi/` | 盲棋规则引擎与电脑 | 纯函数/纯类，不访问网络与数据库：开局洗子、着法生成（盖子按位置类型、翻开后按真实身份及 FR-026 例外）、将军/照面/困毙/将死判定、电脑选着 |
| `server/games/poker/` | 德州扑克引擎与电脑玩家 | 纯逻辑：发牌、盲注、行动合法性、每手投入上限 1000、边池、7 选 5 牌型比较、平分与余数分配（A-15）、电脑决策 |
| `shared/` | 前后端共享类型 | `RoomView`、`LobbyRoom`、错误码等 TypeScript 类型（只有类型与常量） |
| `web/` | 浏览器端 SPA | 页面、棋盘/牌桌渲染、动作调用、WebSocket 与轮询后备；不含任何规则判定以外的权威逻辑（可做走法高亮提示，但以服务端为准） |
| `tests/integration/` | 集成测试 | 进程内启动服务（随机端口）连 dev 库，经 REST/WebSocket 验证契约 |
| `tests/e2e/` | 端到端用例 | Playwright 驱动浏览器访问 `AIDH_SERVICE_DEONGAME_URL`（本机为 `http://localhost:8080`） |
| `docs/` | 依赖声明、部署声明、探测脚本 | 属于技术方案，编码不改 |
| 根目录 | `package.json`、`tsconfig*.json`、`vite.config.ts`、`vitest.config.ts`、`playwright.config.ts`、`Dockerfile`、`.dockerignore` | 构建与测试配置 |

单元测试与源码同目录或放 `server/**/*.test.ts`，由编码自定。

## 数据流、状态、并发与生命周期

- **并发**：Node 单线程事件循环；每个房间的动作按到达顺序同步处理（引擎是同步纯逻辑），无需锁。唯一的异步写库点是结算：结算期间房间置“结算中”，结算完成前不接受新动作（扑克为 `phase=settling`），写库失败时记 `error` 日志并重试 3 次，仍失败则对局作废、房间解散、所有成员收到 `room-closed` 推送（积分/筹码不变）。
- **盲棋房间生命周期**：`waiting`（联机，只有房主）→ 第二人加入即 `playing`（房主执红、加入者执黑，A-8）→ 将死/困毙/认输/离开/和棋 → `finished`（结算后成员与房间解绑，可立即创建或加入新房间；房间对象保留 10 分钟供结果展示，期间不出现在列表中）。人机房间创建即 `playing`，不进列表。
- **扑克房间生命周期**：`waiting`（房主入座；可加电脑、可有人加入）→ 房主“开始” → `playing`：一手牌 `preflop → flop → turn → river → showdown` → `settling` → `between-hands`（展示结果 3 秒）→ 若可参加座位 ≥ 2 自动开下一手，否则回到 `waiting` 等待（A-13）。房间没有真人成员时立即解散（FR-017）。
- **离开与断线**：主动离开（含退出登录，A-7）——盲棋按认输（FR-032）、扑克当手弃牌并离座（FR-052）；断线只改在线状态，对局保留，不限时（FR-034、FR-053）；断线玩家在新一手牌开始时不发牌（A-17）。重新登录后 `GET /api/me` 返回 `currentRoomId`，前端直接进入该房间（FR-016）。
- **推送**：房间状态变化后，服务端为该房间每个在线成员分别生成视图并推送；大厅列表变化时向订阅该游戏列表的连接推送新列表。推送只是“状态已变化+新视图”，客户端总以收到的最新 `version` 为准。
- **服务重启**：内存房间全部丢失（TD-004）；会话在库中，玩家无需重新登录，`currentRoomId` 为空，回到大厅。

## Interface 与契约（Contract）

契约位置：本节为本次接口的权威定义；编码在 `shared/` 中按本节写出对应 TypeScript 类型。所有路径前缀为服务根地址（测试环境 `AIDH_SERVICE_DEONGAME_URL`）。请求与响应体均为 JSON（UTF-8）。

### 通用

- 认证：Cookie `sid`。缺少或无效时，除注册、登录、`/healthz` 与静态网页外的接口返回 `401 UNAUTHENTICATED`。
- 错误响应体：`{ "error": { "code": "<错误码>", "message": "<中文提示，可直接显示>", "fields"?: { "<字段>": "<提示>" } } }`。
- 改变状态的请求须带与服务同源的 `Origin`，否则 `403 FORBIDDEN_ORIGIN`（TD-008）。
- 输入校验：未知字段拒绝；字符串去首尾空格后校验；违反时 `400 VALIDATION_ERROR`（带 `fields`）。

| 错误码 | HTTP | 含义 |
|---|---|---|
| `VALIDATION_ERROR` | 400 | 请求体不合规（含用户名/口令为空，FR-003） |
| `UNAUTHENTICATED` | 401 | 未登录或会话失效 |
| `INVALID_CREDENTIALS` | 401 | 用户名不存在或口令错误，`message` 固定为“用户名或密码错误”（FR-004） |
| `FORBIDDEN_ORIGIN` | 403 | 跨站请求 |
| `NOT_IN_ROOM` | 403 | 操作或查看非自己所在（或刚结束的）房间 |
| `NOT_HOST` | 403 | 非房主执行房主操作 |
| `TEST_HOOKS_DISABLED` | 403 | 带了 `testSetup` 但测试造数未开启 |
| `ROOM_NOT_FOUND` | 404 | 房间不存在，`message`“房间已不存在” |
| `USERNAME_TAKEN` | 409 | `message`“该用户名已存在”（FR-002） |
| `ALREADY_IN_ROOM` | 409 | 已在某房间中，响应附 `currentRoomId`（FR-016） |
| `ROOM_FULL` | 409 | `message`“房间已满” |
| `GAME_STARTED` | 409 | 盲棋房间已开局，`message`“对局已开始” |
| `NOT_YOUR_TURN` | 409 | 不轮到该玩家 |
| `GAME_NOT_ACTIVE` | 409 | 房间不在可执行该动作的状态（如已结束、扑克未在一手牌中） |
| `ILLEGAL_MOVE` | 422 | 盲棋着法不合法（局面不变，FR-023） |
| `ILLEGAL_ACTION` | 422 | 扑克行动不合法（金额不合规等） |
| `NOT_ENOUGH_PLAYERS` | 409 | 扑克开始时可参加座位 < 2 |
| `INTERNAL` | 500 | 未预期错误（记 `error` 日志） |

### 健康检查

- `GET /healthz` → `200 {"status":"ok"}`（进程存活且能执行 `SELECT 1`；库不可达时 `503 {"status":"db-unavailable"}`）。

### 账号

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/auth/register` | `{username: string(去空格后 1–32), password: string(1–128)}` | `201 {user: UserSelf}` + `Set-Cookie: sid=…`（注册即登录，A-1） | `VALIDATION_ERROR`、`USERNAME_TAKEN` |
| `POST /api/auth/login` | 同上 | `200 {user: UserSelf}` + `Set-Cookie` | `VALIDATION_ERROR`、`INVALID_CREDENTIALS` |
| `POST /api/auth/logout` | 无 | `204`；清除 Cookie、删除会话；若在房间中按“主动离开”处理（A-7） | — |
| `GET /api/me` | — | `200 {user: UserSelf, currentRoomId: string \| null}` | `UNAUTHENTICATED` |

`UserSelf = {id: number, username: string, score: number, chips: number}`（`chips` 可为负）。

### 大厅与房间

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `GET /api/rooms?game=xiangqi\|poker` | — | `200 {version: number, rooms: LobbyRoom[]}`（只含可加入的房间，FR-012） | `VALIDATION_ERROR` |
| `POST /api/rooms` | `{game: "xiangqi"\|"poker", opponent?: "human"\|"bot"（盲棋必填）, testSetup?: TestSetup}` | `201 {roomId: string, state: RoomView}` | `VALIDATION_ERROR`、`ALREADY_IN_ROOM`、`TEST_HOOKS_DISABLED` |
| `POST /api/rooms/{id}/join` | 无 | `200 {state: RoomView}` | `ROOM_NOT_FOUND`、`ROOM_FULL`、`GAME_STARTED`、`ALREADY_IN_ROOM` |
| `POST /api/rooms/{id}/leave` | 无 | `200 {state: RoomView \| null}`（盲棋对局中离开返回结束后的视图） | `NOT_IN_ROOM` |
| `GET /api/rooms/{id}/state` | — | `200 {state: RoomView}`（按请求者过滤） | `ROOM_NOT_FOUND`、`NOT_IN_ROOM` |

`LobbyRoom = {id, game, hostUsername, playerCount, capacity（盲棋 2，扑克 9；电脑计入人数）, status: "waiting"|"playing"}`。

### 盲棋动作（`/api/rooms/{id}/xiangqi/...`，都返回 `200 {state: RoomView}`）

| 路径 | 请求 | 说明与错误 |
|---|---|---|
| `move` | `{from: "b0", to: "c2"}` | 走子；不合法 `ILLEGAL_MOVE`，不轮到 `NOT_YOUR_TURN`，已结束 `GAME_NOT_ACTIVE` |
| `resign` | 无 | 认输（FR-030） |
| `offer-draw` | 无 | 提和（仅联机；人机返回 `GAME_NOT_ACTIVE`）；已有待答复的提和时 `ILLEGAL_ACTION` |
| `respond-draw` | `{accept: boolean}` | 只能由被提和一方答复 |

### 扑克动作（`/api/rooms/{id}/poker/...`，都返回 `200 {state: RoomView}`）

| 路径 | 请求 | 说明与错误 |
|---|---|---|
| `add-bot` | 无 | 房主在非手牌进行中加一名电脑（A-12）；`NOT_HOST`、`ROOM_FULL`、`GAME_NOT_ACTIVE` |
| `start` | 无 | 房主开始第一手；`NOT_HOST`、`NOT_ENOUGH_PLAYERS` |
| `action` | `{type: "fold"\|"check"\|"call"\|"bet"\|"raise"\|"allin", amount?: integer}` | `bet`/`raise` 必带 `amount` = 本轮下注后自己本轮的总注额（“到多少”）；范围见视图中的 `legalActions`；`NOT_YOUR_TURN`、`ILLEGAL_ACTION`、`GAME_NOT_ACTIVE` |

### 房间视图 `RoomView`（REST 与 WebSocket 共用，按观察者过滤）

公共字段：

| 字段 | 类型 | 说明 |
|---|---|---|
| `id` | string | 房间 id |
| `game` | `"xiangqi"` \| `"poker"` | |
| `status` | `"waiting"` \| `"playing"` \| `"finished"` | 公开观察点 |
| `version` | integer | 每次变化 +1 |
| `hostUserId` | number | |
| `members` | `{userId: number \| null, username: string, isBot: boolean, connected: boolean}[]` | 房间内全部成员（FR-014） |
| `xiangqi` | `XiangqiView \| null` | |
| `poker` | `PokerView \| null` | |

`XiangqiView`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `mode` | `"online"` \| `"bot"` | |
| `red`、`black` | `{userId: number \| null, username: string, isBot: boolean, connected: boolean}` | |
| `mySide` | `"red"` \| `"black"` | 观察者执哪一方 |
| `pieces` | `{square: string, side: "red"\|"black", revealed: boolean, type?: "K"\|"A"\|"B"\|"N"\|"R"\|"C"\|"P"}[]` | **`revealed=false` 时没有 `type` 字段**（FR-060）；将帅 `revealed=true` |
| `turn` | `"red"` \| `"black"` | 公开观察点 |
| `inCheck` | `"red"` \| `"black"` \| null | |
| `lastMove` | `{from, to, side, revealedType?: string, captured?: {side, type}}` \| null | 被吃的盖子在此公开身份（FR-025） |
| `captured` | `{side, type, wasHidden: boolean}[]` | |
| `drawOffer` | `{by: "red"\|"black"}` \| null | 公开观察点 |
| `botThinking` | boolean | 电脑正在“思考”（此时玩家不能走子）——公开观察点 |
| `result` | `{winner: "red"\|"black"\|null, reason: "checkmate"\|"stalemate"\|"resign"\|"leave"\|"draw", scoreChanges: {userId: number, before: number, after: number}[]}` \| null | `winner=null` 表示和棋（FR-033） |

`PokerView`：

| 字段 | 类型 | 说明 |
|---|---|---|
| `phase` | `"waiting"` \| `"preflop"` \| `"flop"` \| `"turn"` \| `"river"` \| `"showdown"` \| `"settling"` \| `"between-hands"` | 公开观察点 |
| `handNo` | integer | 本房间第几手（0 表示未开始） |
| `seats` | `PokerSeat[]`（长度 9，空座 `null`） | |
| `mySeat` | integer \| null | |
| `dealerSeat`、`smallBlindSeat`、`bigBlindSeat` | integer \| null | |
| `board` | string[]（0/3/4/5 张） | |
| `pots` | `{amount: integer, eligibleSeats: integer[]}[]` | 主池在前 |
| `currentBet` | integer | 本轮最高注额 |
| `toActSeat` | integer \| null | 轮到谁——公开观察点 |
| `legalActions` | `{fold: boolean, check: boolean, call: integer \| null, bet: {min, max} \| null, raise: {min, max} \| null, allin: integer \| null}` \| null | 只在轮到观察者时非空；金额为“到多少” |
| `lastHandResult` | `{handNo, winners: {seat, amount, hand?: string（牌型英文名，如 "flush"）, bestFive?: string[]}[], showdown: {seat, holeCards: string[]}[], wonWithoutShowdown: boolean}` \| null | 摊牌公开的底牌只在这里与对应座位中出现（FR-048） |
| `nextHandAt` | ISO 时间 \| null | `between-hands` 时下一手开始时刻 |

`PokerSeat = {seat, userId: number|null, username, isBot, connected, chips: integer（可为负）, inHand: boolean, folded: boolean, allIn: boolean, committed: integer（本手累计投入，≤1000）, streetBet: integer, lastAction: string|null, holeCards: string[] | null}`——`holeCards` 只对观察者本人、或摊牌中被公开的座位非空；其他情况一律 `null`（FR-061）。牌堆与未发出的牌不出现在任何视图中。

### WebSocket `/ws`

- 握手：同源 `Origin` + Cookie `sid`；失败时以 HTTP 401/403 拒绝升级。
- 客户端 → 服务端：`{"type":"subscribe-lobby","game":"xiangqi"|"poker"}`、`{"type":"unsubscribe-lobby"}`、`{"type":"ping"}`（每 20 秒一次）。
- 服务端 → 客户端：
  - `{"type":"lobby","game":…,"version":n,"rooms":LobbyRoom[]}`（订阅后立即发一次，之后列表变化时发）
  - `{"type":"room","state":RoomView}`（所在房间任何变化）
  - `{"type":"me","user":UserSelf}`（积分/筹码变化后）
  - `{"type":"room-closed","roomId":…,"reason":"empty"|"server-error"}`
  - `{"type":"pong"}`
- 连接期间的房间推送面向该用户所在房间，无需订阅。

### 测试造数 `TestSetup`（仅 `app_flags.test_hooks_enabled='true'` 时接受）

| 字段 | 类型 | 作用 |
|---|---|---|
| `seed` | string | 本房间所有随机（洗子、洗牌、电脑决策）的种子；同种子同输入得到同结果 |
| `xiangqiLayout` | `{"red": {<开局格>: <类型>}, "black": {…}}` | 指定每方 15 个开局格的盖子真实身份（每方必须恰好是 2 车 2 马 2 象 2 士 2 炮 5 兵的排列），用于开局场景 |
| `xiangqiPosition` | `{pieces: {square, side, type, revealed}[], turn: "red"\|"black"}` | 直接指定整盘局面（用于将死、困毙、象过河、士出九宫等场景）；`revealed=false` 的棋子必须位于本方该类型可能出现的开局格。与 `xiangqiLayout` 互斥 |
| `pokerDecks` | `string[][]` | 依次用于第 1、2、… 手的牌序（发牌顺序：从小盲起每人第 1 张、再每人第 2 张，然后翻牌 3、转牌 1、河牌 1，不烧牌）；不足 52 张时余下的按种子洗；用完后按种子洗牌 |
| `fastTimers` | boolean | 电脑思考间隔与两手牌之间的展示间隔缩为 50 ms |

校验不通过返回 `400 VALIDATION_ERROR`。

## 可测性约定

项目此前没有可测性约定（无系统现状），以下全部为本次新增。

### 1. 接口契约位置

本文件“Interface 与契约”一节；编码后的 TypeScript 类型在 `shared/`，两者不一致时以本文件为准并作为缺陷处理。

### 2. 关键控件的无障碍角色与可见名称

用例按角色 + 名称定位（Playwright `getByRole`/`getByLabel`），不按样式、类名或 DOM 层次定位。

| 页面 | 控件 | 角色 | 可见名称 / 可访问名称 |
|---|---|---|---|
| 登录 `/login` | 用户名输入 | textbox | “用户名”（`<label>`） |
| | 密码输入 | （password 输入，用 `getByLabel('密码')`） | “密码” |
| | 登录按钮 | button | “登录” |
| | 去注册 | link | “注册账号” |
| | 错误提示 | alert | 文字为错误响应的 `message`，如“用户名或密码错误” |
| 注册 `/register` | 用户名、密码 | 同上 | “用户名”“密码” |
| | 注册按钮 | button | “注册” |
| | 去登录 | link | “已有账号，去登录” |
| | 错误提示 | alert | 如“该用户名已存在”“请填写用户名” |
| 大厅 `/lobby` | 当前用户名 | status | 名称“当前玩家”，文字为用户名 |
| | 盲棋积分 | status | 名称“盲棋积分”，文字为整数，如 `1010` |
| | 德州扑克筹码 | status | 名称“德州扑克筹码”，文字为整数，负数带 `-`，如 `-20` |
| | 游戏选择 | tab | “中国象棋（盲棋）”“德州扑克”（`tablist` 名称“选择游戏”） |
| | 房间列表 | list | “房间列表”；每项 listitem 含房主名、`人数/上限`、状态文字“等待中”/“对局中” |
| | 加入某房间 | button | “加入 {房主用户名} 的房间” |
| | 创建房间 | button | “创建房间”；盲棋弹出 dialog“创建房间”，内含 radio“联机玩家”“电脑”与 button“确定” |
| | 退出登录 | button | “退出登录” |
| | 加入失败提示 | alert | “房间已满”/“对局已开始”/“房间已不存在” |
| 盲棋房间 | 棋盘 | grid | “棋盘”；每格 gridcell，名称为 `"{格} {阵营}{棋子}"`，如 `"b0 红方 暗子"`、`"e0 红方 帅"`、`"c2 黑方 马"`，空格为 `"c4 空"` |
| | 走子 | — | 先点己方棋子所在 gridcell，再点目标 gridcell |
| | 对局状态 | status | 名称“对局状态”，文字如“轮到红方”“轮到黑方”“电脑思考中”“等待对手加入”“对方已断线”“红方胜（将死）” |
| | 认输 / 提和 / 同意和棋 / 拒绝和棋 | button | “认输”“提和”“同意和棋”“拒绝和棋” |
| | 离开房间 | button | “离开房间” |
| | 结果 | dialog | “对局结束”；内含积分变化文字“积分 +10”/“积分 -10”/“积分 不变”，button“返回大厅” |
| 扑克房间 | 牌桌 | region | “牌桌” |
| | 座位 | group | `"座位 {n} {用户名}"`（电脑为 `"座位 {n} 电脑{k}"`）；内含 status“筹码”（整数，可负）与底牌（img，名称为牌面如“黑桃A”，背面为“背面”） |
| | 公共牌 | list | “公共牌”；每张 img 名称为牌面 |
| | 底池 | status | “底池”，文字为整数 |
| | 牌局阶段 | status | “牌局阶段”，文字“等待开始/翻牌前/翻牌/转牌/河牌/摊牌/结算中/本手结束” |
| | 行动 | button | “弃牌”“过牌”“跟注 {金额}”“下注”“加注”“全下”；金额输入 spinbutton“下注金额” |
| | 房主操作 | button | “开始游戏”“加入电脑玩家” |
| | 离开房间 | button | “离开房间” |

### 3. 公开观察点（产品有意改变行为的阶段）

除上表的 status 文字外，房间页面根元素（role `main`）带下列 `data-*` 属性，取值与 `GET /api/rooms/{id}/state` 返回的 `RoomView` 同名字段一致；用例与 G3 直接读取，不靠等待时间推断：

| 观察点 | 页面属性 | 接口字段 | 取值 | 含义 |
|---|---|---|---|---|
| 房间状态 | `data-room-status` | `status` | `waiting`/`playing`/`finished` | `waiting` 时盲棋不能走子 |
| 状态版本 | `data-version` | `version` | 整数 | 用于等待“下一次变化” |
| 盲棋轮到 | `data-turn` | `xiangqi.turn` | `red`/`black` | 不轮到的一方点子无效（FR-028） |
| 电脑思考中 | `data-bot-thinking` | `xiangqi.botThinking` | `true`/`false` | `true` 时玩家不能走子 |
| 待答复的提和 | `data-draw-offer` | `xiangqi.drawOffer.by` | `red`/`black`/`none` | |
| 对手在线 | `data-opponent-connected` | `members[].connected` | `true`/`false` | `false` 显示“对方已断线” |
| 扑克阶段 | `data-phase` | `poker.phase` | 见 `PokerView.phase` | `settling`、`between-hands` 时不接受行动 |
| 扑克轮到 | `data-to-act-seat` | `poker.toActSeat` | `0`—`8`/空 | |
| 扑克手号 | `data-hand-no` | `poker.handNo` | 整数 | 等待“下一手开始” |
| 实时通道 | `data-transport` | — | `websocket`/`polling` | 只作诊断（H-1） |

### 4. 造数与清理

- **默认入口**：`POST /api/auth/register` 造账号（用户名统一加本次运行前缀，见下）；`POST /api/rooms`、`join`、动作接口造房间与对局；`leave`/`logout` 结束对局。
- **测试造数开关**：用例运行前对依赖 `postgres` 的 dev（本机/集成）或 test（测试环境）实例执行 `INSERT INTO app_flags(key,value) VALUES('test_hooks_enabled','true') ON CONFLICT (key) DO UPDATE SET value='true'`，之后 `POST /api/rooms` 才接受 `testSetup`（种子、指定布局/局面、指定牌序、`fastTimers`，见契约）。开关只在 dev/test 实例中写入，正式环境不写，正式运行中 `testSetup` 一律返回 `TEST_HOOKS_DISABLED`。服务缓存该开关最多 5 秒。
- **允许测试直接改库的范围**（只改测试自己创建的数据）：
  - `app_flags`：只写 `test_hooks_enabled`（理由：开启造数入口，见 TD-014）；
  - `users.score`、`users.chips`：只改本次运行前缀的测试账号，且只在该账号不在任何房间时改（理由：构造“积分 5 输棋后为 0”“筹码已为负”等起点，避免每次打几十局）；值须为合法值（`score ≥ 0`）；
  - 清理：删除 `users` 中本次运行前缀的账号（`sessions` 级联删除）。
- **运行前缀**：`{类别}-{运行编号}-{进程编号}-`，类别 `it`（集成）或 `e2e`；运行编号取环境变量 `TEST_RUN_ID`，没有时取启动时间戳 + 4 位随机数；用户名总长不超过 32。
- **时间与随机性**：服务没有行动时限；只有展示节奏（电脑思考 600/800 ms、两手牌之间 3 秒），用 `testSetup.fastTimers` 调快；随机用 `testSetup.seed` 固定，或直接用 `xiangqiLayout`/`xiangqiPosition`/`pokerDecks` 指定。AC-3 的“20 局排列至少两局不同”不使用造数入口，按正常开局验证。
- **隐藏信息检查（AC-11）**：用例监听浏览器收到的 WebSocket 帧与 `/api/` 响应体（D-6），断言盖着的棋子条目没有 `type` 字段、他人 `holeCards` 为 `null`；可用 `xiangqiLayout`/`pokerDecks` 预知真实身份，再断言这些值不出现在未公开的位置。

### 5. 开发者命令与用时

| 类别 | 命令 | 内容 | 全量运行一次的大致用时 |
|---|---|---|---|
| `developerSetupCommands` | `npm ci --no-audit --no-fund` | 安装依赖 | 约 1 分钟（估计） |
| `staticAnalysis` | `npm run lint`、`npm run typecheck` | ESLint；`tsc --noEmit`（server、web、shared、tests） | 约 1 分钟（估计） |
| `build` | `npm run build` | Vite 构建前端 + `tsc` 编译服务端 | 约 1 分钟（估计） |
| `developerTests` | `npm run test:unit` | Vitest 单元测试：盲棋引擎、扑克引擎与牌型、电脑合法性、视图过滤、输入校验；不连库 | 约 30 秒（估计，约 150 个用例） |
| `integrationTests` | `npm run test:integration` | Vitest 集成测试：进程内启动服务（随机端口）连依赖 `postgres` 的 dev 实例，经 REST 与 WebSocket 验证契约、结算写库、隐藏信息、断线重连 | 约 2 分钟（估计，约 40 个用例，每个 1–5 秒） |
| `functionalTests` | `npm ci --no-audit --no-fund && npm run test:e2e` | Playwright 端到端，对着 `AIDH_SERVICE_DEONGAME_URL` | 约 8 分钟（估计，约 20 个用例，单个 10–40 秒，2 个 worker） |

（仓库此前没有任何测试说明，以上用时均为估计。）

### 6. 端到端用例约定

- **访问地址**：`baseURL = process.env.AIDH_SERVICE_DEONGAME_URL ?? 'http://localhost:8080'`；数据库造数连接取 `AIDH_DEP_POSTGRES_*`。
- **数据自造自清**：每个用例注册自己的账号（运行前缀），结束时离开房间并在 `afterAll` 删除本前缀账号。
- **互不依赖、可重复执行**：用例不共享账号与房间，不假设库中已有数据，不依赖执行顺序；一名玩家一个独立的浏览器上下文（Cookie 隔离），多人场景在同一用例内开多个上下文。
- **单独运行一个用例**：`npx playwright test tests/e2e/<文件>.spec.ts -g "<用例标题>"`；单个用例约 10–40 秒（估计）。
- 本机运行：先 `npm run build && npm start`（读 `AIDH_DEP_POSTGRES_*` 连 dev 库，监听 `PORT`，默认 8080），再 `npm run test:e2e`。
- Playwright 配置：`workers: 2`、`retries: 0`（平台会自动重跑一次失败的命令）、`use.trace: 'retain-on-failure'`，浏览器用预装 Chromium（TD-013）。

### 7. 并行与隔离

- 单元测试无外部状态，Vitest 默认多线程并行。
- 集成测试：每个测试文件在自己的进程内启动一个服务实例（端口 0，由系统分配），房间与对局都在该实例内存中，互不可见；共用 dev 库时靠运行前缀区分账号；迁移在 `pg_advisory_lock` 内执行，多进程同时启动安全；`app_flags` 开关只会被写成同一个值，多进程同写无冲突。
- 端到端：2 个 worker 共用测试环境的同一个服务实例；每个用例只操作自己创建的账号与房间；大厅列表断言只查找本用例创建的房间（按房主用户名），不断言列表总数。
- 与依赖 `dev` 实例的其他使用者（编码自测、其他会话）共用同一库：同样靠运行前缀区分；任何测试都不得清空表或删除非本前缀的数据。

## 安全、隐私、身份与 Secret

- **身份**：自建账号（TD-007）；没有第三方身份提供方，也没有 managed identity 适用的对象（唯一依赖 PostgreSQL 以口令接入，`AIDH_DEP_POSTGRES_AUTH_MODE=credential`；应用只实现这一种）。
- **授权**：每个房间动作检查“请求者是该房间成员、且操作的是自己的棋子/座位、且轮到自己”；房主操作检查 `hostUserId`；积分/筹码没有任何写接口，只由结算改变（FR-062）。
- **隐藏信息**：TD-006；集成测试与端到端测试都断言视图中不含隐藏数据（AC-11）。错误响应与日志同样不含隐藏数据。
- **Secret**：应用自身没有需要人提供的机密（顶层 `secrets` 为空）。数据库口令由平台生成（`generatedSecrets: ["PG_PASSWORD"]`）并经 `AIDH_DEP_POSTGRES_PASSWORD` 注入；代码、日志、测试素材不出现其值。仓库中没有、也不新增任何连接信息或 `.env` 文件。
- **输入校验**：Fastify JSON Schema（`additionalProperties: false`）；用户名去首尾空格后 1–32 字符、口令 1–128 字符（A-2 不设强度要求，上限只为防止超长输入）；格子坐标正则 `^[a-i][0-9]$`；扑克金额为整数且在 `legalActions` 范围内；`testSetup` 逐项校验。
- **防滥用**：请求体上限 64 KB；WebSocket 单条消息上限 4 KB。

## 配置、可观测性与运维

- **配置**（只从环境变量读取）：`PORT`（默认 8080）；`AIDH_DEP_POSTGRES_ENDPOINT`（主机:端口）、`AIDH_DEP_POSTGRES_USERNAME`、`AIDH_DEP_POSTGRES_PASSWORD`、`AIDH_DEP_POSTGRES_DATABASE`、`AIDH_DEP_POSTGRES_SSLMODE`（`disable`/`require`；`require` 时用 TLS 并校验证书）；`LOG_LEVEL`（默认 `info`）。
- **日志**：TD-009。错误日志的写法：`{"level":"error","time":…,"msg":"…","err":{"type":…,"message":…,"stack":…}}`；致命错误 `level` 为 `fatal`。未捕获异常与 Promise 拒绝统一用 pino 记 `fatal` 后退出（由平台重启）。
- **错误日志识别规则**（写入 `docs/deployment.json` 的 `operations.errorLogRules`）：
  - `app-error`：`kind: structured`，`field: level`，`values: ["error"]`，`messageField: msg`，severity `high`；
  - `app-fatal`：`kind: structured`，`field: level`，`values: ["fatal"]`，`messageField: msg`，severity `high`；
  - `node-uncaught`：`kind: pattern`，匹配 Node 在日志系统之外直接打印到标准错误的未捕获异常首行（以 `Error`/`TypeError` 等开头），severity `high`；
  - `db-unavailable`：`kind: structured`，`field: event`，`values: ["db-unavailable"]`，`messageField: msg`，severity `medium`，5 分钟内 3 次才报告（服务在健康检查或结算连库失败时以 `warn` 级别记 `event: "db-unavailable"`）。
- **指标**：本次不引入指标系统（无获批准要求）。

## SLO、限制、扩缩容、重试与恢复

- 无获批准的 SLO。限制：单实例；每个盲棋房间 2 名成员；每个扑克房间 9 个座位；一个账号同时只在一个房间。
- 不能水平扩展（房间在内存，TD-002）；需要时另提交付改为共享状态。
- 重试：结算写库失败重试 3 次（间隔 200 ms、1 s、3 s）；客户端 WebSocket 断开后按 1 s、2 s、5 s 退避重连，失败转轮询（TD-005）。
- 恢复：服务重启后进行中的对局作废（TD-004）；玩家刷新页面或重新登录即可回到仍在进行的对局（FR-034、FR-053）。

## 部署拓扑、迁移、Rollout 与 Rollback

- 部署声明 `docs/deployment.json`：服务 `deongame`（构建上下文 `.`、构建文件 `Dockerfile`、端口 8080、`healthPath: /healthz`、`exposed: true`）。服务内部地址变量 `AIDH_SERVICE_DEONGAME_URL`。
- 依赖声明 `docs/dependencies.json`：依赖 `postgres`（PostgreSQL 16，平台容器，`runAs` 999:999，存储 2 GiB 挂载 `/var/lib/postgresql/data`、`PGDATA` 为其子目录 `pgdata`，dev/test 都是真实实例），探测脚本 `docs/probes/postgres-probe.sh`。
- 开发者命令 `.ai-delivery/features/001-v1/runtime/deployment.json`：命令引用的 npm 脚本（`lint`、`typecheck`、`build`、`start`、`test:unit`、`test:integration`、`test:e2e`）由编码在根目录 `package.json` 中按“可测性约定 5”的内容实现；端到端的全局准备用 `pg`（devDependency）连 `AIDH_DEP_POSTGRES_*` 写入造数开关。
- 迁移：服务启动时自动执行，只新建表与索引（幂等），本次无数据迁移。
- Rollout：单实例滚动替换；替换时进行中的对局作废（TD-004），积分筹码不受影响。
- Rollback：回到上一镜像即可；本次表结构只新增，无需回退迁移。

## 验证环境责任矩阵（Verification Environment）

| 验证类型 | 责任阶段 | 环境来源 | 依赖/凭据 | Coding 证据 | 下游结果 |
|---|---|---|---|---|---|
| 静态分析、构建 | 编码；部署前验证 | Agent Pod / 平台 Runner | 无 | `npm run lint`、`typecheck`、`build` 通过 | 部署前验证结果 |
| 单元测试 | 编码；部署前验证 | 同上 | 无 | `npm run test:unit` 通过 | 部署前验证结果 |
| 集成测试 | 编码；部署前验证 | 同上，进程内服务 | `postgres` dev 实例（`AIDH_DEP_POSTGRES_*`） | `npm run test:integration` 通过 | 部署前验证结果 |
| 端到端（本次用例） | 编码在本机先跑；平台在准备测试环境时执行 | 本机 `localhost:8080`；测试环境 `AIDH_SERVICE_DEONGAME_URL` | `postgres` dev / test 实例 | 本机运行截图与通过记录写入实现报告 | `functionalTests` 结果 |
| 独立验收（AC-1—AC-11、LF-001—LF-007） | G3 | 测试环境 | `postgres` test 实例（造数开关） | — | `reports/test-report.md` |

## 快速验证指南（Quickstart）

### 实验 E-1：预装 Chromium 对应的 Playwright 版本

```bash
env | grep PLAYWRIGHT            # 观察：PLAYWRIGHT_BROWSERS_PATH=/ms-playwright
ls /ms-playwright                # 观察：chromium-1255、chromium_headless_shell-1255、ffmpeg-1013、firefox-1572、webkit-2388
mkdir -p /tmp/e1 && cd /tmp/e1
for v in 1.65.1 1.64.0; do
  npm pack playwright-core@$v --silent >/dev/null
  tar -xzf playwright-core-$v.tgz package/browsers.json -O \
    | jq -c '[.browsers[]|select(.name=="chromium")|.revision]' | sed "s/^/$v /"
done
# 观察：1.65.1 ["1255"]；1.64.0 ["1248"]（1.63.0 为 1243，1.62.0 为 1234）
rm -rf /tmp/e1
```

结论：`@playwright/test` 锁定 `1.65.1`。注意：本设计会话的环境 Node 为 v26.13.1，与 `runtime/agent-pod.md` 写的 Node 22 不同；本方案以文档的 Node 22 为目标（`engines.node >=22`，Docker 基础镜像 `node:22-bookworm-slim`），代码不使用 Node 22 之后才有的能力。编码会话开始时用 `ls /ms-playwright` 复核浏览器版本仍为 1255；若不同，按同样方法找到对应版本并在实现报告“实现中自定的事项”中说明。

### 实验 E-2：官方 postgres 镜像的非 root 用户与数据目录

```bash
curl -fsSL https://raw.githubusercontent.com/docker-library/postgres/master/16/bookworm/Dockerfile \
  | grep -nE "uid|gid|PGDATA"
# 观察：groupadd -r postgres --gid=999；useradd -r -g postgres --uid=999 …；ENV PGDATA /var/lib/postgresql/data
curl -fsSL https://raw.githubusercontent.com/docker-library/postgres/master/16/bookworm/docker-entrypoint.sh \
  | grep -nE "id -u|initdb|POSTGRES_HOST_AUTH_METHOD"
# 观察：入口脚本取当前 uid（第 37、70 行）、非 root 时用 nss_wrapper 让 initdb 认得当前用户（第 68 行），
#       以当前用户运行 initdb（第 92 行）；未设 POSTGRES_HOST_AUTH_METHOD 时按默认口令认证（第 266–277 行）
```

结论：`runAs` 999:999；`PGDATA=/var/lib/postgresql/data/pgdata`（挂载根目录属主不是 999，由 initdb 在子目录中自建数据目录，符合 D-4）。

### 本地验证（编码完成后）

```bash
npm ci && npm run lint && npm run typecheck && npm run build && npm run test:unit
npm run test:integration          # 需要 AIDH_DEP_POSTGRES_* （dev 实例）
PORT=8080 npm start &              # 另开终端
curl -s localhost:8080/healthz     # 预期 {"status":"ok"}
npm run test:e2e                   # 预期全部通过
```

## 支持 Runbook

| 现象 | 检查 | 处理 |
|---|---|---|
| `/healthz` 返回 503 | 日志中 `event: db-unavailable`；依赖 `postgres` 实例状态 | 恢复数据库后服务自动恢复（每次请求重新取连接池连接） |
| 玩家反映对局“卡住”不动 | `GET /api/rooms/{id}/state` 的 `xiangqi.turn`/`botThinking` 或 `poker.toActSeat`/`phase`；`members[].connected` | 对方断线时按规则等待（无时限，Q4/R2）；电脑卡住应视为缺陷，日志会有 `error` |
| 页面 `data-transport=polling` | 浏览器网络面板 `/ws` 升级是否被拒 | 网关不支持 WebSocket 时轮询属预期（H-1） |
| 积分/筹码与预期不符 | 日志中的结算记录（只记房间 id、用户 id 与变化值） | 按日志核对 |
| 服务重启后对局消失 | 部署或崩溃记录 | 属已知限制（TD-004） |

## 开放决策

### 待验证假设

**H-1：平台网关转发 WebSocket 升级请求**
- 已做的尝试：查阅 `runtime/candidate.md`（只写明“TLS 在网关终止，请求以 HTTP 转发到该服务的 port”，未提 WebSocket）；本会话无法访问测试环境，不能实测。
- 还缺什么：测试环境中 `wss://<AIDH_SERVICE_DEONGAME_URL 主机>/ws` 能否升级成功。
- 验证步骤：首次部署到测试环境后，在浏览器打开房间页面，读根元素 `data-transport`：`websocket` 即成立；或 `curl -i -H 'Connection: Upgrade' -H 'Upgrade: websocket' -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' -H "Origin: $AIDH_SERVICE_DEONGAME_URL" --cookie 'sid=<登录后取得>' "$AIDH_SERVICE_DEONGAME_URL/ws"` 观察 `101 Switching Protocols`。
- 后备做法（已纳入设计，TD-005）：不成立时客户端自动改为每秒轮询，产品行为与验收结果不变，只是同步延迟约 1 秒。无需人决定。

**H-2：`functionalTests` 与 G3 的执行环境能连到依赖 `postgres` 的 test 实例**
- 依据：`runtime/candidate.md` 与 `runtime/independent-test.md` 写明这两处注入 test 实例的 `AIDH_DEP_*` 变量，按此推定网络可达；本会话无法实测。
- 验证步骤：在 `functionalTests` 的全局准备中写入 `app_flags` 开关（见可测性约定 4）；连接失败时该准备步骤以明确的错误信息（“无法连接测试库以开启造数入口”）失败。
- 后备做法：不成立时，依赖造数入口的用例（象过河、士出九宫、将死、困毙、指定牌型比较、负数筹码起点）无法在测试环境构造，由技术负责人决定：（a）把这些场景改由集成测试（dev 库、进程内服务，能用造数入口）证明，G3 按测试缺口处理；或（b）由平台开放测试执行环境到 test 库的访问。本项不阻塞编码，首次部署后即可得出结论。

### 需要人决定的事项

无。本方案没有改变已确认的产品行为、体验要求或范围。

### 工作量评估（回应 R5“由设计阶段评估工作量”）

完整范围（账号、大厅、盲棋联机与人机、积分、多人德州扑克与电脑补位、隐藏信息）在本方案下全部是单服务内的纯逻辑与页面，无外部集成风险；工作量最大的是两个规则引擎及其单元测试、两个房间页面。按预算（6 小时、30 个会话）判断可以完成，不提出分期。

### 建议，未纳入，待 G2 决定

- 建议，未纳入，待 G2 决定：登录接口按用户名与来源地址限制失败频率（例如同一用户名 1 分钟内失败 10 次后暂停 1 分钟），以防口令猜测。需求原文、意图与规格都没有这项防护。
