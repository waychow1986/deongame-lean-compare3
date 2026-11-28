# DeonGame 独立测试报告（G3 第 1 轮）

- 测试环境：`https://cand-90ca4111273f.eastus2.cloudapp.azure.com`（服务 deongame，候选提交 `d79c8e6b`），`/healthz` 返回 `{"status":"ok"}`。
- 依据：锁定测试计划 `tasks-qa.md` 第 1 版（指纹 `sha256:20be6780…`）、规格 `spec.md`（LF-001—LF-007）、技术方案 `design.md`（接口契约与可测性约定）、实现报告“实现中自定的事项”、G2 决定 I1—I8。
- 本轮为第 1 轮，`recheck` 为空，全部条目都验。
- 测试造数：按可测性 4，用注入的 `AIDH_DEP_POSTGRES_*` 连上 test 库，写入 `app_flags.test_hooks_enabled='true'`（返回 `[{"key":"test_hooks_enabled","value":"true"}]`），之后 `testSetup` 被接受，所以没有按 I8 记“测试库不可达”。直接改库只用于 `users.score`（TS-8.5，值 11/10/9/5/0）与 `users.chips`（TS-9.7 的 3000、TS-10.1 的 20/19/10、LF-6 的 -20），都只改本次前缀（`qa-…`、`qu-…`）的测试账号，改时账号不在任何房间。
- 操作方式：画面与交互类条目用 Playwright 驱动无界面 Chromium 在页面上亲手操作并截图（`evidence/ui/`）；纯数据规则通过契约中的公开接口（REST，带同源 `Origin` 与 Cookie）操作，逐条检查点的“检查内容 / 是否通过 / 实际值”存成 JSON（`evidence/api/`）。每个场景用自己新注册的账号，不复用其他场景的账号。临时驱动脚本放在仓库外的 `/tmp/qa`，不留在仓库中。
- 证据文件说明：`evidence/api/*.json` 中列表形式的文件，每项为 `{id: 场景编号, check: 检查内容, pass, actual}`；其余 JSON 为接口返回或房间视图原文。`evidence/ui/*-{宽度}.png` 为对应宽度的截图，`ui*-notes.json` 为同一次界面操作中读到的页面文字、按钮与属性。

## 进度

- 已验的条目：全部 69 个场景（TS-1.1—TS-10.3、TS-LF.1—TS-LF.7），以及 AC-1—AC-10、LF-001—LF-007 的结论。
- 剩余的条目：无。
- 下一步：提交结果信封。

## 要判定的条目清单

- 验收标准：AC-1—AC-10（意图）。
- 观感检查点：LF-001—LF-007（规格）。
- 场景：TS-1.1—TS-1.8、TS-2.1—TS-2.7、TS-3.1—TS-3.2、TS-4.1—TS-4.5、TS-5.1—TS-5.6、TS-6.1—TS-6.11、TS-7.1—TS-7.4、TS-8.1—TS-8.6、TS-9.1—TS-9.13、TS-10.1—TS-10.3、TS-LF.1—TS-LF.7。
- 风险：AC-1—AC-10 为高（AC-3 为中），全部亲手逐个验证；观感检查点为低风险，本轮也逐个验证，没有只抽查的条目。

## 逐条结论

### AC-1 注册、登录与退出

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-1.1 | 注册→退出→再登录 | 达标 | 界面：注册页填用户名、密码点“注册”后进入 `/lobby`，“当前玩家”为注册名、积分 1000、筹码 1000（`ui/04-lobby-xiangqi-1440.png`）；点“退出登录”回到 `/login`（`ui/06-after-logout-1440.png`）；此时直接打开 `/lobby` 被带回 `/login`（`ui/07-lobby-url-logged-out-1440.png`）；再登录进入大厅，显示同一用户名（`ui/11-relogin-lobby-1440.png`，`ui/ui1-notes.json`）。接口：`api/flow-ac1-ac2-ac3.json` 中 TS-1.1 五项（注册 201、退出 204、退出后 `/api/me` 401、再登录 200）。 |
| TS-1.2 | 密码错误与用户名不存在 | 达标 | 界面：错误密码登录后留在 `/login`，提示“用户名或密码错误”（`ui/09-login-wrong-password-1440.png`）；不存在的用户名提示相同（`ui/ui1-notes.json` “no user alert”）。接口：两种失败都 401 且 message 相同；失败后 `/api/me` 401；只改大小写的密码失败；正确组合成功（`api/flow-ac1-ac2-ac3.json` TS-1.2）。 |
| TS-1.3 | 已占用用户名、首尾空格、大小写 | 达标 | 界面：用已注册名注册提示“该用户名已存在”（`ui/12-register-taken-1440.png`）。接口：相同名与“前后加空格”的名都 409“该用户名已存在”；之后新密码登录 401、原密码仍 200；大小写不同的名注册 201 且账号编号不同（`api/flow-ac1-ac2-ac3.json` TS-1.3）。 |
| TS-1.4 | 用户名或密码为空 | 达标 | 界面：空提交提示“请填写用户名和密码”（`ui/02-register-empty-submit-1440.png`、`ui/10-login-empty-1440.png`），只填空格的用户名提示“请填写用户名”（`ui/ui1-notes.json`）。接口：注册与登录各 4 种（用户名空、密码空、都空、只有空格）都 400 并带 `fields` 指出空着的项；之后用“空格名”登录也不成功（`api/flow-ac1-ac2-ac3.json` TS-1.4）。 |
| TS-1.5 | 同名并发注册 | 达标 | 两个请求同时发出，结果为一个 201、一个 409；之后只有成功那次的密码能登录（`api/flow-ac1-ac2-ac3.json` TS-1.5）。 |
| TS-1.6 | 未登录不能看大厅、房间 | 达标 | 界面：未登录打开 `/lobby` 进入登录页（`ui/07-lobby-url-logged-out-1440.png`）。接口：未登录取房间列表与房间视图都 401（`api/flow-ac1-ac2-ac3.json` TS-1.6）。 |
| TS-1.7 | 密码不以明文显示 | 达标 | 密码框 `type=password`，输入后显示为圆点（`ui/03-register-filled-masked-1440.png`、`ui/09-login-wrong-password-1440.png`）；登录后大厅页面内容中查不到密码原文（`ui/ui1-notes.json` “pw visible in page: false”）。观察记录（不计入判定）：注册、登录、`/api/me` 的返回只有 `id/username/score/chips`，不含密码。 |
| TS-1.8 | 不设长度要求 | 达标 | 1 字符密码、约 200 字符用户名配 300 字符密码都注册成功；`/api/me` 返回的用户名与输入完全一致；只改末字符的另一长名是不同账号；长名配少一个字符的密码 401“用户名或密码错误”；再用长名注册 409“该用户名已存在”（`api/flow-ac1-ac2-ac3.json` TS-1.8）。 |

