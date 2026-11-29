# 系统现状：DeonGame 对战游戏大厅

本文件只记录仓库代码中已有的事实，每条注明出处（仓库相对路径）。对应交付：DLV-20261129-23E1C0ED4A71 V1（Feature `001-v1`）发布后的代码。

## 1. 系统概览

- 浏览器中使用的对战游戏大厅：注册、登录、退出登录；大厅房间列表、创建与加入房间；中国象棋盲棋（联机双人、人机）；德州扑克（2～9 座，可加电脑玩家）；象棋积分排行榜与个人战绩。（出处：`src/web/main.tsx`、`src/server/app.ts`）
- 部署形态为一个服务 `deongame`：一个 Node.js 进程同时提供浏览器界面静态文件、`/api` 下的 HTTP JSON 接口、对局规则引擎与电脑对手；端口 8080，健康检查 `/healthz`，对外暴露。（出处：`docs/deployment.json`、`src/server/main.ts`）
- 持久数据（账号、会话、象棋积分与战绩、德州筹码余额）存 PostgreSQL；房间与进行中的对局只在进程内存中，进程重启即丢失，服务按单实例运行。（出处：`src/server/db.ts`、`src/server/rooms.ts`、`docs/dependencies.json` 中 `purpose`）
- 浏览器与服务之间用定时轮询同步状态，没有 WebSocket：大厅房间列表每 2 秒、房间状态每 1 秒、排行榜每 10 秒。（出处：`src/web/pages/Lobby.tsx`、`src/web/pages/Room.tsx`、`src/web/usePoll.ts`）

## 2. 技术栈与版本

| 项 | 版本 / 取值 | 出处 |
|---|---|---|
| Node.js | `engines.node` 为 `>=22`；容器镜像 `node:22-bookworm-slim` | `package.json`、`Dockerfile` |
| 模块形式 | ESM（`"type": "module"`）；服务端 TypeScript 编译目标 ES2023、`module`/`moduleResolution` 为 NodeNext；前端 ES2022、Bundler、`react-jsx` | `package.json`、`tsconfig.json`、`tsconfig.web.json` |
| HTTP 框架 | `fastify` ^5.12.8、`@fastify/cookie` ^11.1.5、`@fastify/static` ^8.3.0 | `package.json` |
| 数据库驱动 | `pg` ^8.23.1 | `package.json` |
| 前端 | `react` / `react-dom` ^19.3.1、`react-router-dom` ^7.18.7，`vite` ^8.4.0 + `@vitejs/plugin-react` ^6.3.0 构建（均为 devDependencies，产物为静态文件） | `package.json`、`vite.config.ts` |
| 语言与检查 | `typescript` ^6.0.3、`eslint` ^10.16.0 + `typescript-eslint` ^8.74.0（`recommended` 规则集） | `package.json`、`eslint.config.js` |
| 测试 | `vitest` ^5.1.2（单元、集成）、`@playwright/test` 精确版本 `1.65.1`（端到端，Chromium） | `package.json`、`playwright.config.ts` |
| 数据库 | PostgreSQL，容器形态镜像 `docker.io/library/postgres:16-bookworm`；用途说明要求 12 或更高版本 | `docs/dependencies.json` |
| 随机数与密码学 | Node.js `crypto`：`randomInt`（洗牌、打乱暗子、房间号）、`randomBytes`（会话令牌、盐）、`scrypt`（口令散列）、`createHash('sha256')`（令牌散列）、`timingSafeEqual` | `src/server/auth.ts`、`src/server/games/chess/engine.ts`、`src/server/games/poker/cards.ts`、`src/server/rooms.ts` |

## 3. 目录与模块

