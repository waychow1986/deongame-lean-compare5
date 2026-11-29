# DeonGame 对战游戏大厅（V1）技术方案

> 依据：已确认的意图（版本 2，含 G1 问答 Q1～Q5、R1～R6）、规格 `spec.md`（FR-001～FR-075、AC-1～AC-20、H-1～H-20）、项目宪章。`g2Decisions` 没有已决定事项，有一条第 1 轮退回意见（规格）：FR-017 按 Q4 改正、I1～I6 都不纳入；规格已据此修订（FR-017 现为“还有断线保留中的真人用户时房间保留”，与本方案原有的房间生命周期一致，不需改动）。本版另按 G2 评审对技术方案的非阻断意见，修订了两手之间增减电脑玩家的做法（TD-21），并把原“建议，未纳入，待 G2 决定”的两项改记为 G2 决定不纳入。项目还没有系统现状（`.ai-delivery/system-current.md` 不存在），仓库只有 `README.md` 与交付文档，没有任何代码、构建、测试、CI 或部署脚本，因此本方案是从零起步的完整方案，所有结构与约定都在这里首次确定。
>
> 本次产出：本文件；`docs/dependencies.json`（依赖声明与建议）；`scripts/probes/postgres.sh`（探测脚本）；`docs/deployment.json`（部署声明与错误日志识别规则）；`.ai-delivery/features/001-v1/runtime/deployment.json`（开发者命令）。

## 技术上下文（Technical Context）

### 已由文档或已确认输入写明、直接引用的事实

| 事实 | 出处 |
|---|---|
| 执行环境预装 Node 22、Playwright 与 Chromium；应用可在 Pod 内 `localhost` 启动并用 Playwright 驱动 Chromium | `runtime/agent-pod.md` |
| 部署：每个服务一个 Dockerfile 构建的镜像，非 root 正整数 UID；对外服务得到 HTTPS 地址，TLS 在网关终止后以 HTTP 转发到 `port`；部署声明没有给服务设置环境变量的字段，服务只得到 `AIDH_SERVICE_*`、依赖的 `AIDH_DEP_*` 与项目机密 | `runtime/candidate.md`、`runtime/dependency-declaration.md` |
| 部署声明没有持久卷字段，服务容器内的文件在重新部署后不保留 → 账号数据必须放在外部依赖中 | `runtime/candidate.md` |
| 平台探测环境只有 `bash`、`timeout`、`grep`、`sed`、`head`、`curl`、`jq`、`openssl`、`python3`、`node`，没有 `psql` → 探测脚本自带最小 PostgreSQL 线协议实现 | `runtime/catalog-facts.md` |
| 应用机密按环境注入为 `AIDH_SECRET_{NAME}`，dev 与 test 值分开提供；独立测试与 `functionalTests` 同样得到 test 值 | `runtime/dependency-declaration.md`、`runtime/catalog-facts.md`、`runtime/independent-test.md` |
| PostgreSQL 官方镜像支持以任意非 root 用户运行（`--user`），此时数据目录需可写；挂载点属主不是该用户时，把 `PGDATA` 设为挂载点下的子目录 | Docker Hub `postgres` 镜像说明 “Arbitrary --user Notes” 与 “PGDATA” 两节；`runtime/dependency-declaration.md`（持久存储一条） |
| PostgreSQL 14 起默认 `password_encryption=scram-sha-256`，官方镜像设置 `POSTGRES_PASSWORD` 时对远程连接使用 `scram-sha-256`；托管或客户实例可能用 md5 并要求 TLS | PostgreSQL 16 文档 20.5 “Password Authentication”；Docker Hub `postgres` 说明 `POSTGRES_HOST_AUTH_METHOD` |
| Node.js `crypto.scrypt`、`crypto.randomInt`、`crypto.randomBytes`、`crypto.timingSafeEqual` 可用于口令散列、无偏随机数与令牌 | Node.js 22 文档 `crypto` 模块 |
| `pg`（node-postgres 8.x）支持连接参数 `ssl`、`options`（可传 `-c search_path=...`） | node-postgres 文档 “Client / Pool config” |
| Fastify 5 自带 pino 日志，可用 `formatters.level` 把级别输出为文字标签 | Fastify 文档 “Logging”、pino 文档 `formatters.level` |

### 不确定项（会改变决定的技术事实）与结论

| 编号 | 不确定项 | 为什么会改变决定 | 结论 | 证据 |
|---|---|---|---|---|
| U-1 | 执行环境预装的 Playwright 浏览器（`PLAYWRIGHT_BROWSERS_PATH`）对应哪个 `@playwright/test` 版本；平台文档只写“预装 Playwright 与 Chromium”，没写版本 | 决定项目锁定的 `@playwright/test` 版本：版本与预装浏览器不一致时，`functionalTests` 找不到浏览器而失败 | 本会话执行环境 `PLAYWRIGHT_BROWSERS_PATH=/ms-playwright`，其中是 `chromium-1255`；`@playwright/test@1.65.1` 要求的正是 chromium 修订号 1255，并能直接启动。锁定 `@playwright/test` 为精确版本 `1.65.1`（TD-15）。本会话的 Node 版本（26）与 `agent-pod.md` 所写（22）不同，编码所在 Pod 的浏览器修订号可能不同，作为待验证假设 H-T1 带后备做法 | 实验 E-1 |
| U-2 | Chromium 是否在 `http://localhost` 上接受并回传带 `Secure` 属性的 Cookie（Chromium 的行为说明散见于发布记录，没有正式文档） | 决定会话 Cookie 是否可以始终带 `Secure`：不行就要按请求是否为 HTTPS 分支设置，并依赖网关是否传 `X-Forwarded-Proto`（平台文档未写） | 接受并回传。会话 Cookie 始终设置 `Secure`，不依赖网关转发头（TD-06） | 实验 E-2 |

没有列为不确定项的：网关是否支持 WebSocket（平台文档未写）——本方案按需求选择定时轮询（TD-05），答案不改变决定；探测脚本能否连通——按规则由平台运行探测验证，本步骤只做了语法检查与“连接被拒”分支的运行（见快速验证指南 E-3）。

## 治理与技术约束

| 约束 | 出处 | 设计响应 |
|---|---|---|
| 保持已批准的业务意图与范围；优先最简单架构 | 宪章·产品与架构 | 单个服务、单实例、单个数据库；房间与对局放在进程内存；实时同步用轮询；不引入消息队列、缓存服务、迁移框架 |
| 记录重大决策与例外 | 宪章·产品与架构 | 技术决策表 TD-01～TD-20；已知限制见“SLO、限制……” |
| 凭据保留在服务端；最小权限；不记录 secret 或客户内容 | 宪章·安全与隐私 | 口令只存 scrypt 散列；会话令牌只存 SHA-256；日志不写请求体、口令、令牌、Cookie、暗子身份与底牌；数据库凭据只经 `AIDH_DEP_POSTGRES_*` 注入 |
| 验证输入 | 宪章·安全与隐私 | 所有 `/api` 请求体按 JSON Schema 校验（Fastify 内置），不合格返回 `VALIDATION_FAILED` |
| 每项用户可见能力有可独立执行的验收场景；外部集成用真实测试服务，不以 Mock 代替 | 宪章·测试与质量 | 集成测试与端到端测试连接真实 PostgreSQL（dev / test 实例，`realInstance` 均为 true）；不做数据库 Mock |
| 隐藏信息不发到浏览器 | 规格 FR-023、FR-054、AC-17（来源 R3） | 服务端按“观看者”投影状态（TD-08），接口响应中没有暗子身份、他人底牌与牌堆 |
| 账号、积分、余额、战绩在退出与重新登录后不变 | FR-003、FR-041、AC-12、AC-15 | 存 PostgreSQL（TD-03） |
| 不修改平台路径；依赖只经声明注入 | `repository-layout.md`、`runtime/dependency-declaration.md` | 只新增本方案列出的文件；代码只读 `AIDH_DEP_POSTGRES_*`、`AIDH_SECRET_TEST_HOOKS_TOKEN` |

## 架构概览（Architecture）

```
浏览器（React 单页应用）
   │  HTTPS（平台网关终止 TLS）
   ▼
deongame 服务（Node.js 22 + TypeScript，Fastify 5，单进程、单实例，端口 8080）
   ├─ 静态文件：构建好的单页应用（/、/login、/register、/rooms/:id 均返回 index.html）
   ├─ /api/auth/*、/api/me、/api/leaderboard          账号与积分（读写 PostgreSQL）
   ├─ /api/rooms、/api/rooms/:id/*                    大厅、房间与对局操作；房间状态按观看者投影
   ├─ /api/test/*                                     测试造数入口（仅设置了 TEST_HOOKS_TOKEN 时存在）
   ├─ 房间管理（内存）：房间、成员、在线状态、对局状态
   ├─ 规则引擎：盲棋（走法、将军、终局、重复局面）、德州扑克（下注轮、边池、比牌）
   ├─ 电脑对手：象棋电脑（执黑）、德州电脑玩家
   └─ /healthz
   │  TCP（可选 TLS）
   ▼
PostgreSQL（依赖 postgres）：users、sessions 两张表
```