**AC-1 结论：达标。**

### AC-2 大厅与房间

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-2.1 | 大厅显示与选择游戏 | 达标 | 大厅显示“当前玩家”、分开标注的“盲棋积分 1000”“德州扑克筹码 1000”，有“中国象棋（盲棋）”“德州扑克”两个标签，各有房间列表区与“创建房间”（`ui/04-lobby-xiangqi-1440.png`、`ui/05-lobby-poker-1440.png`）。 |
| TS-2.2 | 建盲棋联机房，另一人看到并加入 | 达标 | 界面：A 在“创建房间”对话框选“联机玩家”→“确定”（`ui/20-create-dialog-1440.png`），A 进入房间显示“等待对手加入”（`ui/21-xiangqi-waiting-1440.png`）；B 停在大厅未刷新，列表中立即出现“房主 A · 人数 1/2 · 等待中”及“加入”（`ui/22-lobby-list-with-room-1440.png`；`ui/ui2-notes.json` 记录不刷新出现用时 4 ms）；B 点加入后双方页面都显示对方用户名，对局开始（`ui/23-xiangqi-opening-red-1440.png`、`ui/24-xiangqi-opening-black-1440.png`）。接口：开局后该房间不在 C 的列表中（`api/flow-ac1-ac2-ac3.json` TS-2.2）。 |
| TS-2.3 | 建与加入德州扑克房 | 达标 | 列表显示房主、容量 9；B 加入坐下、看到各座位筹码；房主加电脑到 9 座后，房间从 C 的列表消失（`api/flow-ac1-ac2-ac3.json` TS-2.3）。界面：B 从“德州扑克”列表点“加入 {房主} 的房间”进入牌桌，看到对方与电脑座位（`ui/44-poker-table-B-1440.png`）。 |
| TS-2.4 | 加入失败三类 | 达标 | 已开局 409“对局已开始”、已不存在 404“房间已不存在”、已满 409“房间已满”；失败后 C 仍能创建自己的房间；已有房间成员数不变（`api/flow-ac1-ac2-ac3.json` TS-2.4）。 |
| TS-2.5 | 同时加入同一盲棋房 | 达标 | 两人同时加入，结果 200 与 409，房间成员恰好 2 人（`api/flow-ac1-ac2-ac3.json` TS-2.5）。 |
| TS-2.6 | 一个账号只在一个房间 | 达标 | 在房间中再建盲棋联机、盲棋对电脑、德州扑克都 409 `ALREADY_IN_ROOM`，加入别人的房间 409，对方房间人数不变（`api/flow-ac1-ac2-ac3.json` TS-2.6）；对局中断线回来后建房、加入同样被拒（`api/disconnect-ac6-ac7.json` “TS-6.9/TS-2.6”）。关闭浏览器后用新浏览器登录直接进入原房间页面（`ui/51-B-relogin-back-in-room-1440.png`，`ui/ui4-notes.json` 中 URL 为 `/rooms/…`）。 |
| TS-2.7 | 房间消失与房主转移 | 达标 | 房主 A 离开后 B 成为房主，列表房主显示 B；C 不能加电脑（403），B 能；B 加电脑后 B、C 离开，房间不存在（加入返回 404）；盲棋房开局前房主离开后房间消失，积分仍 1000；非房主离开后房主不变、人数减 1（`api/flow-ac1-ac2-ac3.json` TS-2.7）。 |

**AC-2 结论：达标。**

### AC-3 盲棋随机开局

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-3.1 | 开局布局 | 达标 | 视图中 32 子，帅 e0、将 e9 正面，红黑各 15 子盖着、恰在标准开局格、无 `type`（`api/TS-3.1-opening-view-red.json`，`api/flow-ac1-ac2-ac3.json` TS-3.1）；界面为标准棋盘，将帅正面、其余背面（`ui/23-xiangqi-opening-red-1440.png`）；人机对局开局盖子 30 个（`api/bot-ac7.json` TS-7.1，`ui/32-bot-thinking-1440.png` 开局局面相同）。 |
| TS-3.2 | 20 局排列随机 | 达标 | 不用造数连开 20 局，每局翻开红方 a0、b0、a3、c3 与黑方 a9、b9、a6、c6，记录在 `api/TS-3.2-20games.json`；20 局中出现多种不同排列；所有翻出的都是本方棋子、从未出现第二个将帅，各方组成没有超出 2车2马2象2士2炮5兵；有局红方与黑方镜像位置身份不同（`api/games-ac3-ac6-ac8.json` 与 `api/extra-bot-legality-poker-wait.json` 中 TS-3.2）。 |

**AC-3 结论：达标。**

（本节以下引用的 `api/…`、`ui/…` 都指 `.ai-delivery/features/001-v1/evidence/` 下的文件。）

### AC-4 盖着的棋子按位置走、走后翻开