| 路径 | 职责 | 出处 |
|---|---|---|
| `src/server/main.ts` | 进程入口：读取配置、建连接池、`buildApp`、监听 `0.0.0.0:PORT`；配置缺失或启动失败时输出一行 `level: fatal` 的 JSON 日志并以退出码 1 退出 | `src/server/main.ts` |
| `src/server/config.ts` | 从环境变量读取配置（见第 5 节） | `src/server/config.ts` |
| `src/server/db.ts` | 连接池、幂等建表（`migrate`）、`userSummary` 视图、写库重试 `withRetry`（间隔 500/1000/2000 ms，最多重试 3 次）、事务 `tx` | `src/server/db.ts` |
| `src/server/auth.ts` | 口令散列与校验、会话令牌生成与散列、用户名与口令格式校验 | `src/server/auth.ts` |
| `src/server/app.ts` | Fastify 应用：全部 HTTP 路由、错误处理、请求格式检查、结算写库回调、测试造数入口、静态文件与前端路由回退 | `src/server/app.ts` |
| `src/server/rooms.ts` | 进程内房间管理 `RoomManager`：建房、加入、离开、在线状态扫描、房间列表、象棋对局流程（开局、走子、认输、提和、结束与结算触发、电脑走子调度） | `src/server/rooms.ts` |
| `src/server/views.ts` | 象棋对局按观看者投影的视图 `chessView`（暗子身份不出服务端） | `src/server/views.ts` |
| `src/server/poker-room.ts` | 德州房间 `PokerRooms`：座位、自动开新手牌、电脑行动调度、结算、按观看者投影的视图 | `src/server/poker-room.ts` |
| `src/server/games/chess/engine.ts` | 盲棋规则引擎：开局打乱、走法生成、将军与照面、合法步、终局判定、局面键 | `src/server/games/chess/engine.ts` |
| `src/server/games/chess/ai.ts` | 象棋电脑对手 `chooseMove`（单一难度） | `src/server/games/chess/ai.ts` |
| `src/server/games/poker/cards.ts` | 牌、洗牌、牌型评估与比较 | `src/server/games/poker/cards.ts` |
| `src/server/games/poker/table.ts` | 德州牌桌规则：开手、盲注、行动选项、下注轮推进、主池/边池、摊牌分池 | `src/server/games/poker/table.ts` |
| `src/server/games/poker/bot.ts` | 德州电脑玩家决策 `botDecision` | `src/server/games/poker/bot.ts` |
| `src/web/main.tsx` | 前端入口与路由：`/` 大厅、`/login`、`/register`、`/rooms/:id`，其他路径重定向到 `/` | `src/web/main.tsx` |
| `src/web/api.ts`、`src/web/auth.tsx`、`src/web/usePoll.ts` | 请求封装（非 GET 请求一律发 JSON 体）、登录状态上下文（启动时读 `/api/me`）、轮询钩子 | 同左 |
| `src/web/TopBar.tsx` | 顶栏：用户名、退出登录按钮或登录入口 | `src/web/TopBar.tsx` |
| `src/web/pages/` | `Auth.tsx`（登录/注册）、`Lobby.tsx`（房间列表、建房对话框、排行榜、个人积分与战绩）、`Room.tsx`（房间外壳、成员、离开房间）、`Chess.tsx`（棋盘与对局操作）、`Poker.tsx`（牌桌与下注操作） | `src/web/pages/*.tsx` |
| `src/web/seat-status.ts` | 玩家状态标签的纯函数：象棋玩家栏 `chessPlayerTag`、德州座位“下一手加入” `joinsNextHand` | `src/web/seat-status.ts` |
| `scripts/probes/postgres.sh` | PostgreSQL 依赖的探测脚本 | `docs/dependencies.json`、`scripts/probes/postgres.sh` |
| `tests/unit/`、`tests/integration/`、`tests/e2e/` | 单元、集成、端到端测试（见第 9 节） | 同左 |

## 4. 命令

| 用途 | 命令 | 说明 | 出处 |
|---|---|---|---|
| 安装 | `npm ci` | | `package-lock.json`、`.ai-delivery/features/001-v1/runtime/deployment.json` |
| 静态检查 | `npm run lint`、`npm run typecheck` | `eslint src tests`；`tsc --noEmit` 分别按 `tsconfig.json`（服务端、测试、配置文件）与 `tsconfig.web.json`（前端） | `package.json` |
| 构建 | `npm run build` | `vite build`（前端输出到 `dist/web`）后 `tsc -p tsconfig.server.json`（服务端输出到 `dist/server`） | `package.json`、`vite.config.ts`、`tsconfig.server.json` |
| 启动 | `npm start` | `node dist/server/main.js`；静态文件根目录为 `dist/web` | `package.json`、`src/server/main.ts` |
| 单元测试 | `npm run test:unit` | `tests/unit/**/*.test.ts`，不需要数据库 | `vitest.unit.config.ts` |
| 集成测试 | `npm run test:integration` | `tests/integration/**/*.test.ts`，需要 `AIDH_DEP_POSTGRES_*`；用例与钩子超时 30 秒 | `vitest.integration.config.ts`、`tests/integration/helpers.ts` |
| 端到端测试 | `npm ci && npm run test:e2e` | `playwright test`，对着 `AIDH_SERVICE_DEONGAME_URL`（缺省 `http://localhost:8080`）运行 | `package.json`、`playwright.config.ts`、`.ai-delivery/features/001-v1/runtime/deployment.json` |
| 前端开发服务器 | `npx vite`（未写成 npm 脚本） | 根目录 `src/web`，把 `/api` 代理到 `http://localhost:8080` | `vite.config.ts` |