- 浏览器每 1 秒轮询所在房间的状态、每 2 秒轮询大厅列表（TD-05），不需要手动刷新即可看到对方的走棋与行动（AC-9、FR-012、FR-032、FR-062）。
- 对局规则与随机数只在服务端执行；浏览器只提交意图（走哪一步、下注多少），服务端判定合法性（AC-6、FR-024、FR-055）。
- 积分、战绩与余额在对局 / 一手牌结束时以一个数据库事务写入（TD-13）。

## 技术决策与替代方案

| 决策 ID | 选择 | 理由 | 已考虑替代方案 | 证据 | 来源 |
|---|---|---|---|---|---|
| TD-01 | 一个服务 `deongame`：Node.js 22 + TypeScript（严格模式），HTTP 框架 Fastify 5，同时提供单页应用静态文件与 `/api` 接口；单进程、单实例 | 范围内只有一个浏览器产品与一组接口，没有独立扩缩容或独立发布的需要；同源部署省去跨域与第二个对外地址；执行环境预装 Node 22，镜像与编码自测一致 | 前后端分两个服务（多一个对外地址与跨域配置，无收益）；Java / .NET（同样可行，但前端也要 TypeScript，单语言更简单） | `runtime/agent-pod.md`；`runtime/candidate.md`；宪章·产品与架构 | 范围 1～7 |
| TD-02 | 前端：React 19 + Vite 构建的单页应用，React Router 管理 `/login`、`/register`、`/`（大厅）、`/rooms/:id`；样式用普通 CSS，棋盘与牌桌用 HTML 元素（按钮网格）绘制，不用 Canvas | 大厅、房间、棋盘、牌桌是多视图交互界面，用成熟组件框架最直接；棋盘点位做成按钮，键盘与无障碍名称可用，独立测试按角色与名称定位（见可测性约定） | 原生 DOM 脚本（状态多、易错）；Canvas 棋盘（无障碍名称难以提供，测试无法按名称定位） | 规格“观感检查点”LF-001～LF-009 | FR-010～FR-062、LF-* |
| TD-03 | 账号数据存 PostgreSQL（依赖 `postgres`，推荐平台容器 `postgres:16-bookworm`，非 root UID/GID 999，`PGDATA` 设为挂载点下子目录）；访问库用 `pg` 连接池（最多 10 个连接） | 积分、余额、战绩必须跨退出、重新登录与重新部署保留，而服务容器没有持久卷；关系库的唯一索引直接保证用户名唯一，事务保证结算原子性 | 服务内 SQLite 文件（部署声明没有持久卷，重新部署丢数据）；云托管数据库（可行，但比容器多一份 IaC，客户可在依赖任务中改选客户提供） | `runtime/candidate.md`；Docker Hub `postgres` 说明；`runtime/dependency-declaration.md` | FR-001、FR-003、FR-004、FR-041、FR-059、AC-12、AC-14、AC-15 |
| TD-04 | 房间、成员、在线状态与进行中的对局只放进程内存；服务重启后房间与未结束的对局消失，未结算的一手牌作废（所有人余额不变） | 规格只要求账号数据持久（FR-003、FR-041）与“断线”后对局保留（FR-073，指玩家侧断线）；单实例下内存是最简单的做法；结算只在对局 / 一手结束时发生，作废的一手不会破坏“筹码变化之和为零” | 把对局状态写库以便重启后恢复（需求没提出，代价是每步一次写库与恢复逻辑）；Redis（多一个依赖） | 规格 FR-073、FR-059；宪章·产品与架构 | FR-010～FR-017、FR-073 |
| TD-05 | 实时同步用定时轮询：房间页每 1 秒 `GET /api/rooms/{id}/state`，大厅每 2 秒 `GET /api/rooms` 与 `GET /api/me`；状态带 `version`（每次变化加 1），客户端传 `?since=` 未变化时服务端返回 `204` | 需求只要求“不需要手动刷新页面”（AC-9、FR-012、FR-032、FR-062），没有时延要求；轮询不依赖网关是否支持长连接，实现与测试都最简单；1 秒对回合制对局足够 | WebSocket 推送（平台文档未写网关是否支持升级，且需要断线重连、补发）；SSE（网关可能缓冲） | 规格“产品质量要求”（无时延要求）；`runtime/candidate.md` | AC-9、FR-012、FR-032、FR-062 |
| TD-06 | 会话：登录成功后生成 32 字节随机令牌，Cookie `sid`（`HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`）；库中只存令牌的 SHA-256；会话 30 天过期；退出时删除会话行 | 凭据留在服务端（宪章）；`Secure` 在 HTTPS 测试环境与 `http://localhost` 上都可用，无需分支；`SameSite=Lax` 加“写操作只接受 `application/json`”阻止跨站提交 | JWT（无法在退出时作废，需额外黑名单）；只在 HTTPS 时加 `Secure`（依赖网关转发头，平台未写明） | 实验 E-2；宪章·安全与隐私 | FR-002、FR-003、FR-005、AC-15 |
| TD-07 | 口令用 Node `crypto.scrypt`（N=16384, r=8, p=1, 64 字节，16 字节随机盐）散列，存为 `scrypt$N$r$p$盐$散列`（Base64）；比较用 `timingSafeEqual`；用户名不存在时也计算一次散列再返回同一错误 | 宪章要求凭据安全；标准库自带，无需原生依赖；同一错误与同等耗时满足 H-2“不透露用户名是否存在” | bcrypt / argon2 原生包（需要编译，镜像更复杂） | Node.js 文档 `crypto.scrypt`；规格 H-2 | FR-001、FR-002、H-1、H-2 |
| TD-08 | 隐藏信息只在服务端：每个对局的完整状态（暗子身份、牌堆、所有底牌）只存在内存中的“权威状态”；接口按请求者生成“观看者视图”：暗子只给颜色与位置（不给类型），他人底牌在摊牌亮牌前为 `null`，牌堆从不输出；电脑对手与电脑玩家只读取与真人相同的视图 | R3 / AC-17 要求开发者工具也看不到；在投影这一层集中处理，所有接口与电脑决策共用一处，便于测试断言 | 发送完整状态由前端隐藏（违反 AC-17）；加密下发（仍在浏览器内可解） | 规格 FR-023、FR-033、FR-054、FR-066 | AC-4、AC-17、FR-023、FR-054 |
| TD-09 | 规则引擎自写（服务端 TypeScript 模块，不依赖第三方库）：盲棋走法、将军、将帅照面、困毙、将死、重复局面与长将；德州的下注轮、最小加注、每手 1000 投入上限、主池与边池、7 选 5 比牌（21 种组合逐一评估） | 揭棋的暗子走法、士象过河等变体没有现成库支持；德州比牌 21 组合评估足够快（每手最多 9 人）且完全可单元测试；不引入许可与版本风险 | 现成象棋库（只支持明棋，改造成本高于自写）；现成扑克比牌库（可用，但边池与投入上限仍需自写，收益小） | 规格 FR-024～FR-029、FR-055～FR-057 | AC-6～AC-8、AC-11、AC-13 |
| TD-10 | 随机性统一用 `crypto.randomInt`：象棋每局对每方 15 枚非将帅棋子做 Fisher–Yates 洗牌；联机对局随机分红黑；德州每手 52 张洗牌、首手随机定庄；电脑走子在候选中随机挑选 | AC-5 要求每局独立打乱；无偏、不可预测的随机源防止玩家推测暗子身份 | `Math.random`（可预测性较高，且没有更简单） | Node.js 文档 `crypto.randomInt`；规格 FR-022、FR-053、A8 | AC-5、FR-022、FR-030、FR-053 |
| TD-11 | 象棋电脑（一个难度）：在合法步中按“吃子价值最大（已翻开按真实身份、暗子按 3 分）→ 不吃子时优先能将军的步 → 其余随机”选择；走子在玩家走完后约 0.5 秒执行 | 只要求合法步并能下完（AC-10、R2 不补棋力）；简单贪心让对局能结束，延迟让玩家看清自己的步；只用观看者视图（不知暗子身份） | 纯随机（可能很久下不完）；搜索引擎（需求没提出棋力要求） | 规格 FR-033、R2、A9 | AC-10、FR-033 |
| TD-12 | 德州电脑玩家：确定性的简单规则——翻牌前持对子或两张都 ≥ 10 时以最小加注额加注一次，否则能过牌就过牌、跟注额 ≤ 本手剩余可投入额的 10% 则跟注、否则弃牌；翻牌后成牌为两对或以上时下注 / 加注最小额一次，否则同上；每次行动约 0.8 秒后执行 | Q3 要求“只做合法的简单决策”；确定性规则便于测试按发牌顺序预期电脑行为；延迟让真人看清行动 | 随机决策（测试无法预期）；概率模型（需求没提出） | 规格 FR-066、Q3 | AC-19、FR-065～FR-067 |
| TD-13 | 结算：象棋对局结束或德州一手结束时，在一个数据库事务中更新所有真人参与者的积分 / 战绩或余额；象棋用 `chess_rating = GREATEST(chess_rating - 10, 0)` 保证下限；德州按每人 `净输赢 = 赢得 − 投入` 增减 `poker_balance`；手牌中离开的玩家的投入在该手结束时一并结算。事务失败时重试 3 次（间隔 0.5、1、2 秒），仍失败写 `error` 日志，结果中 `settled=false` | 积分下限 0（Q1）、余额无下限（Q2、R1）、筹码和为零（AC-13）需要原子写入；统一在一手结束时结算，重启作废时也不会出现只扣不加 | 每次投入即时扣余额（重启时破坏和为零）；离开时立即扣（同上） | 规格 FR-040、FR-059、FR-072 | AC-12、AC-13、AC-14、AC-20 |
| TD-14 | 建表方式：服务启动时执行幂等 DDL（`CREATE TABLE IF NOT EXISTS`、`CREATE UNIQUE INDEX IF NOT EXISTS`），并写 `schema_meta(version)`，当前版本 1；不引入迁移框架 | 单实例、两张表；以后改结构时按 `schema_meta.version` 递增追加幂等语句即可 | Flyway / node-pg-migrate（单实例两张表不需要） | 宪章·产品与架构；本方案“领域与数据模型” | FR-001、FR-004 |
| TD-15 | 测试工具：单元与集成测试用 Vitest；端到端测试用 `@playwright/test`，**锁定精确版本 1.65.1**（与执行环境预装的 chromium-1255 匹配），不在命令中下载浏览器 | Vitest 与 TypeScript / Vite 同栈；Playwright 已预装，版本不匹配会找不到浏览器 | Jest（需要额外 TS 转换配置）；`playwright install`（网关环境不一定能下载，且 `/ms-playwright` 可能不可写） | 实验 E-1；`runtime/agent-pod.md` | 全部 AC 的验证 |
| TD-16 | 日志：Fastify / pino 输出单行 JSON 到标准输出，级别以文字输出（`"level":"info"|"warn"|"error"|"fatal"`），消息字段 `msg`；请求日志只记方法、路由模板、状态码、耗时、`userId`，不记请求体、Cookie、查询串中的值；未捕获异常与结算失败记 `error` | 平台按 `errorLogRules` 逐字比较字段取值，文字级别比数字更明确；宪章禁止记录 secret 与客户内容 | pino 默认数字级别（规则可写，但可读性差） | `runtime/candidate.md`（运维声明）；Fastify / pino 文档 | 宪章·安全与隐私；部署要求 |
| TD-17 | 在线与断线判定：用户在所在房间的最后一次状态请求距今超过 10 秒即视为断线（`connected=false`）；退出登录时立即标为断线（H-18）；断线不移出房间，成员只在主动离开时移除；服务每 2 秒扫描一次在线状态，有变化的房间 `version+1`，使其他人的轮询能看到“已断线 / 已恢复” | 轮询方案下“最近一次请求时间”是唯一可靠的在线信号；10 秒容忍 1 秒轮询的偶发失败；规格要求断线保留对局与座位（FR-073、FR-075） | 心跳专用接口（与状态轮询重复） | 规格 FR-073～FR-075、H-17、H-18 | AC-20、FR-073～FR-075 |
| TD-18 | 测试造数入口：`/api/test/*`（指定象棋局面、指定下一手的发牌顺序与庄位），**只有在环境中存在 `AIDH_SECRET_TEST_HOOKS_TOKEN` 时注册路由**，且请求头 `X-Test-Hooks-Token` 必须与之相等（`timingSafeEqual`）；正式运行环境不提供该机密，路由不存在（404） | 将死、困毙、长将、翻开后的士象过河、德州平分底池与边池依赖随机局面，靠随机对弈无法在测试中稳定出现（AC-8、AC-11、AC-13）；部署声明不能给服务设环境变量，应用机密是唯一能按环境区分开关的注入方式 | 固定随机种子（仍要搜索出需要的局面，脆弱）；按构建标志编译出测试版镜像（平台只构建一个镜像） | `runtime/candidate.md`；`runtime/dependency-declaration.md`（应用机密） | AC-8、AC-11、AC-13、AC-19 |
| TD-19 | 镜像：多阶段 Dockerfile，构建阶段 `node:22-bookworm-slim` 执行 `npm ci` 与构建，运行阶段 `node:22-bookworm-slim` 只装生产依赖，`USER 1000`（镜像自带的 `node` 用户），`EXPOSE 8080`，启动 `node dist/server/main.js` | 平台要求正整数非 root UID；与执行环境 Node 22 一致 | Alpine（与 Pod 的 glibc 不一致，无收益） | `runtime/candidate.md` | 部署要求 |
| TD-20 | 健康检查 `GET /healthz`：进程正常且数据库 `SELECT 1` 成功返回 200 `{"status":"ok"}`，数据库不可用返回 503 `{"status":"db-unavailable"}` | 数据库不可用时应用无法登录，部署应判为不健康，问题尽早暴露 | 只看进程存活（数据库配置错误时部署仍“健康”） | `runtime/candidate.md` | 部署要求 |
| TD-21 | 增减电脑玩家的请求随时接受、在两手之间生效：没有手牌进行中（`waiting`、`hand-complete`）时立即生效；手牌进行中时，加入的电脑玩家立即占用空座位但本手不发牌（`inHand=false`），从下一手开始参与；移出请求把该电脑标为 `leavingAfterHand=true`，它照常打完本手（未弃牌时继续按 TD-12 行动），在本手结算之后、下一手开始之前离座。移出处于 `inHand=false` 的电脑（含本手中刚加入的）立即生效 | FR-065 要求真人能在两手之间增减电脑；G2 评审指出只在约 3 秒的手间展示内可操作很难用。按此做法，任何时刻提交的请求都在两手之间才改变牌局参与者，不改变进行中一手的规则与结算（AC-13、AC-19），也不需要延长手间展示或增加“开始下一手”的操作 | 只在 `waiting` / `hand-complete` 接受、手牌中拒绝（原做法，3 秒内难操作）；延长手间展示到例如 15 秒（拖慢所有真人牌局，仍有时限）；每手结束后停在 `hand-complete` 由真人点“开始下一手”（增加规格没有的操作，多人桌谁来点也需另定） | 规格 FR-065、H-15；G2 评审意见（S7，非阻断） | FR-065、AC-19 |