造数：`xiangqiLayout` 指定红方 a0=兵、b0=车、c0=马、d0=车、b2=兵、a3=炮（位置类型与真实身份特意不同），黑方 b9=马；必要时用 `xiangqiPosition`。每个“不合法”检查同时核对：返回 4xx、房间 `version` 不变、轮次不变、棋子列表与尝试前完全相同。

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-4.1 | 六种位置类型的合法与不合法目标 | 达标 | 车位 a0：a1、a2 可走，a3/a4/b1 不可；马位 b0：c2、a2 可走，d1（蹩腿）、b1 不可；象位 c0：a2、e2 可走，c1、c2、d1 不可，d1 有子时 c0→e2 不可；士位 d0：e1 可走，c1、d1 不可；炮位 b2：b3—b6、a2、隔 b7 吃 b9 可走，b7（无炮架吃子）不可；兵位 a3：a4 可走，a5、b3、a2 不可。每次可走后棋子按指定身份翻开（`api/xiangqi-rules.json` 中 TS-4.1 共 29 项全部通过）。界面：点马位 b0 再点 b1，棋子留在原位，底部提示“这步棋不合规则”，仍“轮到红方”（`ui/25-illegal-attempt-1440.png`）。 |
| TS-4.2 | 走完翻开、双方看到同一身份 | 达标 | 接口：红 b0→c2 翻出车，黑方视图同为车，其余 29 子仍盖着；黑 b9→c7 翻出马，红方视图同为马，轮到红方（`api/xiangqi-rules.json` TS-4.2）。界面：红方点 b0、c2 后，红黑两个页面 c2 格都是“红方 车”（`ui/ui2-notes.json`，`ui/26-xiangqi-midgame-red-1440.png`、`ui/27-xiangqi-midgame-black-1440.png`）。 |
| TS-4.3 | 吃盖子与用盖子吃子 | 达标 | 炮位盖子 b2 隔 b7 吃 b9：落子后翻开为兵，被吃的盖子对双方公开为马；已翻开的车吃盖子，被吃盖子身份（炮）公开；盖子按兵位走法吃已翻开的马并翻开（`api/xiangqi-rules.json` TS-4.3）。界面：红方 h2 盖子吃 h9 后翻开为“相”，“最近一步”写“吃掉黑方「车」”，被吃棋子区显示黑车（`ui/26-xiangqi-midgame-red-1440.png`）。 |
| TS-4.4 | 走盖子不能让己方被将 | 达标 | 局面：帅 e0、士位盖子 d0、黑车 a0、e3 红兵挡将；d0→e1 被拒且局面不变；对照 e3→e4 成功（`api/xiangqi-rules.json` TS-4.4）。 |
| TS-4.5 | 浏览器数据不含盖子身份 | 达标 | 在两个浏览器中从建房（带 `xiangqiLayout`）到对局结束，记录收到的全部 WebSocket 帧与 `/api/` 响应（80 条，其中 WebSocket 39 条），以及人机对局全程；检查每条数据中所有 `revealed=false` 的棋子都没有 `type` 字段，违例 0（`ui/TS-4.5-browser-frames.json`，含样例帧）。数据中的盖子只有 `square/side/revealed`（`api/TS-3.1-opening-view-red.json`）；翻开或被吃后身份才出现在 `pieces` 与 `lastMove` 中（`api/xiangqi-rules.json` TS-4.2、TS-4.3）。 |

**AC-4 结论：达标。**

### AC-5 翻开后的走法与象、士过河

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-5.1 | 翻开后按真实身份走 | 达标 | 马位翻出的车：c2→d4、c2→b4 不可，c2→c1 可；车位 i0 翻出的马：i1→i2 不可，i1→h3 可（`api/xiangqi-rules.json` TS-5.1）。 |
| TS-5.2 | 象过河、在对方半场继续走 | 达标 | c4→e6 过河成功，黑走一步后仍在 e6，再 e6→g8 成功；e6→c8、e6→g4 成功；e6→e7、e6→f7 不可；象眼 d5 有子时 c4→e6 不可，f7 有子时 e6→g8 不可（`api/xiangqi-rules.json` TS-5.2）。 |
| TS-5.3 | 士不受九宫限制 | 达标 | 兵位 a3 翻出士后 a4→b5（过河）→c6 成功；e5 的士 d6、f6、d4、f4 都可走，e6、g7 不可；f2→g3 出九宫成功（`api/xiangqi-rules.json` TS-5.3）；盖着的士位仍受九宫限制见 TS-4.1 第 4 项。 |
| TS-5.4 | 兵按当前半场决定横走 | 达标 | 车位翻出的兵 a1：a2 可，b1、a0 不可；c4 兵：c5 可，b4、d4、c3 不可；c5 兵：c6、b5、d5 可，c4、c7 不可（`api/xiangqi-rules.json` TS-5.4）。 |
| TS-5.5 | 将帅九宫、照面、不能送将 | 达标 | 帅 f2：g2、f3 不可，f1、e2 可；两将间唯一的车横走开不可，帅 d1→e1 造成照面不可；被车将军时不解将的着法不可，垫子、走帅、吃掉将军的车都可（`api/xiangqi-rules.json` TS-5.5）。 |
| TS-5.6 | 车马炮正常走法 | 达标 | 车越子、越过第一枚对方子不可，走到阻挡前、吃第一枚对方子可；马腿有子不可、空可；炮隔 0 子或 2 子吃子不可、隔 1 子吃子可，不吃子越子不可、直走可（`api/xiangqi-rules.json` TS-5.6）。 |

**AC-5 结论：达标。**