- 容器构建：两阶段 `Dockerfile`，构建阶段 `npm ci` + `npm run build`；运行阶段 `NODE_ENV=production`、`npm ci --omit=dev`、只复制 `dist`，以 UID 1000 运行，`EXPOSE 8080`，入口 `node dist/server/main.js`。（出处：`Dockerfile`、`.dockerignore`）

## 5. 外部依赖与配置

### 5.1 外部依赖

- PostgreSQL（依赖名 `postgres`，`kind: postgresql`）：推荐形态为平台运行的容器（dev、test 各一个真实实例），数据目录 `/var/lib/postgresql/data`、`PGDATA` 为其下子目录 `pgdata`，存储 2 Gi，以 999:999 运行；接入字段 `ADDRESS`、`DATABASE`、`USERNAME`、`PASSWORD`（机密）、`SSLMODE`（`disable` 或 `require`）；口令由平台生成的机密 `DB_PASSWORD` 提供；探测脚本 `scripts/probes/postgres.sh`。共享实例时要求本项目独立数据库与登录用户。（出处：`docs/dependencies.json`）
- 没有其他外部服务（无消息队列、缓存、第三方 API）。（出处：`package.json` 的 `dependencies`、`docs/dependencies.json`）

### 5.2 环境变量

| 变量 | 作用 | 缺省 | 出处 |
|---|---|---|---|
| `AIDH_DEP_POSTGRES_ADDRESS` | 数据库地址 `主机:端口`，未带端口时用 5432 | 必填 | `src/server/config.ts` |
| `AIDH_DEP_POSTGRES_DATABASE`、`AIDH_DEP_POSTGRES_USERNAME`、`AIDH_DEP_POSTGRES_PASSWORD` | 数据库名、用户、口令 | 必填；缺任一项启动失败 | `src/server/config.ts` |
| `AIDH_DEP_POSTGRES_SSLMODE` | 为 `require`（不区分大小写）时启用 TLS，且不校验服务端证书（`rejectUnauthorized: false`） | `disable` | `src/server/config.ts`、`src/server/db.ts` |
| `DEONGAME_DB_SCHEMA` | 应用使用的 schema，须匹配 `^[a-z_][a-z0-9_]{0,62}$`，否则启动失败；连接以 `search_path` 指向它 | `public` | `src/server/config.ts`、`src/server/db.ts` |
| `PORT` | 监听端口 | `8080` | `src/server/config.ts` |
| `AIDH_SECRET_TEST_HOOKS_TOKEN` | 设置时开放测试造数入口 `/api/test/*`（见 6.5）；未设置时这些路由不注册 | 未设置 | `src/server/config.ts`、`src/server/app.ts` |

- 应用机密 `TEST_HOOKS_TOKEN` 只声明在 dev 与 test 环境，`required: true`。（出处：`docs/dependencies.json`）
- 数据库连接池上限 10。（出处：`src/server/db.ts`）

### 5.3 代码中的固定参数

| 参数 | 取值 | 出处 |
|---|---|---|
| 会话有效期 | 30 天（数据库 `expires_at` 与 Cookie `maxAge`） | `src/server/app.ts` |
| 会话查询缓存 | 进程内按令牌散列缓存 60 秒 | `src/server/app.ts` |
| 在线判定 | 房间成员 10 秒内没有访问房间状态或操作、或已退出登录，即标为未连接；每 2 秒扫描一次 | `src/server/rooms.ts` |
| 象棋电脑走子延时 | 500 ms | `src/server/rooms.ts` |
| 德州电脑行动延时 | 800 ms；一手结束后结果展示 3000 ms 再开下一手；每 500 ms 检查是否可开新手 | `src/server/poker-room.ts` |
| 德州盲注与每手上限 | 小盲 10、大盲 20、每人每手最多投入 1000 | `src/server/games/poker/table.ts` |
| 象棋计分 | 胜 +10、负 −10（最低 0）、和棋不变 | `src/server/app.ts` |
| 新用户初始值 | 象棋积分 1000、德州筹码余额 1000 | `src/server/db.ts` |
| 排行榜 | 前 50 名 | `src/server/app.ts` |

## 6. 接口

### 6.1 通用约定