## 技术先后依赖

- 数据库建表（TD-14）必须先于账号接口、积分与余额结算，因为它们读写 `users`、`sessions`。
- 会话与 `GET /api/me`（TD-06）必须先于房间接口与前端路由守卫，因为房间接口用会话识别用户，前端据 `/api/me` 判断是否登录、是否回到原房间（FR-005、FR-073）。
- 盲棋规则引擎（走法、将军、终局）必须先于象棋电脑（TD-11）与 `/chess/move`，因为电脑只从引擎给出的合法步中选择，接口用引擎判定合法性。
- 德州规则引擎（下注轮、边池、比牌）必须先于德州电脑玩家（TD-12）与 `/poker/action`，原因同上。
- “观看者视图”的字段契约（本文件“Interface 与契约”）必须先于前端房间页面，因为前端只渲染视图字段。
- 测试造数入口（TD-18）必须先于依赖它的端到端用例（指定局面的将死、困毙、长将、士象过河，指定发牌的平分与边池），因为这些用例通过它构造状态。
- `@playwright/test` 的版本必须与执行环境预装浏览器的修订号一致之后，端到端用例才能运行（TD-15、H-T1）。

## 领域与数据模型

### 持久化（PostgreSQL，应用默认 schema `public`）

**`users`**

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `id` | `bigserial` | 主键 | |
| `username` | `text` | 非空，唯一索引 `users_username_key`（区分大小写，PostgreSQL 默认比较即区分） | 2～20 个字符，只含汉字（Unicode `Script=Han`）、英文字母、数字、下划线（H-1） |
| `password_hash` | `text` | 非空 | `scrypt$N$r$p$盐$散列`（TD-07） |
| `chess_rating` | `integer` | 非空，默认 1000，`CHECK (chess_rating >= 0)` | 象棋积分（FR-004、FR-040） |
| `chess_wins` / `chess_losses` / `chess_draws` | `integer` | 非空，默认 0 | 象棋战绩（FR-042）；总场数 = 三者之和，不单独存 |
| `poker_balance` | `bigint` | 非空，默认 1000，无下限 | 德州筹码余额（FR-050、FR-059） |
| `created_at` | `timestamptz` | 非空，默认 `now()` | |

另建索引 `users_leaderboard_idx (chess_rating DESC, username COLLATE "C")` 供排行榜查询。

**`sessions`**

| 字段 | 类型 | 约束 | 说明 |
|---|---|---|---|
| `token_hash` | `text` | 主键 | 会话令牌的 SHA-256（十六进制） |
| `user_id` | `bigint` | 非空，外键 → `users.id`，`ON DELETE CASCADE` | |
| `created_at` | `timestamptz` | 非空，默认 `now()` | |
| `expires_at` | `timestamptz` | 非空 | 创建后 30 天 |

**`schema_meta`**：`version integer NOT NULL`，单行，当前为 1（TD-14）。