### AC-6 盲棋联机对战与结束

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-6.1 | 执子方与先手 | 达标 | 第二人加入前 A 走子被拒；B 加入后 A 执红、B 执黑、轮到红方、状态 playing（`api/flow-ac1-ac2-ac3.json` TS-6.1）。界面：等待时显示“等待对手加入”（`ui/21-xiangqi-waiting-1440.png`），开局后“轮到红方 · 你执红方”（`ui/23-xiangqi-opening-red-1440.png`）。 |
| TS-6.2 | 走子同步与轮次 | 达标 | 接口：红走后黑方视图同一结果并轮到黑；轮到黑时红方走子 409 `NOT_YOUR_TURN`；黑方走红子被拒；红方同时提交两步只生效一步（`api/games-ac3-ac6-ac8.json` TS-6.2）。界面：黑方回合红方点 a0、a1，a0 仍为“红方 暗子”；黑方页面在红方走后显示“轮到黑方”（`ui/ui2-notes.json`，`ui/27-xiangqi-midgame-black-1440.png`）。 |
| TS-6.3 | 将死结束 | 达标 | `xiangqiPosition` 红车 i1→i9 将死：双方视图结果相同 `{winner: red, reason: checkmate}`，积分 +10/−10（`api/TS-6.3-checkmate-result.json`，`api/games-ac3-ac6-ac8.json` TS-6.3）；对照局面将军可解时对局继续、轮到黑、`inCheck=black`；结束后再走子 409。 |
| TS-6.4 | 困毙结束 | 达标 | 红车 a1→a8 后黑将无子可动且未被将：结果红胜、原因 stalemate（`api/games-ac3-ac6-ac8.json` TS-6.4）。 |
| TS-6.5 | 认输 | 达标 | 轮到自己时红方认输→黑胜；不轮到自己时黑方认输→红胜，原因均为 resign（`api/games-ac3-ac6-ac8.json` TS-6.5）。界面：黑方点“认输”后，红方弹出“胜 · 红方胜（认输）· 积分 +10”，黑方弹出“负 · 红方胜（认输）· 积分 -10”（`ui/29-result-winner-1440.png`、`ui/30-result-loser-1440.png`）。 |
| TS-6.6 | 对局中离开与退出登录 | 达标 | 离开房间的一方判负（reason leave），退出登录的一方判负；两者再登录后在大厅（`currentRoomId=null`），积分 990（`api/games-ac3-ac6-ac8.json` TS-6.6）。 |
| TS-6.7 | 提和 | 达标 | 红方提和后黑方视图 `drawOffer.by=red`；提和方自己答复被拒；黑方拒绝后局面、轮次不变；再次提和、同意后双方结果为和棋（winner null、reason draw），积分都仍为 1000，重新登录仍 1000（`api/games-ac3-ac6-ac8.json` TS-6.7、TS-8.4）。界面：收到提和时出现“对方提出和棋”与“同意和棋”“拒绝和棋”按钮（`ui/28-draw-offer-received-1440.png`）。 |
| TS-6.8 | 结束后回大厅、房间消失 | 达标 | 结束后双方点“返回大厅”回到大厅，积分显示新值 1010/990（`ui/31-lobby-after-win-1440.png`，`ui/ui2-notes.json`）；结束后立即建新房 201（`api/games-ac3-ac6-ac8.json` TS-6.8）。 |
| TS-6.9 | 断线保留与回来继续 | 达标 | 界面：关闭黑方浏览器后，红方状态显示“对方已断线”、黑方栏显示“已断线”（`ui/50-opponent-disconnected-1440.png`）；黑方用新浏览器登录直接进入原房间，a1 的“红方 车”与“轮到黑方”都与断线前一致，红方状态恢复（`ui/51-B-relogin-back-in-room-1440.png`、`ui/52-A-opponent-back-1440.png`）。接口：断线后观察 125 秒对局仍 playing、无结果（`api/TS-6.9-A-view-during-disconnect.json`）；红方不能替黑方走子；黑方回来后棋盘与轮次与断线前完全相同并能继续走；回来后建房、加入被拒（`api/disconnect-ac6-ac7.json`）。 |
| TS-6.10 | 对方断线期间认输或离开 | 达标 | 两局中黑方断线：红方认输→黑胜，黑方积分 1010；红方离开→黑胜 1010、红方 990；断线方再登录时在大厅或看到已结束的房间（`api/disconnect-ac6-ac7.json` TS-6.10）。 |
| TS-6.11 | 双方几乎同时认输 | 达标 | 两个认输请求同时发出：一个 200、一个 409 `GAME_NOT_ACTIVE`；双方视图结果相同（黑胜、认输），积分一方 1010、一方 990，只结算一次（`api/TS-6.11-concurrent-resign.json`）。说明：`api/games-ac3-ac6-ac8.json` 中第一次运行的 TS-6.11 记为失败，是脚本在结算写库完成前就读取了视图（`scoreChanges` 尚为空）；加等待重跑见 `api/games-ac8-rerun-with-wait.json`，结果一致、积分正确。 |

**AC-6 结论：达标。**

### AC-7 与电脑对战

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-7.1 | 发起人机对局 | 达标 | 界面：创建房间选“电脑”→“确定”后直接开局，对手显示“电脑 · 黑方”，红方先走（`ui/32-bot-thinking-1440.png`、`ui/33-bot-game-1440.png`）。接口：mode bot、A 执红、轮到红方、开局 30 个盖子，该房间不在其他玩家列表中（`api/bot-ac7.json` TS-7.1）。 |
| TS-7.2 | 电脑每次走出合法一步 | 达标 | 两局各走 25 步以上：电脑每次都自动应着；每步都按起点位置类型（盖子）或真实身份（已翻开）走，核对了蹩马腿、塞象眼、车路阻挡、炮架数、兵的方向，走后翻开，没有让己方将帅被将（`api/TS-7.2-bot-moves.json`、`api/TS-7.2-bot-legality-with-blocking.json`，`api/extra-bot-legality-poker-wait.json` TS-7.2）；电脑多次移动盖子；电脑思考中玩家走子被拒（`thinkReject`: 409）；界面走子后立即显示“电脑思考中”（`ui/32-bot-thinking-1440.png`）；人机对局没有“提和”按钮（`ui/33-bot-game-1440.png`），接口提和被拒。 |
| TS-7.3 | 人机分出胜负或认输 | 达标 | 对电脑将死→红胜 checkmate、积分 +10；困毙→红胜 stalemate、再 +10；认输→黑胜、−10（`api/bot-ac7.json` TS-7.3）。界面：认输后弹出“负 · 黑方胜（认输）· 积分 -10 · 当前积分 1000”（`ui/34-bot-result-1440.png`）。 |
| TS-7.4 | 人机断线与离开 | 达标 | 停止请求 20 秒后重新登录回到原对局，局面一致、能继续走子；主动离开按认输判负、积分 990、回到大厅（`api/disconnect-ac6-ac7.json` TS-7.4，`api/bot-ac7.json` TS-7.4）。 |