- 所有接口为 JSON；`/api/` 下的 POST 与 DELETE 请求必须带 `Content-Type: application/json`，否则返回 415 `UNSUPPORTED_MEDIA_TYPE`（作为 CSRF 防护）。（出处：`src/server/app.ts` 的 `preValidation` 钩子）
- 请求体与路径参数按 JSON Schema 校验，不允许多余字段、不做类型转换；房间号路径参数须匹配 `^[a-z0-9]{1,20}$`。校验失败返回 400 `VALIDATION_FAILED`。（出处：`src/server/app.ts`）
- 错误体统一为 `{ "error": { "code", "message", ...附加字段 } }`，附加字段可能有 `field`、`roomId`；未处理的异常返回 500 `INTERNAL`，`message` 为“服务器出错，请稍后再试”，详情只写日志。（出处：`src/server/app.ts` 的 `setErrorHandler`、`src/server/rooms.ts` 的 `ApiError`）
- 错误码：`VALIDATION_FAILED`(400)、`UNAUTHENTICATED`(401)、`INVALID_CREDENTIALS`(401)、`FORBIDDEN`(403)、`NOT_FOUND`(404)、`USERNAME_TAKEN`(409)、`ALREADY_IN_ROOM`(409，带 `roomId`)、`ROOM_FULL`(409)、`UNSUPPORTED_MEDIA_TYPE`(415)、`ILLEGAL_ACTION`(422)、`INTERNAL`(500)。（出处：`src/server/app.ts`、`src/server/rooms.ts`、`src/server/poker-room.ts`）
- 身份认证：登录成功设置 Cookie `sid`（`HttpOnly`、`Secure`、`SameSite=Lax`、`Path=/`、30 天）；需要登录的接口没有有效会话时返回 401 `UNAUTHENTICATED`。（出处：`src/server/app.ts`）
- 增量轮询：`GET /api/rooms?since=<版本>` 与 `GET /api/rooms/:roomId/state?since=<版本>` 在版本未变时返回 204 无内容。（出处：`src/server/app.ts`）
- 未匹配的 `/api/` 路径返回 404 `NOT_FOUND`（“接口不存在”）；其他未匹配路径返回前端 `index.html`。（出处：`src/server/app.ts` 的 `setNotFoundHandler`）

### 6.2 健康检查与账号

| 方法与路径 | 登录 | 说明 | 出处 |
|---|---|---|---|
| `GET /healthz` | 否 | 执行 `SELECT 1`；成功 200 `{status:"ok"}`，失败 503 `{status:"db-unavailable"}` | `src/server/app.ts` |
| `POST /api/auth/register` | 否 | 体 `{username, password}`；用户名 2～20 个字符，只能含汉字、英文字母、数字、下划线；口令 6～128 个字符；成功 201 `{user}`（不自动登录）；用户名已存在 409 `USERNAME_TAKEN` | `src/server/app.ts`、`src/server/auth.ts` |
| `POST /api/auth/login` | 否 | 体 `{username, password}`；成功设置 `sid`，返回 `{user, currentRoomId}`（用户仍所在的房间号或 null）；用户名不存在或口令错误都返回 401 `INVALID_CREDENTIALS`（用户名不存在时用固定散列校验以保持耗时一致） | `src/server/app.ts`、`src/server/auth.ts` |
| `POST /api/auth/logout` | 否 | 删除该会话记录与缓存、清除 Cookie，把该用户在所在房间中标为未连接（不离开房间）；返回 204 | `src/server/app.ts`、`src/server/rooms.ts` 的 `markLoggedOut` |
| `GET /api/me` | 是 | `{user, currentRoomId}` | `src/server/app.ts` |
| `GET /api/leaderboard` | 否 | `{entries:[{rank, username, chessRating}]}`；按积分降序、同分按用户名（`COLLATE "C"`）排序，取前 50；`rank` 为 SQL `RANK()`（同分同名次） | `src/server/app.ts` |

- `user` 结构：`{id, username, chessRating, pokerBalance, chessStats:{wins, losses, draws, total}}`。（出处：`src/server/db.ts` 的 `userSummary`）

### 6.3 房间