排行榜（FR-043、H-12）：`SELECT RANK() OVER (ORDER BY chess_rating DESC) AS rank, username, chess_rating FROM users ORDER BY chess_rating DESC, username COLLATE "C" LIMIT 50`——同分同名次，同分按用户名的码点顺序排列。

### 内存中的领域对象（不持久化，TD-04）

- **房间**：`id`（10 位随机 base36 字符串）、`game`（`chess` | `poker`）、`mode`（象棋：`online` | `ai`；德州固定 `online`）、`hostUserId`、成员（真人：`userId`、`username`、加入时间、最后一次状态请求时间）、`version`、当前对局。容量：象棋联机 2、象棋人机 1（不在列表中）、德州 9 个座位（真人 + 电脑合计）。
- **用户位置索引**：`userId → roomId`，保证一个用户同时只在一个房间（FR-016）。
- **盲棋对局（权威状态）**：90 个点位上的棋子（颜色、真实类型、是否翻开）、行棋方、红黑各对应的用户（或电脑）、双方“开始”标记、提和状态、局面历史（局面键 → 出现次数与对应步序号）、每步是否将军的记录、结果。局面键 = 所有棋子的位置 + 颜色 + 明暗 + 已翻开者的类型 + 行棋方（H-10）；暗子身份不进入局面键（双方都不知道，不应影响“相同局面”）。
- **德州牌桌（权威状态）**：9 个座位（空 / 真人 / 电脑）、庄位、手数、本手参与者、牌堆、每人底牌、公共牌、每人本手与本轮投入、弃牌与全下标记、行动顺序与当前行动者、最小加注增量、本手离开者的投入记录、电脑玩家的累计结余。

### 坐标与编码约定（接口与测试共用）

- 棋盘坐标 `x` 为 0～8（从红方看由左至右），`y` 为 0～9（红方底线 `y=0`，黑方底线 `y=9`）；红方在 `y ≤ 4` 一侧为本方，河界在 `y=4` 与 `y=5` 之间；红方九宫 `x∈[3,5], y∈[0,2]`，黑方九宫 `x∈[3,5], y∈[7,9]`。
- 棋子类型：`king`（帅/将）、`advisor`（仕/士）、`elephant`（相/象）、`horse`（马）、`chariot`（车）、`cannon`（炮）、`soldier`（兵/卒）。颜色：`red`、`black`。
- 开局位置类型（暗子第一步所依据的类型，FR-024）：红方 `y=0` 行 `x=0..8` 依次为车马相仕帅仕相马车，`y=2` 的 `x=1,7` 为炮，`y=3` 的 `x=0,2,4,6,8` 为兵；黑方按 `y=9`、`y=7`、`y=6` 对称。暗子始终位于某个开局位置（翻开前从未移动），因此其开局位置类型由当前坐标唯一确定。
- 扑克牌：两字符，点数 `2`～`9`、`T`、`J`、`Q`、`K`、`A` + 花色 `s` `h` `d` `c`，例如 `As`、`Td`。牌型：`straight-flush`、`four-of-a-kind`、`full-house`、`flush`、`straight`、`three-of-a-kind`、`two-pair`、`one-pair`、`high-card`。
- 发牌顺序（造数入口按此解释，TD-18）：不烧牌；牌堆从前往后，先从庄位之后第一位参与者起按顺时针（座位号递增并回绕）每人发一张，发两圈；随后依次为翻牌 3 张、转牌 1 张、河牌 1 张。两人单挑时庄位下小盲并在翻牌前先行动（FR-053），发牌仍从庄位之后那一位开始。

## Component 边界与项目结构

只有一个服务、一个 npm 包（仓库根目录 `package.json`），目录一级结构：

| 目录 | 职责 |
|---|---|
| `src/server/` | 服务入口、配置读取（只读 `AIDH_DEP_POSTGRES_*`、`AIDH_SECRET_TEST_HOOKS_TOKEN`、可选 `PORT`（默认 8080）与 `DEONGAME_DB_SCHEMA`（默认 `public`，供本机与测试隔离））、HTTP 路由、会话、数据库访问、房间管理、测试造数入口 |
| `src/server/games/chess/` | 盲棋规则引擎与象棋电脑；纯函数，不访问网络与数据库，便于单元测试 |
| `src/server/games/poker/` | 德州规则引擎、比牌、电脑玩家；纯函数 |
| `src/web/` | React 单页应用（页面、组件、轮询） |
| `tests/unit/` | 规则引擎、比牌、投影（不含隐藏信息）、校验等单元测试 |
| `tests/integration/` | 在进程内启动服务、连接真实 PostgreSQL（dev 实例）的接口测试 |
| `tests/e2e/` | Playwright 端到端用例（对着本机或测试环境） |
| `scripts/probes/` | 依赖探测脚本（本方案提供，编码不改） |
| 根目录 | 部署声明引用的 `Dockerfile`，以及 npm、TypeScript、Vite、Vitest、Playwright、ESLint 的配置 |

npm 脚本（开发者命令引用）：`lint`（ESLint）、`typecheck`（`tsc --noEmit`）、`build`（Vite 构建前端 + `tsc` 编译服务端到 `dist/`）、`test:unit`、`test:integration`、`test:e2e`、`start`（`node dist/server/main.js`）。

规则引擎只在服务端；前端不复制规则（不做本地合法性预判），只把用户点选的起点与终点交给服务端，被拒绝时显示服务端返回的原因。

## 数据流、状态、并发与生命周期

- **请求处理与并发**：Node 单线程事件循环，每个房间的状态变更在一个同步代码段内完成（校验 → 变更 → `version+1`），不会交错；唯一的异步段是结算写库（TD-13）。结算期间：象棋对局已处于 `finished`，所有对局操作被拒绝；德州处于 `hand-complete`，下一手在结算提交后才开始。
- **房间生命周期**：创建（创建者自动成为成员；象棋人机房间同时开局）→ 他人加入 / 离开 → 最后一名真人成员主动离开后关闭并从列表消失（FR-017、H-6；断线成员仍算成员）。
- **象棋对局状态**：`waiting`（联机房间等待两人都“开始”）→ `playing` → `finished`；`finished` 后双方再次“开始”回到 `playing`（新局重新洗牌与分色，FR-038）；人机房间玩家点“开始”直接开新局。
- **象棋走子处理**：校验轮到该用户 → 校验起点为本方棋子 → 按“暗子用开局位置类型、明子用真实类型、翻开的士象不受九宫与河界限制”生成走法 → 排除走后本方被将军或将帅照面的步（FR-029）→ 执行；若起点为暗子则翻开；若吃掉暗子则其身份进入 `captured` 与 `lastMove.captured`（FR-027）→ 记录局面键与“此步是否将军” → 判定对方是否无合法步（被将军则 `checkmate`，否则 `stalemate`）→ 判定三次重复（FR-035：此段内一方每步都将军则该方 `perpetual-check` 判负；双方都每步将军或都不是则 `repetition` 判和）→ 人机局轮到电脑时 0.5 秒后电脑走子（同一流程）。
- **德州一手的生命周期**：`waiting`（参与者 < 2）→ `preflop` → `flop` → `turn` → `river` →（摊牌或只剩一人）`hand-complete`（结算写库，展示结果 3 秒）→ 若仍有 ≥ 2 名参与者自动开始下一手，否则回到 `waiting`。参与者 = 开始时已入座且在线的真人 + 电脑玩家（FR-075：断线者不发牌）。轮到断线玩家时一直等待（FR-070、FR-075）。
- **德州下注规则要点**：每人本手可投入额 = 1000 − 本手已投入（含盲注），与余额无关（FR-056、FR-060）；下注 / 加注目标额不得超过“本轮已投入 + 可投入额”，达到上限即全下；最小下注为大盲 20，最小加注增量为本轮上一次下注或加注的增量；不足最小加注的全下不重新开启已行动玩家的加注权（无限注通行规则）；主池与边池按各人本手投入额分层计算；零头给庄位左侧最近的赢家（H-19）。
- **离开与断线**：主动离开 → 象棋 `playing` 中判负（`left`），德州手牌中视为弃牌（投入留在底池，本手结束时结算）→ 从成员与位置索引移除。断线（TD-17）→ 保留成员与座位；重新登录后 `GET /api/me` 返回 `currentRoomId`，前端跳回房间。
- **电脑补位**（TD-21）：任一真人成员随时可以提交加入或移出电脑玩家（FR-065、H-15）。不在手牌中（`waiting` 或 `hand-complete`）时立即生效；手牌进行中时，新加入的电脑占座但本手不发牌，被移出的电脑标为 `leavingAfterHand` 并打完本手，在本手结算之后、下一手开始之前离座（离座时其结余随之清除，H-16）。下一手开始时按此后的座位计算参与者；`waiting` 中加入电脑使参与者达到 2 人时立即开始一手。

## Interface 与契约（Contract）

契约位置：本节即本次接口契约的唯一位置（编码可另生成 TypeScript 类型，但以本节为准）。所有接口在同一服务的 `/api` 下，请求与响应体均为 JSON（UTF-8）；写操作（`POST`/`DELETE`）要求 `Content-Type: application/json`（无请求体的写操作也发送 `{}`），否则 `415`。需要登录的接口凭 Cookie `sid` 识别用户。