**AC-7 结论：达标。**

### AC-8 盲棋积分

预期（Q1）：初始 1000；胜 +10；负 −10 且最低 0；和棋不变；联机与人机都计分。

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-8.1 | 初始积分与筹码 | 达标 | 新账号 `/api/me` 为 score 1000、chips 1000（`api/flow-ac1-ac2-ac3.json` TS-8.1）；大厅显示 1000 与 1000（`ui/04-lobby-xiangqi-1440.png`）。 |
| TS-8.2 | 联机胜负计分并保存 | 达标 | 认输、将死、离开、退出登录、对方断线期间离开等结局：胜方 1010、负方 990；结果弹窗“积分 +10 / 积分 -10”（`ui/29-result-winner-1440.png`、`ui/30-result-loser-1440.png`）；返回大厅后显示 1010/990（`ui/31-lobby-after-win-1440.png`）；退出再登录后仍为 990；结束后重复离开、刷新不再变化（`api/games-ac3-ac6-ac8.json` TS-8.2，`api/disconnect-ac6-ac7.json`）。观察：结算写库是结束后很短时间内完成的，脚本在结束瞬间读 `/api/me` 时偶有旧值，稍后即为新值，页面弹窗与大厅显示都是新值。 |
| TS-8.3 | 人机同样计分 | 达标 | 对电脑将死 1010、再困毙 1020，重新登录仍 1020；认输、离开各 −10（`api/bot-ac7.json` TS-8.3、TS-7.3、TS-7.4）。 |
| TS-8.4 | 和棋积分不变 | 达标 | 同意和棋后双方 1000，重新登录仍 1000（`api/games-ac3-ac6-ac8.json` TS-8.4）。 |
| TS-8.5 | 积分下限 0 | 达标 | 改库把负方积分设为 11/10/9/5/0 后认输：分别变为 1/0/0/0/0，胜方都为 1010，重新登录值相同，未出现负数（`api/games-ac8-rerun-with-wait.json`，各起点的结果与 `scoreChanges` 见 `api/TS-8.5-start11-result.json`、`api/TS-8.5-start10-result.json`、`api/TS-8.5-start9-result.json`、`api/TS-8.5-start5-result.json`、`api/TS-8.5-start0-result.json`）。说明：`api/games-ac3-ac6-ac8.json` 中第一次运行的 TS-8.5 有 4 项记为失败，原因同上（认输后立刻读取，结算尚未写完，读到的是起点值）；加等待重跑全部通过，重新登录项在第一次运行中也已通过。 |
| TS-8.6 | 积分与筹码互不影响；不能直接改 | 达标 | 盲棋赢后 score 1010、chips 1000 不变（`api/games-ac8-rerun-with-wait.json` TS-8.6）；德州扑克输赢只改筹码（`api/TS-10.3-me.json`：筹码 −990 时盲棋赢一局，score 1010、chips 仍 −990）；向 `/api/me` 发 POST/PATCH/PUT 修改积分或筹码返回 404，登录、注册请求附带 `score`/`chips` 不生效（注册得到的仍是 1000/1000）（`api/games-ac3-ac6-ac8.json` TS-8.6）。说明：该文件中“tamper login/register”两项记为失败，是因为脚本把“返回 4xx”当成了判定条件；实际返回 200/201 但积分筹码未被改，本场景的预期“请求不生效”满足。“score/chips unchanged”一项失败是脚本用错了账号（注册请求换掉了 Cookie），正确核对见 `api/games-ac8-rerun-with-wait.json`。 |

**AC-8 结论：达标。**