| 方法与路径 | 登录 | 说明 | 出处 |
|---|---|---|---|
| `GET /api/rooms` | 否 | `{version, rooms:[{id, game, host, members, playerCount, capacity, full, status}]}`；不列出人机象棋房间；`status` 为 `playing` 或 `waiting` | `src/server/app.ts`、`src/server/rooms.ts` 的 `list` |
| `POST /api/rooms` | 是 | 体 `{game:"chess"|"poker", mode?:"online"|"ai"}`；象棋必须带 `mode`；德州一律按 `online`；成功 201 `{roomId}`；已在其他房间时 409 `ALREADY_IN_ROOM` | `src/server/app.ts`、`src/server/rooms.ts` 的 `create` |
| `POST /api/rooms/:roomId/join` | 是 | 已是成员时直接返回；人机房间 403；房间满 409 `ROOM_FULL`（象棋联机 2 人、德州 9 座且电脑占座计入）；返回 `{roomId}` | `src/server/rooms.ts` 的 `join`、`capacity`、`playerCount` |
| `POST /api/rooms/:roomId/leave` | 是 | 返回 204；象棋对局中离开按离开方判负（原因 `left`）；德州手牌进行中离开按弃牌处理；最后一名成员离开时房间关闭；房主离开后由剩余成员中第一个成为房主 | `src/server/rooms.ts` 的 `leave`、`src/server/poker-room.ts` 的 `onMemberLeaving` |
| `GET /api/rooms/:roomId/state` | 是（且须为成员，否则 403） | 返回房间视图 `{roomId, game, mode, version, host, members:[{username, connected}], chess?|poker?}`，同时刷新该成员的在线时间 | `src/server/app.ts` 的 `roomView`、`src/server/rooms.ts` 的 `touch` |

- 一个用户同一时间只能在一个房间中（`userRoom` 映射）。房间号为 10 位 `[0-9a-z]` 随机串。（出处：`src/server/rooms.ts`）

### 6.4 对局操作

以下接口都需登录且为房间成员，成功时返回最新的房间视图；规则不允许的操作返回 422 `ILLEGAL_ACTION`，`message` 为中文原因。（出处：`src/server/app.ts` 的 `roomAction`）

| 方法与路径 | 体 | 说明 | 出处 |
|---|---|---|---|
| `POST .../chess/start` | `{}` | 联机：标记本人就绪，两名成员都就绪即开局（红黑随机分配）；人机：对局未在进行时重新开一局（玩家执红；创建人机房间时已自动开局） | `src/server/rooms.ts` 的 `chessStart`、`startChess` |
| `POST .../chess/move` | `{from:{x,y}, to:{x,y}}`（x 0～8，y 0～9） | 走子；会清除待回应的提和 | `src/server/rooms.ts` 的 `chessMove` |
| `POST .../chess/resign` | `{}` | 认输 | `src/server/rooms.ts` 的 `chessResign` |
| `POST .../chess/draw-offer` | `{}` | 提和；人机对局不可提和；同时只能有一个待回应的提和 | `src/server/rooms.ts` 的 `chessDrawOffer` |
| `POST .../chess/draw-response` | `{accept:boolean}` | 回应对方的提和，同意即和棋（原因 `agreed-draw`） | `src/server/rooms.ts` 的 `chessDrawResponse` |
| `POST .../poker/action` | `{type:"fold"|"check"|"call"|"raise"|"allin", amount?}` | `raise` 必须带 `amount`（整数，0～100000，表示“加注到”的本轮总额） | `src/server/app.ts`、`src/server/games/poker/table.ts` 的 `act` |
| `POST .../poker/bots` | `{seat?:0～8}` | 在指定或第一个空座加入电脑玩家，名称“电脑 N” | `src/server/poker-room.ts` 的 `addBot` |
| `DELETE .../poker/bots/:seat` | `{}` | 移除电脑玩家；该电脑在进行中的手牌里时，打完这一手再离座 | `src/server/poker-room.ts` 的 `removeBot` |

- 任何房间成员都可以加入或移除电脑玩家（不限房主）。（出处：`src/server/app.ts`）

### 6.5 测试造数入口

只在设置了 `AIDH_SECRET_TEST_HOOKS_TOKEN` 时注册；请求头 `X-Test-Hooks-Token` 与之不一致（常量时间比较）时返回 404 `NOT_FOUND`。不要求登录。（出处：`src/server/app.ts`）

| 方法与路径 | 体 | 说明 |
|---|---|---|
| `POST /api/test/rooms/:roomId/chess/position` | `{pieces:[{x,y,color,type,revealed}], turn}` | 只能在对局进行中设置；每方恰好一个将帅且正面朝上；暗子必须位于本方开局位置；坐标不可重复；会清空走子记录、被吃子与提和 |
| `POST /api/test/rooms/:roomId/poker/next-hand` | `{deck?:[牌], buttonSeat?}` | 指定下一手牌堆的前若干张（其余随机）与庄位；庄位须为被占用的座位 |

## 7. 数据模型

### 7.1 数据库（PostgreSQL）

表在启动时由 `migrate` 以 `CREATE ... IF NOT EXISTS` 幂等创建，没有迁移框架；建表前先 `CREATE SCHEMA IF NOT EXISTS <schema>`。（出处：`src/server/db.ts`）