### 错误格式与错误码

错误响应：`{"error": {"code": "<错误码>", "message": "<中文说明，可直接显示>"}}`，部分错误另带字段（见下）。

| 错误码 | HTTP | 调用方的处理 |
|---|---|---|
| `VALIDATION_FAILED` | 400 | 输入不符合格式（用户名 / 口令规则、字段缺失或类型错误）；显示 `message`，另带 `field`（出错字段名） |
| `UNAUTHENTICATED` | 401 | 未登录或会话失效；前端跳转登录页（FR-005、AC-2） |
| `INVALID_CREDENTIALS` | 401 | 登录失败，显示“用户名或密码错误”（H-2） |
| `FORBIDDEN` | 403 | 不是该房间成员却访问其状态或操作；前端回到大厅 |
| `NOT_FOUND` | 404 | 房间不存在或已关闭（FR-017）；前端提示并刷新大厅列表 |
| `USERNAME_TAKEN` | 409 | 注册时用户名已存在（FR-001） |
| `ROOM_FULL` | 409 | 房间已满（FR-014、FR-015、AC-16） |
| `ALREADY_IN_ROOM` | 409 | 已在其他房间（FR-016）；另带 `roomId`，前端提示并提供“回到房间” |
| `ILLEGAL_ACTION` | 422 | 对局中的操作被拒绝：不合法的走法、非本方回合、下注额不合规、当前阶段不允许；显示 `message`，状态不变（FR-024、FR-031、FR-055） |

### 健康检查

`GET /healthz` → `200 {"status":"ok"}` 或 `503 {"status":"db-unavailable"}`（TD-20）。

### 账号

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `POST /api/auth/register` | `{"username": string, "password": string}` | `201 {"user": UserSummary}`；不建立会话，前端转到登录页并提示注册成功 | `VALIDATION_FAILED`（`field`=`username`/`password`）、`USERNAME_TAKEN` |
| `POST /api/auth/login` | `{"username": string, "password": string}` | `200 {"user": UserSummary, "currentRoomId": string \| null}`，并 `Set-Cookie: sid=...` | `VALIDATION_FAILED`、`INVALID_CREDENTIALS` |
| `POST /api/auth/logout` | `{}` | `204`，删除会话并清除 Cookie；若在房间中，按断线处理（H-18） | 无（未登录也返回 204） |
| `GET /api/me` | — | `200 {"user": UserSummary, "currentRoomId": string \| null}` | `UNAUTHENTICATED` |
| `GET /api/leaderboard` | — | `200 {"entries": [{"rank": int, "username": string, "chessRating": int}]}`，最多 50 项（FR-043、H-12）；不需要登录（H-3） | — |

`UserSummary` = `{"id": string, "username": string, "chessRating": int, "pokerBalance": int（可为负）, "chessStats": {"wins": int, "losses": int, "draws": int, "total": int}}`。

校验：`username` 2～20 个字符（按 Unicode 码点计），只含汉字、`A-Z`、`a-z`、`0-9`、`_`；`password` 6～128 个字符（H-1；上限防止过长输入）。

### 大厅与房间

| 方法与路径 | 请求 | 成功响应 | 错误 |
|---|---|---|---|
| `GET /api/rooms` | 可选查询 `since=<int>` | `200 {"version": int, "rooms": [RoomListItem]}`；`since` 等于当前版本时 `204`。不需要登录（H-3）；不含象棋人机房间（H-6） | — |
| `POST /api/rooms` | `{"game": "chess" \| "poker", "mode": "online" \| "ai"}`（`mode` 仅象棋必填；德州忽略） | `201 {"roomId": string}`；创建者成为成员，人机房间同时开局 | `UNAUTHENTICATED`、`VALIDATION_FAILED`、`ALREADY_IN_ROOM` |
| `POST /api/rooms/{roomId}/join` | `{}` | `200 {"roomId": string}`；已是该房间成员时同样 200 | `UNAUTHENTICATED`、`NOT_FOUND`、`ROOM_FULL`、`ALREADY_IN_ROOM`、`FORBIDDEN`（人机房间） |
| `POST /api/rooms/{roomId}/leave` | `{}` | `204`（离开即认输 / 弃牌，见 FR-071、FR-072） | `UNAUTHENTICATED`、`NOT_FOUND`、`FORBIDDEN` |
| `GET /api/rooms/{roomId}/state` | 可选查询 `since=<int>` | `200 RoomView`；`since` 等于当前 `version` 时 `204`。同时刷新请求者的在线时间（TD-17） | `UNAUTHENTICATED`、`NOT_FOUND`、`FORBIDDEN` |

`RoomListItem` = `{"id": string, "game": "chess" \| "poker", "host": string（创建者用户名）, "members": [string]（真人用户名）, "playerCount": int（象棋为真人数；德州为真人 + 电脑占用的座位数）, "capacity": int（象棋 2、德州 9）, "full": bool, "status": "waiting" \| "playing"}`。

`RoomView` 公共字段：`{"roomId", "game", "mode", "version": int, "host": string, "members": [{"username", "connected": bool}], ...对局字段}`，对局字段见下。

### 盲棋（`game = "chess"`）

`RoomView` 中的对局字段：

```
"chess": {
  "status": "waiting" | "playing" | "finished",
  "players": [{"username": string | null, "isAI": bool, "color": "red" | "black" | null, "ready": bool, "connected": bool}],
  "myColor": "red" | "black" | null,
  "turn": "red" | "black" | null,             // playing 时为行棋方，否则 null
  "inCheck": "red" | "black" | null,          // 当前被将军的一方
  "board": [{"x": int, "y": int, "color": "red"|"black", "revealed": bool, "type": PieceType | null}],
                                              // revealed=false 时 type 一律为 null（TD-08、AC-17）
  "captured": [{"color", "type": PieceType}], // 被吃的棋子一律带真实类型（FR-027）
  "lastMove": null | {"color", "from": {"x","y"}, "to": {"x","y"}, "revealedType": PieceType | null, "captured": null | {"color","type"}},
  "moveCount": int,
  "drawOffer": null | {"by": "red" | "black"},
  "result": null | {
     "winner": "red" | "black" | null,         // null 为和棋
     "reason": "checkmate" | "stalemate" | "resign" | "left" | "perpetual-check" | "repetition" | "agreed-draw",
     "settled": bool,                          // 积分写库完成为 true（TD-13）
     "ratingChanges": [{"username", "before": int, "after": int, "delta": int}]   // settled=false 时为 []；电脑不出现
  }
}
```

操作接口（均为 `POST`，需登录、是房间成员；成功返回 `200 RoomView`，被拒返回 `ILLEGAL_ACTION`）：

| 路径 | 请求 | 说明 |
|---|---|---|
| `/api/rooms/{roomId}/chess/start` | `{}` | 标记本方“开始”；联机房间两人都开始后开局（随机分色，红先，FR-030、FR-038）；人机房间直接开新局（玩家执红） |
| `/api/rooms/{roomId}/chess/move` | `{"from": {"x": int, "y": int}, "to": {"x": int, "y": int}}` | 走子（FR-024～FR-029、FR-031） |
| `/api/rooms/{roomId}/chess/resign` | `{}` | 认输（任一方、任何时候在 `playing` 中，FR-036） |
| `/api/rooms/{roomId}/chess/draw-offer` | `{}` | 提和；人机房间返回 `ILLEGAL_ACTION`（H-9） |
| `/api/rooms/{roomId}/chess/draw-response` | `{"accept": bool}` | 对方回应提和；接受则 `agreed-draw` |

### 德州扑克（`game = "poker"`）

`RoomView` 中的对局字段：

```
"poker": {
  "phase": "waiting" | "preflop" | "flop" | "turn" | "river" | "hand-complete",
  "handNumber": int,                           // 已开始的手数，从 0 起；每开始一手加 1
  "smallBlind": 10, "bigBlind": 20, "handCap": 1000,
  "buttonSeat": int | null,                    // 座位号 0～8
  "toActSeat": int | null,                     // 当前轮到行动的座位；不在下注轮时为 null
  "board": [Card],                             // 已发出的公共牌
  "pots": [{"amount": int, "eligibleSeats": [int]}],
  "seats": [ // 固定 9 项，按座位号
    {"seat": int, "occupant": null | {
        "kind": "human" | "bot", "username": string（电脑为“电脑 N”）,
        "balance": int,                         // 真人：账户德州筹码余额（可为负）；电脑：加入本房间以来的结余（FR-067）
        "connected": bool,
        "leavingAfterHand": bool,              // 仅电脑：已提交移出、打完本手后离座（TD-21）；真人恒为 false
        "inHand": bool, "folded": bool, "allIn": bool,
        "committedThisHand": int, "committedThisStreet": int,
        "holeCards": [Card, Card] | null        // 只有本人，或本手摊牌亮出的才非 null（TD-08、AC-17）
    }}],
  "mySeat": int | null,
  "myOptions": null | {                         // 轮到本人行动时才有
     "canFold": bool, "canCheck": bool, "callAmount": int,
     "minRaiseTo": int | null, "maxRaiseTo": int, // “加注到”的本轮投入总额范围；maxRaiseTo 即全下额
     "remainingThisHand": int
  },
  "myRemainingThisHand": int | null,            // 本人本手剩余可投入额（FR-061）
  "lastHand": null | {                          // 最近一手的结果，phase=hand-complete 时为本手
     "handNumber": int,
     "winners": [{"seat": int, "username": string, "amount": int, "handRank": HandRank | null}],
     "showdown": [{"seat": int, "username": string, "holeCards": [Card, Card], "handRank": HandRank, "bestFive": [Card]}],
     "deltas": [{"seat": int | null, "username": string, "kind": "human" | "bot", "delta": int}],  // 含手中离开者（seat 为 null）；之和为 0
     "settled": bool
  }
}
```