### AC-9 德州扑克一手牌

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-9.1 | 入座与开始第一手 | 达标 | 只有房主一人时开始被拒（409 `NOT_ENOUGH_PLAYERS`，界面提示“至少需要 2 名玩家才能开始”，`ui/42-poker-start-alone-1440.png`）；非房主开始 403；房主开始后第 1 手翻牌前（`api/poker-ac9-a.json` TS-9.1）。非房主页面没有“开始游戏”“加入电脑玩家”按钮（`ui/ui3-notes.json`，`ui/44-poker-table-B-1440.png`）。 |
| TS-9.2 | 盲注、发底牌与公共牌 | 达标 | 三人桌：庄 0、小盲 1 下 10、大盲 2 下 20，合计 30；底牌与 `pokerDecks` 一致，每人视图只有自己的底牌；公共牌 0→3→4→5 张与牌序一致；第 2 手庄家移到 1、小盲 2、大盲 0；两人桌庄家下小盲 10、另一人大盲 20（`api/poker-ac9-a.json` TS-9.2，`api/TS-9.2-hand1-preflop-views.json`）。界面：自己的两张底牌正面，其他座位为背面，底池 30（`ui/43-poker-table-A-1440.png`、`ui/44-poker-table-B-1440.png`）。 |
| TS-9.3 | 下注顺序与合法性 | 达标 | 翻牌前从大盲左侧先行动，翻牌后从庄家左侧先行动，两人桌翻牌前庄家先行动；不轮到时行动 409；面对下注时不能过牌、能跟注；无人下注时 bet 19 被拒、20 接受；下注 20 后加注到 39 被拒、40 接受；加注到 80 后再加到 119 被拒、120 接受；负数、小数、缺金额被拒；同时提交两次跟注只生效一次；未跟齐时不进入下一轮；各人的 `lastAction` 对全桌可见（`api/poker-ac9-a.json` TS-9.3，`api/TS-9.3-flop-betting-view.json`）。界面：轮到自己时显示“弃牌”“跟注 20”“加注”“全下”和金额输入，未轮到的玩家没有行动按钮（`ui/43-poker-table-A-1440.png`、`ui/44-poker-table-B-1440.png`）。 |
| TS-9.4 | 只剩一人直接赢底池 | 达标 | 翻牌前两人弃牌：大盲赢得 30，`wonWithoutShowdown=true`，不公开任何底牌；大盲 +10、小盲 −10、庄 0，合计 0（`api/TS-9.4-fold-win.json`，`api/poker-ac9-a.json` TS-9.4）。 |
| TS-9.5 | 摊牌按牌型判定 | 达标 | 用 `pokerDecks` 连打 12 手：同花顺>四条、四条>葫芦、葫芦>同花、同花>顺子、顺子>三条、三条>两对、两对>一对、一对>高牌、同为一对 A 踢脚 K>Q、公共牌成牌平分（各 20）、只用 1 张底牌成同花>两对、A-2-3-4-5 顺子>三条，赢家与筹码都正确，摊牌公开双方底牌（`api/TS-9.5-showdown-table.json`，`api/poker-ac9-showdown-split.json`）；三人桌一对 7 胜 A 高牌赢 420，筹码 −140/−140/+280（`api/TS-9.2-hand1-result.json`）；弃牌者的底牌不在摊牌中（`api/TS-9.6-odd-split.json`）。界面：本手结束显示各家底牌与“赢得 60（顺子）”（`ui/45-poker-later-A-1440.png`）。 |
| TS-9.6 | 平分底池余数 | 达标 | 底池 123，两人平手：庄家左侧最近的赢家（座位 1）得 62、另一人 61，第三人已投入 41 后弃牌，三人筹码变化之和为 0（`api/TS-9.6-odd-split.json`）。 |
| TS-9.7 | 每手投入上限 1000 与全下 | 达标 | A 筹码改为 3000：加注到 999 被接受、不算全下，对方再加注后又轮到 A；对方加注到 2000 不报错、按全下、累计 1000；A 跟注后两人全下，底池 2000 给赢家，A 筹码 3000→2000；下一手 A 加注到 1000 为全下；加注到 1001 与 2500 都不报错、累计正好 1000、之后不再轮到 A；余额 2000 以上时“全下”只投 1000；任何时刻累计投入 ≤1000，且每个快照中底池合计等于各人累计投入之和（例如 1999=1999、1020=1020）（`api/poker-cap-negative.json` TS-9.7，`api/TS-9.7-invariants.json`，`api/TS-9.7-hand1-allin-showdown.json`）。三人桌已投 500 的玩家面对超过上限的注时 `legalActions.call` 等于全下额，跟注不报错，底池合计 2020（1000+1000+20）（`api/TS-9.7-3p-call-over-cap.json`）。说明：`api/poker-cap-negative.json` 中“A call → committed 1000”与“#4 call → committed 1000”两项记为失败，是因为跟注后两人都已全下，这手牌立即发完结算，返回的视图已是结算后（`committed` 归零、`allIn=true`、`lastAction=allin`）；实际投入由底池 2000 与 2020 证实。 |
| TS-9.8 | 下一手自动开始与人数不足等待 | 达标 | 一手结束后展示结果，然后第 2 手自动开始；结果展示期间行动被拒（`api/poker-ac9-a.json` TS-9.8）；界面显示“本手结束，2 秒后开始下一手”（`ui/45-poker-later-A-1440.png`）；另一人离开后只剩 1 座，牌桌不开始新一手，等待 3 秒仍未开始；C 加入后房主点开始，下一手开始（`api/extra-bot-legality-poker-wait.json` TS-9.8，`api/TS-9.8-resume-view.json`）。 |
| TS-9.9 | 电脑玩家补位 | 达标 | 非房主加电脑 403；房主加电脑，座位名“电脑1”、`isBot=true`、筹码 1000；手牌进行中加电脑 409；满 9 座后再加 409（`api/flow-ac1-ac2-ac3.json` TS-9.9，`api/poker-disconnect-bots.json` TS-9.9）；房主与一名电脑能开始并连打 6 手，记录到的电脑行动都合法（有注可跟时没有过牌，投入不超过 1000）（`api/TS-9.9-bot-actions.json`）；电脑底牌摊牌前在页面为背面、数据中为 null（`ui/43-poker-table-A-1440.png`、`ui/TS-9.12-browser-frames.json`）。界面：座位标“电脑”（`ui/44-poker-table-B-1440.png`）。 |
| TS-9.10 | 一手进行中加入 | 达标 | 进行中加入的玩家坐到空座，`inHand=false`、无底牌、不轮到；下一手收到 2 张底牌（`api/poker-ac9-a.json` TS-9.10）。 |
| TS-9.11 | 一手进行中离开 | 达标 | 跟注后离开：回到大厅，筹码 = 离开前 − 已投入，本手继续，底池含其投入；两手之间离开筹码不变；一手中退出登录与离开相同（筹码扣已投入、不在房间）（`api/poker-ac9-a.json` TS-9.11，`api/extra-bot-legality-poker-wait.json` TS-9.11）。 |
| TS-9.12 | 浏览器数据不含他人底牌与未发的牌 | 达标 | 接口：三人桌在翻牌前、翻牌、河牌各时刻，按已知牌序检查每人视图，其他人底牌与未发出的公共牌都不出现（`api/poker-ac9-a.json` TS-9.12）。浏览器：两名真人与一名电脑的牌桌，记录两个浏览器收到的 74 条 WebSocket 帧与接口响应，摊牌前其他座位 `holeCards` 全为 null，没有牌堆字段，违例 0（`ui/TS-9.12-browser-frames.json`）；页面上其他座位底牌为“背面”（`ui/ui3-notes.json` 中 card imgs）。弃牌者底牌在本手结束后不公开（`api/TS-9.4-fold-win.json`、`api/TS-9.6-odd-split.json`）。 |
| TS-9.13 | 断线：座位保留、等待、回来 | 达标 | 轮到 B 前 B 停止通信：B 显示为断线；期间 C 能离开；观察 125 秒，仍轮到 B、B 未弃牌、仍是第 1 手（`api/TS-9.13-A-view-after-2min.json`）；B 重新登录回到同一房间同一座位，看到自己的底牌并能行动；B 在两手之间断线时新一手不给 B 发牌，回来后座位仍保留（`api/poker-disconnect-bots.json` TS-9.13）。 |