| 表 | 字段 | 约束与索引 |
|---|---|---|
| `users` | `id bigserial`、`username text`、`password_hash text`、`chess_rating integer 默认 1000`、`chess_wins`/`chess_losses`/`chess_draws integer 默认 0`、`poker_balance bigint 默认 1000`、`created_at timestamptz` | 主键 `id`；唯一索引 `users_username_key (username)`（区分大小写）；`CHECK (chess_rating >= 0)`；排行榜索引 `users_leaderboard_idx (chess_rating DESC, username COLLATE "C")` |
| `sessions` | `token_hash text`、`user_id bigint`、`created_at`、`expires_at timestamptz` | 主键 `token_hash`；外键 `user_id → users(id) ON DELETE CASCADE` |
| `schema_meta` | `version integer` | 首次建表时写入一行 `version = 1` |

- 口令以 scrypt 存储，格式 `scrypt$N$r$p$盐(base64)$散列(base64)`，参数 N=16384、r=8、p=1、长度 64、盐 16 字节。（出处：`src/server/auth.ts`）
- 会话令牌为 32 字节随机数的 base64url，库中只存其 SHA-256 十六进制散列。（出处：`src/server/auth.ts`、`src/server/app.ts`）
- 过期会话在查询时被忽略，代码中没有清理过期会话记录的逻辑。（出处：`src/server/app.ts` 的 `currentUser`；全仓库无删除过期会话的语句）
- 写库点：象棋结算（一个事务内对胜、负、和各方 `SELECT ... FOR UPDATE` 后更新积分与战绩，负方 `GREATEST(chess_rating - 10, 0)`）；德州结算（一个事务内对每名真人 `poker_balance = poker_balance + delta`，无下限）；两者失败时按 `withRetry` 重试，最终失败记 `error` 日志。（出处：`src/server/app.ts`）

### 7.2 进程内状态

- `RoomManager.rooms`（房间号 → 房间）、`userRoom`（用户 → 所在房间）、`listVersion`（房间列表版本）；每个房间有 `version`，任何可见变化都会递增。（出处：`src/server/rooms.ts`）
- 房间成员 `Member`：`userId`、`username`、`joinedAt`、`lastSeen`、`loggedOut`、`connected`。（出处：`src/server/rooms.ts`）
- 象棋房间状态：`status`（`waiting`/`playing`/`finished`）、`game`、按颜色的 `colors`（用户 id 或 `'ai'`）与开局时记下的 `names`、`ready`、`drawOffer`、`result`（含 `settled` 与 `ratingChanges`）。（出处：`src/server/rooms.ts`）
- 德州房间状态：9 个座位的 `table`（真人或电脑）、当前手牌 `hand`、电脑计数、结算标记、真人座位的账户余额缓存 `balances`、`idle`、`done`；电脑玩家的盈亏只记在其座位的 `botBalance`，不写库，房间关闭后不保留。（出处：`src/server/poker-room.ts`、`src/server/games/poker/table.ts`）

## 8. 业务规则（代码中的实现）

### 8.1 中国象棋盲棋

- 坐标：x 0～8、y 0～9，红方在 y 0～4 一侧，黑方在 y 5～9 一侧；棋盘以长度 90 的数组存储（`idx = y*9 + x`）。（出处：`src/server/games/chess/engine.ts`）
- 开局：每方 16 个标准开局位置中，将帅正面朝上留在原位，其余 15 枚棋子的类型只在本方内随机打乱（Fisher–Yates，`crypto.randomInt`）后背面朝上放回本方 15 个开局位置。（出处：`engine.ts` 的 `newBoard`、`originType`）
- 走法类型：暗子按所在位置在标准开局中的棋子类型（`originType`）走，明子按真实类型走。暗子按象走时不能过河、按士走时不能出九宫；明子象与明子士不受河界与九宫限制（象仍受象眼、士仍斜走一格）；将帅只在九宫内走；马受蹩马腿限制；炮隔一子吃子；兵卒未过河只能前进一格，过河后可横走。（出处：`engine.ts` 的 `movementType`、`pseudoMoves`）
- 走子后暗子立即翻开；被吃掉的棋子（含暗子）以真实类型记入 `captured`。（出处：`engine.ts` 的 `makeMove`）
- 合法步须不让己方被将军、且将帅不照面。（出处：`engine.ts` 的 `inCheck`、`kingsFacing`、`legalMovesFrom`）
- 终局：对方无合法步时，若最后一步将军为将死（`checkmate`），否则为困毙（`stalemate`），走子方胜；同一局面（含轮到哪方、明暗状态与明子身份）第三次出现时，若区间内只有一方每步都在将军则该方负（`perpetual-check`），否则和棋（`repetition`）；另有认输 `resign`、离开房间 `left`、双方同意和棋 `agreed-draw`。（出处：`engine.ts` 的 `makeMove`、`positionKey`，`src/server/rooms.ts`）
- 结算：结束时向数据库结算胜负（人机对局只结算真人一方，电脑不计）；结算完成前视图中 `result.settled` 为 false。（出处：`src/server/rooms.ts` 的 `finishChess`、`src/server/app.ts`）
- 电脑对手：单一难度；在全部合法步中按“吃子（10 + 子力，暗子按 3 计）＞将军（5）＞其他（0）”打分，同分随机；只看公开信息，暗子不读真实身份。（出处：`src/server/games/chess/ai.ts`）
- 观看者视图 `chessView`：棋盘中暗子只给出颜色与 `revealed:false`，`type` 为 null；返回 `players`（等待中的联机房间按成员列出，开局后按红黑列出，含 `connected` 与 `left`——对局者已离开房间时 `left` 为 true）、`myColor`、`turn`、`inCheck`、`captured`、`lastMove`、`moveCount`、`drawOffer`、`result`。（出处：`src/server/views.ts`）