操作接口（均为 `POST`；成功 `200 RoomView`，被拒 `ILLEGAL_ACTION`）：

| 路径 | 请求 | 说明 |
|---|---|---|
| `/api/rooms/{roomId}/poker/action` | `{"type": "fold" \| "check" \| "call" \| "raise" \| "allin", "amount"?: int}` | `raise` 必带 `amount`，含义为“加注到”本轮投入总额（无人下注时即下注额），须在 `[minRaiseTo, maxRaiseTo]`；`amount = maxRaiseTo` 等同全下；`allin` 投入本手剩余全部可投入额（FR-055、FR-056、H-20） |
| `/api/rooms/{roomId}/poker/bots` | `{"seat"?: int}` | 在指定（或编号最小的）空座位加入电脑玩家，任何阶段都接受（TD-21）：手牌进行中加入的本手 `inHand=false`、下一手参与。无空位时 `ROOM_FULL`；指定的座位已被占用时 `ILLEGAL_ACTION` |
| `DELETE /api/rooms/{roomId}/poker/bots/{seat}` | `{}` | 移出该座位的电脑玩家（TD-21）：该电脑 `inHand=false` 时立即离座；在本手中时置 `leavingAfterHand=true`，本手结算后、下一手开始前离座；重复提交结果相同。该座位不是电脑玩家时 `ILLEGAL_ACTION` |

### 测试造数入口（仅测试环境，TD-18）

仅当服务进程环境中有 `AIDH_SECRET_TEST_HOOKS_TOKEN` 时存在；请求头 `X-Test-Hooks-Token` 不等于该值时 `404`（与不存在时一致）。不需要登录 Cookie。

| 方法与路径 | 请求 | 说明 |
|---|---|---|
| `POST /api/test/rooms/{roomId}/chess/position` | `{"pieces": [{"x","y","color","type": PieceType,"revealed": bool}], "turn": "red" \| "black"}` | 仅 `playing` 时可用：用给定局面替换当前棋盘，清空局面历史、提和与 `lastMove`；`revealed=false` 的棋子必须位于本方的某个开局位置（`type` 为它的真实身份，翻开前仍不在视图中出现），每方恰好一个 `king` 且 `revealed=true`，否则 `400 VALIDATION_FAILED`。红黑与用户的对应不变（测试从视图的 `myColor` 读取） |
| `POST /api/test/rooms/{roomId}/poker/next-hand` | `{"deck"?: [Card], "buttonSeat"?: int}` | 指定下一手的牌堆前缀（按“发牌顺序”解释，其余牌随机补齐，不得重复）与庄位；仅对下一手生效。`deck` 有重复或非法牌、`buttonSeat` 不是被占用的座位时 `400 VALIDATION_FAILED` |

这两个入口不改变规则：走子、下注、比牌、结算都走正常流程。

## 可测性约定

项目还没有系统现状与既有约定，以下全部为本次新定。

### 接口契约位置

本文件“Interface 与契约”一节。独立测试与端到端用例按其中的字段与错误码写预期。

### 公开观察点（有意改变行为的阶段）

产品在以下阶段有意不接受某些输入或延迟行为；测试直接读取 `GET /api/rooms/{roomId}/state` 的字段（或界面上对应的状态文字）判断，不靠等待时间推断：

| 状态 | 读取位置 | 取值与含义 |
|---|---|---|
| 象棋对局阶段 | `chess.status`；界面 `status` “对局状态” | `waiting`（等待开始，走子被拒）、`playing`、`finished`（走子被拒） |
| 轮到哪一方 / 电脑思考中 | `chess.turn`；界面 `status` “轮到” 文字为“红方”或“黑方” | 人机局中 `turn` 为电脑执子方（`black`）即电脑思考中，此时玩家走子被拒；约 0.5 秒后变回 `red` |
| 积分是否已写入 | `chess.result.settled` | `false` 时 `ratingChanges` 为空，`true` 时积分已持久化 |
| 待回应的提和 | `chess.drawOffer` | `null` 或 `{"by": color}` |
| 德州阶段 | `poker.phase`；界面 `status` “牌局阶段” 文字为“等待玩家”“翻牌前”“翻牌”“转牌”“河牌”“本手结束” | `waiting`、`preflop`、`flop`、`turn`、`river`、`hand-complete`（展示结果约 3 秒，期间不接受下注；结算完成且人数够时自动进入下一手的 `preflop`，`handNumber` 加 1） |
| 轮到谁行动 / 电脑行动中 | `poker.toActSeat`、`poker.myOptions`；界面 `status` “当前行动” 文字为玩家名 | 轮到电脑时约 0.8 秒后电脑行动；`myOptions` 非 null 表示本人可以行动 |
| 结算是否已写入 | `poker.lastHand.settled` | `true` 后余额已持久化，`GET /api/me` 的 `pokerBalance` 已更新 |
| 在线 / 断线 | `members[].connected`、`chess.players[].connected`、`poker.seats[].occupant.connected`；界面上玩家名旁的“已断线”文字 | 最后一次状态请求超过 10 秒或已退出登录为 `false`（TD-17）；断线测试需停止该用户的轮询（关闭页面或上下文）后等待 > 10 秒 |
| 电脑玩家待离座 | `poker.seats[].occupant.leavingAfterHand`；界面上该电脑座位内的文字“本手结束后移出” | `true`：已提交移出、仍在打本手，下一手开始前离座（之后该座位 `occupant=null`）；`false`：正常。手牌中加入的电脑为 `inHand=false`，界面座位内显示“下一手加入” |
| 状态版本 | `version` | 每次变化加 1，可用来判断“对方的操作已到达” |

### 关键控件的无障碍角色与可见名称

测试按角色与可见名称定位（Playwright `getByRole` / `getByLabel`），不按样式、`data-testid` 或页面结构定位。下列名称是契约，编码必须照此提供：

- **登录页 / 注册页**：`textbox` “用户名”；口令输入框标签“密码”（`getByLabel('密码')`）；`button` “登录” / “注册”；`link` “注册账号” / “去登录”；错误提示为 `alert`。
- **顶部栏**（登录后各页）：`status` “当前用户”（用户名）；`button` “退出登录”；未登录时 `link` “登录”。
- **大厅**：`status` “象棋积分”（文本为整数）；`status` “德州筹码余额”（文本为整数，负数带 `-` 号，可带千分位逗号）；`region` “我的战绩” 内 `status` “胜”“负”“和”“总场数”；`button` “创建房间” 打开 `dialog` “创建房间”，其中 `radio` “中国象棋盲棋”“德州扑克”，`radio` “联机对战”“对战电脑”（选象棋时出现），`button` “确定”“取消”；`table` “房间列表”，每个房间一行（`row`），单元格依次为“游戏类型”（文字“中国象棋盲棋”/“德州扑克”）、“房主”（用户名）、“人数”（如 `1/2`）、“状态”（“可加入”/“已满”/“对局中”），行内 `button` “加入”（已满时禁用）；`table` “积分排行榜”，列“名次”“用户名”“积分”；已在某房间时出现 `alert`，内含 `button` “回到房间”。
- **房间页公共**：`heading` 为游戏类型名；`list` “房间成员”，每项为用户名（断线时附“已断线”）；`button` “离开房间”；操作被拒时 `alert` 显示服务端的 `message`。
- **象棋**：`grid` “棋盘”，90 个点位各为一个 `button`，可见名称为 `"{x},{y} {内容}"`，内容取值：`空`、`红方暗子`、`黑方暗子`，或明子名称 `红帅 红仕 红相 红马 红车 红炮 红兵 / 黑将 黑士 黑象 黑马 黑车 黑炮 黑卒`（例：`0,0 红方暗子`、`4,0 红帅`）；走子 = 先点起点再点终点；被选中的起点 `aria-pressed=true`。`status` “对局状态”（“等待开始”“对局中”“已结束”）、`status` “轮到”（“红方”/“黑方”）、`status` “我的执子”（“红方”/“黑方”）；`list` “被吃的棋子”；`button` “开始”“认输”“提和”“同意和棋”“拒绝和棋”；结束时 `region` “对局结果”，内含胜负文字（“红方胜”“黑方胜”“和棋”）、原因文字（“将死”“困毙”“认输”“离开房间”“长将判负”“重复局面判和”“同意和棋”）与每位真人的积分变化（如 `alice 1000 → 1010（+10）`）。
- **德州**：`region` “牌桌”；9 个 `region` “座位 0”～“座位 8”，各含玩家名（电脑显示“电脑 N”并带文字“电脑”）、`status` “余额”、`status` “本手投入”，本人座位另有 `list` “我的底牌”；`list` “公共牌”（每张牌可见名称如“黑桃A”“红心10”，内部值按牌编码）；`status` “底池”；`status` “牌局阶段”；`status` “当前行动”；`status` “庄家”（座位号与玩家名）；`status` “本手剩余可投入”；`button` “弃牌”“过牌”“跟注”（名称含数额，如“跟注 20”）“加注”“全下”；`spinbutton` “加注到”；有空座位时 `button` “加入电脑玩家”与各电脑座位内 `button` “移出电脑玩家”（任何阶段都可用，TD-21；已提交移出的电脑座位不再显示该按钮，改显示文字“本手结束后移出”，手牌中加入的电脑显示“下一手加入”）；本手结束时 `region` “本手结果”，列出赢家、数额、亮出的底牌与牌型名（“同花顺”…“高牌”）。