**AC-9 结论：达标。**

### AC-10 负数筹码

| 场景 | 考什么 | 结论 | 证据与看到的结果 |
|---|---|---|---|
| TS-10.1 | 输超现有筹码显示负数 | 达标 | 起点 20/19/10 输掉 20 后为 0/−1/−10（`api/poker-cap-negative.json` TS-10.1）；大厅以“-20”红色带负号显示（`ui/40-lobby-negative-chips-1440.png`），牌桌座位显示“筹码 -20”（`ui/43-poker-table-A-1440.png`）。 |
| TS-10.2 | 零或负数仍能参加并下注 | 达标 | 筹码 0 的玩家照常发牌、下小盲，加注、跟注被接受，再输 100 为 −100，之后以负数下注被接受，赢 60 后为 −40；−10 的玩家全下投入正好 1000，输掉后为 −1010，下一手仍发牌，赢 20 后为 −990（`api/poker-cap-negative.json` TS-10.2）。 |
| TS-10.3 | 负数筹码跟随账号 | 达标 | 离开后大厅 −990；退出再登录 −990；坐到另一张牌桌座位显示 −990；再赢一局盲棋后 score 1010、chips 仍 −990（`api/poker-cap-negative.json` TS-10.3，`api/TS-10.3-me.json`）。 |

**AC-10 结论：达标。**

## 观感检查点

桌面宽度检查：每个有界面的页面都在 1440×900 截图；LF-007 要求的 1366×768 与 1920×1080 也逐页截图，并在截图同时读取 `scrollWidth/clientWidth` 与页面文字（记录在 `ui/ui1-notes.json`、`ui/ui2-notes.json`、`ui/ui3-notes.json` 的 “shot …” 项）。手机竖屏 390 宽度的结果见“计划外发现”。

| 检查点 / 场景 | 结论 | 证据与看到的结果 |
|---|---|---|
| LF-001 / TS-LF.1 登录与注册页 | 达标 | 登录页、注册页都有“用户名”“密码”输入框；错误密码时页面显示“用户名或密码错误”，已占用用户名注册时显示“该用户名已存在”（`ui/08-login-1440.png`、`ui/01-register-1440.png`、`ui/09-login-wrong-password-1440.png`、`ui/12-register-taken-1440.png`）。 |
| LF-002 / TS-LF.2 大厅 | 达标 | 显示当前玩家用户名、盲棋积分、分开标注的德州扑克筹码，两款游戏标签可选（`ui/04-lobby-xiangqi-1440.png`、`ui/05-lobby-poker-1440.png`）；赢棋后显示新值 1010（`ui/31-lobby-after-win-1440.png`）；负数筹码显示为 “-20”（`ui/40-lobby-negative-chips-1440.png`）。 |
| LF-003 / TS-LF.3 房间列表 | 达标 | 每个房间显示房主、“人数 1/2”、状态“等待中”与“加入”按钮，上方有“创建房间”（`ui/22-lobby-list-with-room-1440.png`）；列表为空时显示“暂时没有可加入的房间”，“创建房间”仍在（`ui/04-lobby-xiangqi-1440.png`）。 |
| LF-004 / TS-LF.4 盲棋棋盘 | 达标 | 标准 9×10 棋盘，有“楚河 汉界”与双方九宫斜线；盖着的棋子为统一的背面花纹、看不出身份，红黑以边框颜色区分阵营；翻开的棋子为浅色底加汉字（车、马、相、兵、象），与背面一眼可分；将帅正面（`ui/23-xiangqi-opening-red-1440.png`、`ui/26-xiangqi-midgame-red-1440.png`、`ui/33-bot-game-1440.png`）。 |
| LF-005 / TS-LF.5 盲棋对局界面 | 达标 | “对局状态”显示“轮到红方/轮到黑方/电脑思考中/对方已断线”；联机对局有“认输”“提和”“离开房间”，收到提和时有“同意和棋”“拒绝和棋”；人机对局只有“认输”“离开房间”，没有“提和”；结束时弹窗显示胜/负、结果原因与“积分 +10 / 积分 -10”及当前积分（`ui/26-xiangqi-midgame-red-1440.png`、`ui/28-draw-offer-received-1440.png`、`ui/32-bot-thinking-1440.png`、`ui/33-bot-game-1440.png`、`ui/29-result-winner-1440.png`、`ui/30-result-loser-1440.png`、`ui/34-bot-result-1440.png`、`ui/50-opponent-disconnected-1440.png`）。 |
| LF-006 / TS-LF.6 德州扑克牌桌 | 达标 | 椭圆牌桌，各座位显示用户名与筹码，电脑座位带“电脑”标签，负数筹码“-20”红色带负号；中间显示公共牌位、底池、牌局阶段与手号；自己的两张底牌正面，其他座位为背面；轮到自己时右侧显示“弃牌”“跟注 20”“加注”（含金额输入与滑块）“全下”，未轮到的玩家只看到“等待 … 行动”，没有行动按钮（`ui/43-poker-table-A-1440.png`、`ui/44-poker-table-B-1440.png`）；本手结束显示公共牌、各家底牌与赢家（`ui/45-poker-later-A-1440.png`）。 |
| LF-007 / TS-LF.7 整体像正式产品 | 达标 | 最低判定：登录、注册、大厅、盲棋联机房、盲棋人机房、德州扑克房在 1366×768 与 1920×1080 下都没有横向滚动条（记录中 `hscroll:false`）、没有元素互相遮挡或溢出；页面文字中没有英文错误码、undefined/null/NaN 或占位文字（记录中 `bad:[]`、`codes:[]`）；各页同一套深色顶栏、米色底、红色主按钮与白色卡片；点击操作都有可见反应（不合法走子出现“这步棋不合规则”提示，走子后状态变化，提和、认输、开始、加入电脑都有状态变化）（`ui/08-login-1366.png`、`ui/08-login-1920.png`、`ui/01-register-1366.png`、`ui/01-register-1920.png`、`ui/04-lobby-xiangqi-1366.png`、`ui/04-lobby-xiangqi-1920.png`、`ui/21-xiangqi-waiting-1366.png`、`ui/23-xiangqi-opening-red-1920.png`、`ui/26-xiangqi-midgame-red-1366.png`、`ui/33-bot-game-1366.png`、`ui/33-bot-game-1920.png`、`ui/43-poker-table-A-1366.png`、`ui/43-poker-table-A-1920.png`、`ui/25-illegal-attempt-1440.png`）。整体对照：有品牌标识与统一视觉的登录注册页、带积分与筹码卡片的大厅、带棋盘线、楚河汉界与棋子的棋盘、带座位、牌面、筹码与底池的牌桌，以及结果弹窗、最近一步、被吃棋子、规则说明等同类产品常见元素，不像只有功能的空壳，也没有缺少必备的主要元素。 |