### 8.2 德州扑克

- 无限注，小盲 10、大盲 20，每人每手最多投入 1000，投入达到 1000 即视为全下；不抽水。（出处：`src/server/games/poker/table.ts`）
- 开手：座位上至少 2 名参与者时自动开新手；参与者为电脑玩家和处于连接状态的真人（断线的真人不发牌）；上一手结束后须已结算并展示 3 秒。首手庄位随机，之后顺时针轮转；两人时庄位下小盲。（出处：`src/server/poker-room.ts` 的 `maybeStart`、`participants`，`table.ts` 的 `startHand`）
- 行动：弃牌、过牌、跟注、加注（最小加注额为当前注加上一次加注幅度，开轮最小为大盲；不足一次完整加注的全下不重新开放加注）、全下；四轮下注，只剩一人未弃牌时直接结束，可行动者不超过一人时自动发完公共牌。（出处：`table.ts` 的 `options`、`act`、`raiseTo`、`maybeAdvance`）
- 分池：只在有未弃牌者全下的投入层级拆分主池与边池；摊牌按牌型比大小，平分时余数从庄位左侧起顺时针分配；每手的 `deltas` 为每人赢得额减投入额。（出处：`table.ts` 的 `computePots`、`finish`）
- 结算：每手结束后真人的 `delta` 写入账户 `poker_balance`（可为负、无下限）；余额为零或负数不影响入座与发牌。（出处：`src/server/poker-room.ts` 的 `onComplete`、`src/server/app.ts`）
- 手牌中离开房间：按弃牌处理（已投入照扣）；最后一名真人离开而手牌仍有电脑参与时，立即按电脑决策把这一手打完并结算，打不完时真人按已投入额扣除。（出处：`src/server/poker-room.ts` 的 `onMemberLeaving`、`finishAbandonedHand`）
- 电脑玩家：只看自己的底牌与公共牌；翻牌前对子或两张都不小于 10 为强牌，翻牌后成牌达到两对及以上为强牌；强牌时每条街至多按最小额加注一次，否则能过牌就过牌，跟注额不超过本手剩余可投入额 10% 时跟注，否则弃牌。（出处：`src/server/games/poker/bot.ts`）
- 观看者视图：其他玩家的底牌只在该手摊牌后给出，本人底牌只给本人；牌桌回到等待状态（无手牌，或上一手已结束且无法开新手）时 `phase` 为 `waiting`，不再给出上一手的公共牌、底池与投入，上一手结果保留在 `lastHand`；字段还有 `handNumber`、盲注、`handCap`、`buttonSeat`、`toActSeat`、`seats`（含 `balance`、`connected`、`inHand`、`folded`、`allIn`、投入额）、`mySeat`、`myOptions`、`myRemainingThisHand`。（出处：`src/server/poker-room.ts` 的 `view`）

### 8.3 断线与退出登录

- 断线（10 秒无访问）或退出登录不会使用户离开房间；对局保留，用户重新登录后 `currentRoomId` 指回原房间，登录页据此直接进入该房间。（出处：`src/server/rooms.ts` 的 `scanPresence`、`markLoggedOut`，`src/server/app.ts`，`src/web/pages/Auth.tsx`）
- 代码中没有走子或行动的时限。（出处：`src/server/rooms.ts`、`src/server/poker-room.ts` 中仅有电脑延时与展示延时的计时器）