### 造数与清理入口

- **造账号**：通过产品公开接口 `POST /api/auth/register` + `POST /api/auth/login`（或界面）。用户名由测试生成，格式 `t` + 9 位小写 base36 随机串 + 可选 1～2 位序号（≤ 12 个字符，符合 H-1），保证并行与重复执行不冲突。
- **造房间与对局**：通过公开接口 `/api/rooms...`。测试在大厅列表中按“房主”用户名定位自己的房间，不依赖列表中只有自己的房间（测试环境可能同时有其他用例的房间）。
- **指定罕见局面 / 发牌**：用 `/api/test/...`（TD-18），口令从环境变量 `AIDH_SECRET_TEST_HOOKS_TOKEN` 读取，放在请求头 `X-Test-Hooks-Token`；只在 dev 与 test 环境存在。典型用法：
  - 将死 / 困毙 / 长将：联机或人机局开局后 `POST /chess/position` 设好残局，再由界面或接口走出最后一步，读取 `chess.result.reason`。
  - 翻开后的士 / 象过河（AC-8）：设一个“已翻开的红相位于 `2,4`、前方无阻挡”的局面，走 `2,4 → 4,6` 应被接受；“暗子位于红相开局位置 `2,0`、真实身份为车”时走 `2,0 → 4,2` 应被接受且翻开为红车、走 `2,0 → 2,5` 应被拒。
  - 德州平分底池 / 边池 / 指定赢家：在凑齐 2 名参与者之前（或上一手进行中）`POST /poker/next-hand` 写入牌堆前缀与庄位，下一手按此发牌。
- **随机性验证**（AC-5）：不用造数入口；重复创建人机房间（或在同一人机房间“开始”新局）20 次，每局走 `1,0 → 2,2`（红方左马位暗子，开局时总是合法），读取 `lastMove.revealedType`。
- **直接改库（允许范围）**：端到端与集成测试可以直接连接数据库（`AIDH_DEP_POSTGRES_*`），且只对本测试自己注册的用户（按用户名精确匹配）做：`UPDATE users SET chess_rating / poker_balance / chess_wins / chess_losses / chess_draws`（构造积分不足 10、余额为负、排行榜名次等状态；产品没有调整积分或余额的公开入口，靠对局累积需要数百局）；清理时 `DELETE FROM users WHERE username = ANY($1)`（会话随外键级联删除）。不改其他表、不碰其他数据。
- **清理**：每个用例结束时，让自己的用户离开所在房间（`POST /leave`，房间随之关闭），再删除自己注册的用户。用例失败时也在 `afterEach` 中执行。

### 时间与随机性

- 产品没有时限（FR-070），不需要调快时钟；会等待的只有：电脑走子约 0.5 秒、电脑德州行动约 0.8 秒、手间展示约 3 秒、断线判定 10 秒——测试以观察点轮询（间隔 ≤ 250 毫秒、超时 ≥ 判定时间 × 3）等待状态到达。
- 随机（洗牌、分色、定庄、电脑选步）不开放固定种子；需要确定状态时用上面的造数入口。联机局的红黑由测试读取 `chess.myColor` 后决定谁先走。

### 开发者命令（写在 `runtime/deployment.json`）

| 类别 | 命令 | 内容 | 全量一次大致用时 |
|---|---|---|---|
| `developerSetupCommands` | `npm ci` | 安装依赖 | 约 1 分钟（估计） |
| `staticAnalysis` | `npm run lint`；`npm run typecheck` | ESLint；TypeScript 类型检查 | 约 30 秒（估计） |
| `build` | `npm run build` | 前端 Vite 构建 + 服务端编译 | 约 30 秒（估计） |
| `developerTests` | `npm run test:unit` | Vitest 单元测试：规则引擎（走法、将军、终局、重复局面、下注轮、边池、比牌）、视图投影不含隐藏信息、输入校验；不连数据库 | 约 30 秒，约 200 个用例（估计） |
| `integrationTests` | `npm run test:integration` | Vitest 集成测试：在进程内启动服务（端口 0），连接 dev 实例 PostgreSQL，经 HTTP 调用全部接口，覆盖注册登录、房间、对局全流程、结算写库、造数入口开关 | 约 2～3 分钟，约 60 个用例，单个约 1～3 秒（估计） |
| `functionalTests` | `npm ci && npm run test:e2e` | Playwright 端到端用例（Chromium），部署后对着测试环境执行 | 约 25 个用例，单个约 15～40 秒；4 个 worker 并行全量约 5 分钟（估计） |

仓库没有既有说明，以上用时均为估计。

**端到端用例的三条约定**：

1. 访问地址从环境变量取：`playwright.config.ts` 的 `baseURL = process.env.AIDH_SERVICE_DEONGAME_URL ?? 'http://localhost:8080'`（测试环境为平台注入的 HTTPS 地址，本机为 `localhost`）；不得关闭 TLS 校验。
2. 数据自造自清：见“造数与清理入口”。
3. 用例互不依赖、可重复执行：每个用例自己注册用户、建房间、清理；不依赖执行顺序与列表中的其他数据。

**单独运行一个用例**：`npx playwright test tests/e2e/<文件>.spec.ts -g "<用例名>"`（本机先 `npm run build && npm start`，并设置 `AIDH_SECRET_TEST_HOOKS_TOKEN` 与 `AIDH_DEP_POSTGRES_*`），单个约 15～40 秒（估计）。两人联机用例在同一用例内开两个独立的浏览器上下文（两个用户、两个 Cookie）。

**并行与隔离**：

- 集成测试：Vitest 多 worker 并行；每个 worker 启动自己的服务实例（监听端口 0，由系统分配），并使用自己的 schema `it_<运行编号>_<worker 号>`（通过 `DEONGAME_DB_SCHEMA` 配置项传给服务，连接时 `options=-c search_path=<schema>`），开始时建 schema 与表、结束时 `DROP SCHEMA ... CASCADE`。运行编号为启动时生成的随机串，因此与同时共用 dev 实例的其他会话、部署前验证互不干扰。
- 端到端：Playwright 4 个 worker 并行；靠随机用户名隔离（见上），各用例只操作自己的房间与用户。
- 本机运行服务做端到端时，`PORT` 可改（默认 8080），使用 dev 实例的默认 schema `public` 或自设的 `DEONGAME_DB_SCHEMA`。

## 安全、隐私、身份与 Secret

- **身份**：用户名 + 口令（H-1、H-2），口令 scrypt 散列（TD-07）；会话 Cookie `HttpOnly; Secure; SameSite=Lax`，库中只存令牌散列（TD-06）。所有对局操作以会话中的用户为行动者，请求体中没有“代谁行动”的字段；非成员访问房间返回 `FORBIDDEN`。
- **跨站请求**：`SameSite=Lax` + 写操作只接受 `application/json`（跨站表单无法提交 JSON，跨站脚本的 JSON 请求需预检，服务端不开放 CORS）。
- **隐藏信息**（R3、AC-17）：观看者视图投影（TD-08）是唯一的输出途径；单元测试与集成测试断言视图 JSON 中暗子的 `type` 为 `null`、他人 `holeCards` 为 `null`、不存在牌堆字段；日志不写棋子身份与底牌。电脑决策只用视图。
- **输入校验**：Fastify JSON Schema 校验所有请求体与路径参数，未知字段拒绝；坐标、座位号、数额为有限范围整数。
- **Secret**：数据库凭据只从 `AIDH_DEP_POSTGRES_*` 读取；造数口令只从 `AIDH_SECRET_TEST_HOOKS_TOKEN` 读取；都不写日志、不进响应、不进仓库。仓库不放 `.env` 文件。
- **最小权限**：应用的数据库用户只需本数据库内建表与读写权限（容器形态由镜像创建的库属主即可）；服务以非 root（UID 1000）运行。
- **日志隐私**（宪章）：不记录请求体、口令、Cookie、令牌、查询串值；用户以 `userId` 记录。

## 配置、可观测性与运维