## 计划外发现（观察记录，不改变上面的结论）

1. **手机竖屏 390 宽度有横向滚动**：登录、注册、大厅、盲棋房、德州扑克房在 390×844 下页面宽度约 1024—1052 像素，需要横向滚动才能看到右侧内容；德州扑克牌桌最左侧的电脑座位贴在页面左边缘（`ui/04-lobby-xiangqi-390.png`、`ui/08-login-390.png`、`ui/23-xiangqi-opening-red-390.png`、`ui/43-poker-table-A-390.png`，记录中 `hscroll:true, sw:1024/1052`）。意图假设 1 与规格写明本次在电脑浏览器中使用、LF-007 按 1366 与 1920 判定，规格没有手机宽度的检查点，所以不判不达标，只作记录，交人参考。
2. **在房间中直接打开 `/lobby` 时显示大厅**：已在等待中房间里的玩家手动打开 `/lobby` 地址时看到普通大厅，列表中自己的房间也带“加入”按钮，没有“回到房间”的提示（`ui/60-lobby-url-while-in-room-1440.png`）；此时点“创建房间”→“确定”会回到自己原来的房间，没有新建房间（`ui/61-create-while-in-room-1440.png`）；打开根地址 `/` 或重新登录则直接进入房间（`ui/51-B-relogin-back-in-room-1440.png`）。“一个账号只在一个房间”仍然成立（TS-2.6），测试计划与规格没有对此画面的要求，只作记录。
3. **登录、注册接口接受多余字段**：请求体附带 `score`、`chips` 时返回 200/201（不是技术方案“通用”一节写的“未知字段拒绝”），但积分、筹码没有被改（`api/games-ac3-ac6-ac8.json` TS-8.6 的 tamper 两项）。不影响 TS-8.6 的预期，只作记录。

## 未申报的自定事项

本轮操作中没有看到测试计划与规格都没有写、实现报告“实现中自定的事项”也没有列出的规则、功能或会影响结果的数值。已列出的事项（座位筹码扣除本手投入、两手之间展示约 2—3 秒、结果弹窗的积分文字、提和有效期、认输无二次确认等）与看到的行为一致，不再记。

## 冒烟的挑选与确认

- 项目冒烟集 `.ai-delivery/smoke/` 在本仓库中不存在，实现报告没有“冒烟用例更新”，所以没有需要确认的更新或去除。
- 冒烟候选：不挑。本次端到端用例只给出整体命令 `npm ci --no-audit --no-fund && npm run test:e2e`（技术方案估计约 20 个用例、约 8 分钟），不是单独运行用时短的单条用例；能单独运行一条用例的命令需要用例文件名与标题（`npx playwright test tests/e2e/<文件>.spec.ts -g "<标题>"`），这些在测试会话可读的材料中都没有写出，测试不读仓库代码，无法给出可执行的单条命令。

## 汇总

- 验收标准：AC-1—AC-10 共 10 条，达标 10 条，不达标 0 条，无法验证 0 条。
- 观感检查点：LF-001—LF-007 共 7 条，达标 7 条，不达标 0 条，无法验证 0 条。
- 场景：69 个全部亲手验证，全部达标；没有抽查的条目。
- 测试缺口：无。依赖假设的条目：无（TA-1 已由 G2 决定 I7 回答）。
- 未申报的自定事项：0 条。计划外发现 3 条（只作记录）。

## 测试数据与清理

- 测试账号前缀 `qa-…`、`qu-…`，都由本次测试注册；改库只改过这些账号的 `users.score` / `users.chips`（合法值），以及 `app_flags.test_hooks_enabled='true'`（可测性 4 允许，端到端用例的准备步骤也写同一值）。
- 结束前让两个还停在等待中房间的测试账号离开了房间，避免它们留在其他人的大厅列表中；按会话说明“测试数据不必删除”，测试账号没有删除。
- 临时驱动脚本只放在仓库外的 `/tmp/qa`，会话结束时删除，仓库中只新增 `evidence/` 与本报告。