## 9. 浏览器界面

- 页面：`/` 大厅（房间列表、创建房间对话框、排行榜；已登录时显示本人象棋积分、德州筹码余额与胜/负/和/总场数）；`/login`、`/register`；`/rooms/:id` 房间页（成员列表、离开房间、象棋棋盘或德州牌桌）。（出处：`src/web/main.tsx`、`src/web/pages/Lobby.tsx`、`src/web/pages/Room.tsx`）
- 未登录时点击创建或加入房间跳转到登录页并提示；房间接口返回 401 时跳转登录页；注册成功后跳转登录页并提示“注册成功，请登录”。（出处：`src/web/pages/Lobby.tsx`、`src/web/pages/Room.tsx`、`src/web/pages/Auth.tsx`）
- 象棋对局中离开房间与认输前弹出浏览器确认框；执黑方的棋盘上下翻转显示。（出处：`src/web/pages/Room.tsx`、`src/web/pages/Chess.tsx`）
- 象棋玩家栏状态标签：对局者已离开房间显示“已离开”，仍在房间但未连接显示“已断线”。德州座位：真人未在本手中、处于连接状态、牌局进行中时显示“下一手加入”，断线的真人不显示。（出处：`src/web/seat-status.ts`、`src/web/pages/Chess.tsx`、`src/web/pages/Poker.tsx`）
- 负数筹码以带负号的千分位整数显示并加 `neg` 样式。（出处：`src/web/api.ts` 的 `fmtInt`、`src/web/pages/Lobby.tsx`、`src/web/pages/Poker.tsx`）
- 界面文字为简体中文，页面 `lang="zh-CN"`。（出处：`src/web/index.html`）

## 10. 测试

| 层 | 位置 | 运行条件 | 出处 |
|---|---|---|---|
| 单元 | `tests/unit/`：`chess-engine`、`chess-ai`、`poker-cards`、`poker-table`、`seat-status` | 无外部依赖 | `vitest.unit.config.ts` |
| 集成 | `tests/integration/`：`auth`、`chess-rooms`、`poker-rooms`、`presence`、`display-state` | 真实 PostgreSQL（`AIDH_DEP_POSTGRES_*`）；每个服务实例在进程内以端口 0 启动，使用独立 schema `it_<运行编号>_<进程号>_<随机>`，结束时 `DROP SCHEMA ... CASCADE`；电脑延时调短为 20 ms、德州结果展示 300 ms；测试造数口令为测试内固定值 | `tests/integration/helpers.ts` |
| 端到端 | `tests/e2e/`：`accounts-lobby`、`chess`、`poker`（共用 `fixtures.ts`） | 已部署的服务（`AIDH_SERVICE_DEONGAME_URL`）、`AIDH_SECRET_TEST_HOOKS_TOKEN`、`AIDH_DEP_POSTGRES_*`；Chromium，视口 1366×900，4 个 worker，单个用例超时 120 秒；用例自己注册用户，结束时直接在库中删除自己创建的用户，个别用例直接改自己用户的 `poker_balance` 造数 | `playwright.config.ts`、`tests/e2e/fixtures.ts`、`tests/e2e/poker.spec.ts` |

## 11. 约定

- 日志：Fastify 内置 pino，JSON 单行，`level` 输出为文字标签（`info`/`warn`/`error`/`fatal`），消息字段 `msg`；请求日志只记方法、路由模板与状态码，不记请求体、Cookie 与令牌；结算写库重试记 `warn`，最终失败与未处理异常记 `error`。平台错误日志规则按 `level` 为 `error`/`fatal` 告警，`warn` 10 分钟内 20 条以上告警。（出处：`src/server/app.ts`、`src/server/main.ts`、`docs/deployment.json` 的 `errorLogRules`）
- 暗子身份与他人底牌只在服务端，视图按观看者投影后才返回给浏览器。（出处：`src/server/views.ts`、`src/server/poker-room.ts` 的 `view`）
- 用户可见的错误信息为中文，由服务端 `message` 给出，前端直接显示。（出处：`src/server/rooms.ts`、`src/server/app.ts`、`src/web/pages/Room.tsx`）
- 规则函数接受可注入的随机函数参数（缺省 `crypto.randomInt`），供测试固定随机性。（出处：`engine.ts` 的 `newBoard`、`ai.ts` 的 `chooseMove`、`cards.ts` 的 `shuffledDeck`、`table.ts` 的 `startHand`）
- 服务端源码中的注释以 `TD-xx`、`FR-xxx`、`H-x` 编号引用本交付技术方案与规格的条目。（出处：`src/server/*.ts`）