- **配置来源**：`AIDH_DEP_POSTGRES_ADDRESS`（`主机:端口`）、`_DATABASE`、`_USERNAME`、`_PASSWORD`、`_SSLMODE`（`disable` | `require`；`require` 时 `pg` 用 TLS 且不校验证书链，适配托管实例的常见设置）；`AIDH_SECRET_TEST_HOOKS_TOKEN`（可选，存在时开启造数入口）；`PORT`（默认 8080）；`DEONGAME_DB_SCHEMA`（默认 `public`）。缺少数据库变量时启动失败并写 `fatal` 日志（不含取值）。
- **日志**：单行 JSON（TD-16），字段 `level`（`info`/`warn`/`error`/`fatal`）、`time`、`msg`、可选 `reqId`、`userId`、`roomId`、`err`（类型与堆栈，不含请求数据）。`error`：未处理异常、结算写库最终失败、数据库连接失败；`warn`：结算重试、数据库查询慢于 1 秒；`fatal`：启动失败。
- **错误日志识别规则**（`docs/deployment.json` 的 `operations.errorLogRules`）：每条规则以 `kind` 区分写法，字段平铺在规则对象上（修订：按平台部署声明校验结果更正了规则结构）。
  - `app-error-log`：`kind: "structured"`，字段 `level` 取值 `error`、`fatal`，消息字段 `msg`，严重度 high，出现一次即报告。
  - `app-warn-burst`：`kind: "structured"`，字段 `level` 取值 `warn`，10 分钟内 20 次才报告，严重度 low。
  - `node-uncaught-error`：`kind: "pattern"`，`pattern` 匹配 Node 在 pino 之外直接打印到标准错误的未捕获异常首行（如 `TypeError: ...`），严重度 high。

## SLO、限制、扩缩容、重试与恢复

- 没有获批准的时延、并发或可用率要求（规格“产品质量要求”），不设 SLO，不做扩缩容；**只能单实例运行**（房间在内存，TD-04）。
- 已知限制（技术后果，不改变已确认的产品行为）：服务重启或重新部署时，所有房间与未结束的对局消失，未结算的一手牌作废、余额不变；已结束对局的积分与余额已持久化不受影响。用户重新进入大厅时 `currentRoomId` 为 `null`。
- 重试：只有结算写库重试（TD-13）。数据库连接池断线由 `pg` 自动重建连接；健康检查在数据库不可用时返回 503。
- 负载估计：每个在房间中的用户每秒 1 次状态请求（未变化时 204、无数据库访问，会话在进程内缓存 60 秒，退出登录时同时清除缓存）；大厅每 2 秒 2 次请求（`/api/me` 查库）。百人量级无压力。

## 部署拓扑、迁移、Rollout 与 Rollback

- 拓扑：一个对外服务 `deongame`（端口 8080，`/healthz`）+ 一个依赖 `postgres`。部署声明见 `docs/deployment.json`。
- 迁移：启动时执行幂等 DDL（TD-14），只新增不删除；首次部署建表。
- Rollout / Rollback：平台按部署声明整体替换；回滚到旧版本时，旧版本的 DDL 同为幂等且表结构兼容（本次是 version 1，无旧版本）。重新部署导致进行中的房间消失（见上）。
- 仓库原本没有 CI、部署脚本或 IaC，本次不新增 CI；`Dockerfile` 是部署声明引用的构建文件。

## 验证环境责任矩阵（Verification Environment）

| 验证类型 | 责任阶段 | 环境来源 | 依赖/凭据 | Coding 证据 | 下游结果 |
|---|---|---|---|---|---|
| 静态检查、构建 | 编码；部署前验证 | Agent Pod 镜像 | 无 | `npm run lint`、`typecheck`、`build` 通过 | 部署前验证结果 |
| 单元测试 | 编码；部署前验证 | Agent Pod 镜像 | 无 | `npm run test:unit` 通过 | 部署前验证结果 |
| 集成测试（真实 PostgreSQL） | 编码；部署前验证 | Agent Pod 镜像 + postgres dev 实例 | `AIDH_DEP_POSTGRES_*`（dev）、`AIDH_SECRET_TEST_HOOKS_TOKEN`（dev） | `npm run test:integration` 通过 | 部署前验证结果 |
| 端到端（Playwright） | 编码在本机（localhost + dev 实例）自测；平台在测试环境执行 `functionalTests` | 本机 / 测试环境 `cand-*` | `AIDH_SERVICE_DEONGAME_URL`、`AIDH_DEP_POSTGRES_*`（test）、`AIDH_SECRET_TEST_HOOKS_TOKEN`（test） | 本机运行记录写入实现报告 | 测试环境准备结果 |
| 独立验收（G3） | 独立测试 | 测试环境 | 同上（test） | — | `reports/test-report.md` |
| 依赖探测 | 平台 | 隔离探测环境 | `AIDH_DEP_POSTGRES_*` | — | 探测结果 |

## 快速验证指南（Quickstart）

### 本机运行（编码自测）

```
npm ci
npm run build
PORT=8080 npm start            # 需要已注入的 AIDH_DEP_POSTGRES_* 与 AIDH_SECRET_TEST_HOOKS_TOKEN（dev）
curl -s localhost:8080/healthz  # 预期 {"status":"ok"}
npm run test:unit && npm run test:integration
npx playwright test             # baseURL 默认 http://localhost:8080
```

### 实验 E-1：`@playwright/test` 版本与预装浏览器（U-1）

```
echo $PLAYWRIGHT_BROWSERS_PATH ; ls /ms-playwright
# 观察：/ms-playwright；chromium-1255、chromium_headless_shell-1255、firefox-1572、webkit-2388、ffmpeg-1013
mkdir /tmp/e1 && cd /tmp/e1 && npm init -y && npm i @playwright/test@1.65.1
grep -A3 '"chromium"' node_modules/playwright-core/browsers.json
# 观察："name": "chromium", "revision": "1255"
```
随后用该版本 `chromium.launch()` 成功启动并打开页面（见 E-2）。结束后删除 `/tmp/e1`。

### 实验 E-2：Chromium 在 `http://localhost` 上的 `Secure` Cookie（U-2）

在 E-1 的目录中运行一个 Node 脚本：起一个 HTTP 服务（端口 18765），`/set` 返回 `Set-Cookie: sid=abc; Path=/; HttpOnly; Secure; SameSite=Lax`，其他路径回显请求的 `Cookie` 头；用 Playwright Chromium 依次访问 `http://localhost:18765/set` 与 `/check`。
观察：页面输出 `cookie=sid=abc`，即 Chromium 在 `http://localhost` 上保存并回传了 `Secure` Cookie。

### 实验 E-3：探测脚本的基本运行（非连通性验证）

```
bash -n scripts/probes/postgres.sh                     # 语法通过
AIDH_PROBE_RESULT=/tmp/pr.json AIDH_DEP_POSTGRES_ADDRESS=127.0.0.1:1 bash scripts/probes/postgres.sh
cat /tmp/pr.json
# 观察：标准错误 “postgres probe: 连接失败: ConnectionRefusedError”；结果 {"reachable": false, "authenticated": false, "results": []}
```
认证分支（SCRAM / MD5 / TLS）的正确性由平台对真实实例运行探测验证（按规则不为此搭本地实例）。

## 支持 Runbook

- **健康检查 503**：数据库不可用或凭据错误；查看 `fatal` / `error` 日志中的数据库错误码（不含凭据），在依赖与机密任务中核对 postgres 实例的接入字段。
- **`app-error-log` 报告“结算写库失败”**：对应对局的积分 / 余额未写入（结果显示 `settled=false`）；数据库恢复后不会自动补写（对局状态在内存），按日志中的 `roomId` 与用户判断是否需人工补偿。
- **玩家反馈房间消失**：检查服务是否重启（TD-04 已知限制）。
- **端到端在测试环境找不到浏览器**：见 H-T1 的后备做法。

## 开放决策

### 待验证假设

- **H-T1**（关联 TD-15）：编码与平台执行 `functionalTests` 的 Agent Pod 中预装的浏览器修订号与本会话相同（chromium-1255，对应 `@playwright/test@1.65.1`）。已做：实验 E-1 在本会话环境确认对应关系。还缺：编码所在 Pod 的实际情况（本会话 Node 为 26，`agent-pod.md` 写 Node 22，镜像可能不同）。验证步骤：编码会话开始时运行 `ls $PLAYWRIGHT_BROWSERS_PATH` 与 `npx playwright --version`。**后备做法**：若修订号不同，把 `@playwright/test` 锁定到与 `$PLAYWRIGHT_BROWSERS_PATH` 中 chromium 修订号对应的版本（查 `playwright-core/browsers.json`），不改其他决定；在实现报告的“实现中自定的事项”中记下。

### 需要人决定的事项

无。本方案的技术决定都不改变已确认的产品行为。

### G2 已决定不纳入的建议

以下两项曾作为“建议，未纳入，待 G2 决定”提出，G2 第 1 轮退回意见决定都不纳入（I1～I6 都不纳入），本次不做：

- 登录失败次数限制（例如同一用户名 15 分钟内失败 10 次后暂时锁定）。
- 服务重启后恢复进行中的对局（需要把对局状态写库）；按 TD-04，重启时进行中的对局作废。
