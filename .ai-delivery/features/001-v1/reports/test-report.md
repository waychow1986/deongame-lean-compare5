# G3 独立测试报告（第 1 轮）

- 测试环境：`AIDH_SERVICE_DEONGAME_URL`（cand-23e1c0ed4a71），候选 `808b3ec0737ae5e25cb2a6d812e37fe91ea5e0de`
- 依据：锁定测试计划 `tasks-qa.md`（TS-01～TS-58）、规格 `spec.md`（观感检查点 LF-001～LF-009）、技术方案 `design.md`（接口契约、可测性约定、造数入口 TD-18）、实现报告“实现中自定的事项”。
- 方式：临时 Playwright（Chromium 无界面）脚本与公开接口脚本，放在仓库外 `/tmp/qa`；造数口令只从环境变量读取，不写入任何证据文件。每个场景使用新注册的独立测试账号（`t` + 随机串）。
- 本轮：`recheck` 为空，第 1 轮全量验证。

## 待判定条目清单

场景 TS-01～TS-58（测试计划）；观感检查点 LF-001～LF-009（规格）。

## 进度

- 第 1 轮：已验 TS-01～TS-58、LF-001～LF-009（全量）。
- 第 2 轮（重测，recheck：AC-11、AC-12、AC-13）：
  - 已验：TS-53（达标）、TS-56（达标）；回归抽查 TS-31、TS-35、TS-40（无回归）；AC-11、AC-12、AC-13 均判达标
  - 剩余：无
  - 下一步：提交结果信封

## 逐条结论

### TS-01 注册后登录进入大厅，新账号初始数值 — 达标
- 步骤：注册页填 U1/P1 点“注册”→ 转到 /login；登录后进入大厅（/）。
- 看到：“当前用户”=U1；“象棋积分”1000、“德州筹码余额”1,000，分开两块显示；`GET /api/me` chessRating=1000、pokerBalance=1000；口令框 `type=password`（截图中显示为圆点）。
- 证据：`evidence/TS01-register-page.png`、`evidence/TS01-after-register.png`、`evidence/TS01-lobby-1440.png`、`evidence/TS01-04-results.json`（字段 currentUser/rating/balance/me/pwType）。

### TS-02 用户名已被占用时注册失败 — 达标
- (a) 用 U1+另一口令注册：提示“用户名已存在”，停在 /register（`evidence/TS02-duplicate.png`）。(b) U1/P1 登录 200 且积分、余额仍 1000；U1/P2 登录 401。(c) 首字母大写的用户名注册 201，登录后为另一个 id（17 vs 15）的独立账号。
- 证据：`evidence/TS02-duplicate.png`、`evidence/TS01-04-results.json`（dupAlert、loginP1/loginP2、caseReg、caseLogin）。

### TS-03 口令错误或用户名不存在时登录失败 — 达标
- 两种情况都显示同一提示“用户名或密码错误”，停在 /login；之后访问大厅为未登录（有“登录”入口，无“当前用户”）。
- 证据：`evidence/TS03-wrong-password.png`、`evidence/TS03-unknown-user.png`、`evidence/TS03-lobby-after-fail.png`、`evidence/TS01-04-results.json`（wrongPwAlert、noUserAlert、lobbyAfterFail_*）。

### TS-04 注册输入规则的边界 — 达标
- 用户名 1 字符 400“用户名需为 2～20 个字符”/2 字符（汉字）201；20 字符 201/21 字符 400；含汉字字母数字下划线 201；含空格、`-`、`@` 400“用户名只能包含汉字、英文字母、数字和下划线”；口令 5 字符 400“密码至少 6 个字符”/6 字符 201；每个失败情况随后登录均 401。界面上提交无效输入显示原因（`TS04-invalid-ui.png`）。
- 证据：`evidence/TS01-04-results.json`（bounds 数组）、`evidence/TS04-invalid-ui.png`。

### TS-05 未登录不能创建、加入房间或开始人机对局 — 达标
- 未登录上下文 V：大厅可见房间列表与积分排行榜（`TS05-anon-lobby.png`）；点“创建房间”→ 跳到 /login；在列表中点 A 房间的“加入”→ /login；直接访问 `/rooms/{R}` → /login，看不到棋盘（`TS05-anon-direct-room.png`）。接口：创建（象棋联机/人机/德州）、加入、读状态均 401 `UNAUTHENTICATED`。重新查询：R 的成员仍只有 A，A 名下房间仍只有 1 个。
- 证据：`evidence/TS05-anon-lobby.png`、`evidence/TS05-anon-create-click.png`、`evidence/TS05-anon-join-click.png`、`evidence/TS05-anon-direct-room.png`、`evidence/TS05-06-results.json`。

### TS-06 退出登录后回到未登录状态，再次登录数据不变 — 达标
- 按可测性约定直接改库把 U 设为积分 1230、余额 −40、胜3负2和1。退出前大厅显示 1230 / -40 / 胜3负2和1总6；点“退出登录”后无“当前用户”，刷新后仍未登录，旧 Cookie 调 `/api/me` 401；点“创建房间”跳 /login；重新登录后数值完全相同。
- 证据：`evidence/TS06-before-logout.png`、`evidence/TS06-after-logout.png`、`evidence/TS06-after-relogin.png`、`evidence/TS05-06-results.json`（before/after）。

### TS-07 创建象棋联机房间后，他人在列表中看到并加入 — 达标
- A 经“创建房间”对话框选“中国象棋盲棋”“联机对战”→ 自动进入房间，标题“中国象棋盲棋”。B 大厅该行：“中国象棋盲棋 / 房主 A / 1/2 / 可加入”；B 点“加入”进入，A、B 的“房间成员”都同时有两人；之后列表行为“2/2 已满”，“加入”禁用。
- 证据：`evidence/TS07-create-dialog.png`、`evidence/TS07-A-room.png`、`evidence/TS07-B-lobby.png`、`evidence/TS07-B-room.png`、`evidence/TS07-TS13-C-lobby-full.png`、`evidence/TS07-10-12-13-results.json`。

### TS-08 创建德州扑克房间后，他人在列表中看到并加入 — 达标
- 列表行“德州扑克 / 房主 A / 1/9 / 可加入”；B 加入后两人在牌桌座位上都能看到对方名字（`TS08-A-table.png`、`TS08-B-table.png`），列表 playerCount=2、capacity=9、full=false。
- 证据：`evidence/TS08-B-lobby.png`、`evidence/TS08-A-table.png`、`evidence/TS08-B-table.png`、`evidence/TS08-09-11-13-results.json`（pokerRow1/pokerRow2）。

### TS-09 “对战电脑”的象棋房间不出现在大厅列表 — 达标
- D 创建人机房间后，`GET /api/rooms` 与大厅界面都没有房主为 D 的行；D 离开后也没有。
- 证据：`evidence/TS09-lobby-no-ai-room.png`、`evidence/TS08-09-11-13-results.json`（aiListed/aiRowUI/aiListedAfter）。

### TS-10 房间列表与房间成员自动更新，不需手动刷新 — 达标
- C 停在大厅全程不刷新：看到 A 的房间出现（1/2）→ B 加入后 2/2 已满 → B 离开后 1/2 → A 离开后行消失（约 0.3 秒内）。A 停在房间页不刷新：成员列表出现 B、B 离开后消失。
- 证据：`evidence/TS10-A-sees-B.png`、`evidence/TS07-TS13-C-lobby-full.png`、`evidence/TS10-C-lobby-after-B-left.png`、`evidence/TS10-C-lobby-room-gone.png`、`evidence/TS07-10-12-13-results.json`（rowC1/rowC2/rowC3、membersA/membersAafterB、cSeeClose_ms）。

### TS-11 房间无人后关闭，加入已关闭的房间失败 — 达标
- A（唯一真人）离开德州房间后，C 在列表还未刷新时立即点“加入”：提示“房间不存在或已关闭”，留在大厅；接口加入 404 `NOT_FOUND`；C 的 currentRoomId 为 null；直接访问该房间地址也提示“房间不存在或已关闭”。
- 证据：`evidence/TS11-C-join-closed.png`、`evidence/TS11-C-direct-closed-room.png`、`evidence/TS08-09-11-13-results.json`。

### TS-12 一个用户同一时间只在一个房间 — 达标
- A 在 R1 中另开标签打开大厅：顶部 alert“你正在一个房间中，对局仍为你保留。回到房间”；创建与加入 R2 都 409 `ALREADY_IN_ROOM`，界面点 R2“加入”提示“你已在另一个房间中，请先离开该房间”+“回到房间”；R2 成员只有 B；点“回到房间”回到 R1；A 离开 R1 后加入 R2 成功（200，成员含 A）。
- 证据：`evidence/TS12-A-lobby-alert.png`、`evidence/TS12-A-join-R2-rejected.png`、`evidence/TS07-10-12-13-results.json`（alertA、aCreate2、aJoinR2、uiJoinAlerts、backUrl、aJoinR2After）。

### TS-13 象棋联机房间满 2 人后第三人不能加入 — 达标
- (a) 满 2 人后大厅显示“已满”、“加入”禁用，C 接口加入 409 `ROOM_FULL`“房间已满”；(b) 对局中 G 加入 409，成员仍 2 人；(c) G 与 E 同时加入 1 人房间：一个 200、一个 409，成员恰为 2 人。
- 证据：`evidence/TS07-TS13-C-lobby-full.png`、`evidence/TS07-10-12-13-results.json`（cJoinFull）、`evidence/TS08-09-11-13-results.json`（gJoinPlaying、members13、concurrent、members13c）。

### TS-14 开局布局：将帅明、其余 30 枚为暗子 — 达标
- A、B 在界面上各点“开始”开局。读取两人画面中“棋盘”90 个按钮的可见名称并逐一比对：`4,0 红帅`、`4,9 黑将`，红方 15 个开局位置均为“红方暗子”、黑方 15 个为“黑方暗子”，其余 58 点为“空”，A、B 两边偏差均为 0（layoutBadA/B 为空）。`state` 中所有 `revealed=false` 的棋子 `type` 都为 null。人机局开新局时暗子同为 30 枚（`TS28-29-30-36-ai.json` newBoardDark=30）。截图中将帅正面、其余背面。
- 证据：`evidence/TS14-A-opening-1440.png`、`evidence/TS14-B-opening-1440.png`、`evidence/TS14-19-20-25-27-37-ui.json`（btnCount、layoutBadA、layoutBadB、hiddenTypesInState）。

### TS-17 暗子第一步按开局位置类型判定（六类位置） — 达标
- 用造数入口设局面，暗子真实身份与位置类型不同。红方：车位(身份马)直走多格接受、斜走/日字/越子被拒；马位(身份车)日字接受、直走/蹩腿两向被拒；相位(身份车)田字接受、塞象眼/直走被拒；仕位(身份炮)斜一格接受、直一格/斜两格被拒；炮位(身份兵)直走、隔一子吃接受，不隔子/隔两子吃被拒；兵位(身份车)前一格接受，横走/前两格/后退被拒。黑方马位、卒位各一组同样正确。每个被拒：422“不符合该棋子的走法”，棋子仍在原位、仍为暗子、仍轮到原方；每个接受：重新查询棋子在目标点、已翻开、换手。
- 证据：`evidence/TS17-18-rules.json`（28 条记录，含 status/atFrom/atTo/turn）。

### TS-18 暗子第一步不能让本方将帅被将军或照面 — 达标
- (a) 红帅 4,2、红暗子在炮位 1,2、黑车 0,2：暗子离线 1,2→1,5 被拒“这步棋会让己方将帅被将军或照面”，仍为暗子；沿线 1,2→2,2 接受。另一组 4,0 帅、4,3 暗子、4,7 黑车：沿线前进接受。(b) 帅将同线中间只隔一枚“暗子”且该暗子能离线的局面在标准开局位置下构造不出（帅将所在 x=3～5 列上，暗子只可能在兵位 4,3/4,6，其第一步只能直进、不会离线）；改用已翻开的红马作唯一隔子离线，被拒（照面）。
- 证据：`evidence/TS17-18-rules.json`（TS18-a 三条）、`evidence/TS18-24-rules.json`（TS18b_revealedBlockerLeaves=422）。

### TS-19 走完第一步立即翻开，此后按真实身份走 — 达标
- 马位暗子(身份车) 1,0→2,2 后 A、B 的 state 都为 `红车` 正面；之后直线多格 2,2→2,7 接受，日字被拒且原位不动；兵位暗子(身份相)第一步 4,3→4,4 翻开为相，此后按兵前进被拒、按相田字 4,4→6,6 接受；第一步吃子 0,0→0,6（身份炮）同样翻开，`lastMove.revealedType=cannon`。界面上（A 实操点击）1,0→2,2 后，B 画面不刷新即在 2,2 显示正面“炮”，并显示“上一步：红方 1,0 → 2,2，翻开为红炮”。
- 证据：`evidence/TS18-24-rules.json`（TS19_*）、`evidence/TS19-red-after-reveal.png`、`evidence/TS27-black-sees-reveal-no-refresh.png`。

### TS-20 暗子被吃时展示身份 — 达标
- 接口：黑车吃红仕位暗子（设定身份仕）后，A、B 的 `captured` 都为 `{red, advisor}`。界面：红车 0,7 吃黑方暗子 0,9（设定身份马），双方“被吃的棋子”列表都显示“黑马”（图上为“馬”棋子），提示“吃掉黑马”。
- 证据：`evidence/TS18-24-rules.json`（TS20_*）、`evidence/TS20-red-sees-captured-dark.png`、`evidence/TS20-black-sees-captured-dark.png`、`evidence/TS20-25-31-34-ui.json`（capBlack/capRed）。

### TS-21 翻开后的兵卒以当前位置判断是否过河 — 达标
- 0,4 的兵：前进 200，横走、后退 422；0,5 的兵：前进、横走 200，后退 422。
- 证据：`evidence/TS18-24-rules.json`（TS21_*）。

### TS-22 翻开后的象可以过河，走法不变 — 达标
- 红相 2,4→4,6 接受（过河），再 4,6→6,8 接受；象眼 3,5 有子时 2,4→4,6 被拒；日字 2,4→3,6、直走 2,5 被拒；黑象 2,5→4,3 过河接受。
- 证据：`evidence/TS18-24-rules.json`（TS22_*）。

### TS-23 翻开后的士可以离开九宫并过河，走法不变 — 达标
- 红仕 5,2→6,3→7,4→8,5 各步接受（出九宫、过河）；直走一格、斜走两格被拒。
- 证据：`evidence/TS18-24-rules.json`（TS23_*）。

### TS-24 暗子第一步仍受位置类型限制 — 达标
- 相位暗子(身份车) 2,0→2,5 被拒、仍为暗子；2,0→4,2 接受并翻开为红车；仕位暗子(身份马) 3,0→2,1 被拒、留在原位。
- 证据：`evidence/TS18-24-rules.json`（TS24_*）。

### TS-25 联机对局：开始、分色、轮流走棋直到分出胜负 — 达标
- (a) 只有 A 点“开始”时走子 422；(b) 双方点开始后 A“我的执子”红方、B 黑方，“轮到”红方；(c) 从开局轮流走 10 步（含 10 次暗子翻开）全部接受，回合交替；非本方回合走子 422“还没轮到你走棋”；画面显示棋盘、双方用户名与红/黑、“轮到”；(d) 造数残局红方在界面上点 8,0→8,9 将死：双方画面“对局结果”显示“红方胜 / 将死”；(e) 结束后走子、认输 422“对局已结束”。
- 证据：`evidence/TS14-19-20-25-27-37-ui.json`（moveBeforeStart、statusA/statusB）、`evidence/TS25-26-32-33-api.json`（seq、outOfTurnBlack）、`evidence/TS25-TS34-mate-loser-view.png`、`evidence/TS25-mate-winner-view.png`、`evidence/TS20-25-31-34-ui.json`（mateBlack/mateRed/afterEndMove）。

### TS-26 联机局红黑随机分配 — 达标
- 同一对 A、B 连开 10 局：A 执红 6 次、执黑 4 次；每局开局 `turn=red`。
- 证据：`evidence/TS25-26-32-33-api.json`（colors）。

### TS-27 对方走棋后不刷新即看到这一步与翻开的棋子 — 达标
- B（黑）页面不刷新：A 在界面走暗子 1,0→2,2 后约 1 秒 B 的 2,2 显示“红炮”，“轮到”变为黑方；B 走暗子 1,9→2,7 后 A 不刷新看到“2,7 黑卒”；A 吃黑方暗子后 B 不刷新在“被吃的棋子”看到“黑马”。
- 证据：`evidence/TS27-black-sees-reveal-no-refresh.png`、`evidence/TS27-red-sees-black-reveal.png`、`evidence/TS20-black-sees-captured-dark.png`、`evidence/TS14-19-20-25-27-37-ui.json`（blackSees22、sync_ms、redSees27）。

### TS-28 人机对局：开局、玩家执红、电脑走合法步 — 达标
- 创建人机房间后立即 `playing`，玩家 red 先走，对手 `电脑`(isAI)。连续 16 个回合，电脑的 16 步逐步用测试自写的走法核对（几何、拦子、蹩腿/象眼、暗子按开局位置类型、暗相不过河、暗仕不出宫）无一不合规；电脑思考中（turn=black）玩家走子 422“还没轮到你走棋”。
- 证据：`evidence/TS28-29-30-36-ai.json`（start、aiMoves、invalid=[]、attemptDuringAI）。

### TS-29 人机对局：电脑只有少数合法步时只走合法步 — 达标
- (a) 黑将被将军、唯一应着 3,9→3,8：电脑走 3,9→3,8；(b) 黑方只有暗子 8,6(卒位) 可动：电脑走 8,6→8,5 并翻开；(c) 黑士已翻开位于九宫外 6,6：电脑走 6,6→7,5（斜一格）。均未卡住。
- 证据：`evidence/TS28-29-30-36-ai.json`（ts29a/ts29b/ts29c）。

### TS-30 人机对局可以进行到分出胜负，并可再开新局 — 达标
- (a) 造数后玩家将死电脑：红方胜、将死；(b) 再“开始”新局（30 枚暗子、红先）后认输：黑方胜、认输；(c) 人机提和 422“人机对局不能提和”。
- 证据：`evidence/TS28-29-30-36-ai.json`（mateAI、restart、newBoardDark、drawOfferAI、resignAI）。

### TS-31 将死与困毙判负，向双方显示结果 — 达标
- (b) 困毙局面（黑将无子可动且未被将）：红方胜、原因“困毙”，双方画面“对局结果”都显示；(a) 将死见 TS-25(d)；(c) 将军但有应着：仍 playing、轮到黑、inCheck=black；(d) 未将军有步：继续。
- 证据：`evidence/TS31-stalemate-black.png`、`evidence/TS31-stalemate-red.png`、`evidence/TS20-25-31-34-ui.json`（b_result、b_resultText*、c_*、d_*、mate*）。

### TS-33 和棋：提和、长将、重复局面 — 达标
- 提和→拒绝：对局继续、轮次不变、drawOffer 清空；再提和→同意：和棋“agreed-draw”，双方积分不变（1010/990 不变），A 和场 +1。长将：同一局面第 2 次出现继续、第 3 次出现结束，长将方红方负（perpetual-check，winner=black）。不将军的往复：第 2 次继续、第 3 次和棋（repetition，winner=null）。
- 证据：`evidence/TS25-26-32-33-api.json`（offer1/reject/afterReject/offer2/accept/drawResult/drawRatings）、`evidence/TS33-perpetual-repetition.json`。

### TS-37 盲棋暗子身份不发送到玩家浏览器 — 达标
- 记录 A、B 浏览器在开局、走子、翻开、吃子全过程收到的全部 `/api/` 响应（A 76 条、B 71 条）：没有任何未翻开棋子带 `type`；页面 localStorage/sessionStorage 为空。对照：X1 与只把暗子身份两两互换的 X2，A、B 读到的 state 除 version 外完全相同（X1eqX2_A/B=true）。翻开/被吃后才出现身份（lastMove.revealedType、captured）。
- 证据：`evidence/TS37-network-capture-A.json`、`evidence/TS37-network-capture-B.json`、`evidence/TS37-X1-A-state.json`、`evidence/TS37-X2-A-state.json`、`evidence/TS14-19-20-25-27-37-ui.json`（leaks=0、X1eqX2_*、storage）。

### TS-15 暗子身份每局随机打乱 — 达标
- 同一人机房间连开 20 局，每局第一步 1,0→2,2，翻出：相、兵、兵、马、兵、马、兵、车、仕、相、车、马、兵、马、相、车、车、马、炮、兵，共 6 种，都为红方非帅棋子；每局开局 32 子中 30 枚暗子。
- 证据：`evidence/TS15-16-random.json`（types、distinct、layoutOk）。

### TS-16 打乱只在本方 15 枚之间、组成固定 — 达标
- 3 局联机对局，每局每方翻开 10 枚：每方各类数量都不超过 车2/马2/相2/仕2/炮2/兵5（如第 1 局红：炮1马1兵4相2仕2；黑：象2炮2卒3车2士1），红方暗子翻出的都是红子，黑方同理。（另一局中黑炮翻开在中线将军后红方后续走子被拒“会让己方将帅被将军”，属正确规则。）
- 证据：`evidence/TS16-composition.json`、`evidence/TS15-16-random.json`（moveErr 说明）。

### TS-32 认输：轮到或未轮到的一方都可以认输 — 达标
- (a) 轮到的红方认输：黑方胜、原因 resign；(b) 未轮到的黑方在界面上点“认输”（确认框“确定认输吗？”）：双方画面“红方胜 / 认输”，红 1000→1010、黑 1000→990；(c) 对局未开始时认输 422“对局尚未开始”、结束后认输 422“对局已结束”，战绩不变；双击“认输”/并发两次认输：一次 200、一次 422，积分只变化一次（1010→1000）。
- 证据：`evidence/TS32-TS34-red-sees-resign.png`、`evidence/TS32-black-resigned.png`、`evidence/TS32-34-ui-resign.json`、`evidence/TS25-26-32-33-api.json`（resignA*、doubleResignNonTurn）、`evidence/TS35-39-53-results.json`（resignBeforeStart）。

### TS-34 对局结束后双方不刷新即看到结果 — 达标
- (a) 将死：黑方页面未刷新即出现“对局结果：红方胜 / 将死 / 积分变化”；(b) 认输：黑方点认输后约 0.5 秒红方页面未刷新出现“红方胜 / 认输”。
- 证据：`evidence/TS25-TS34-mate-loser-view.png`、`evidence/TS32-TS34-red-sees-resign.png`、`evidence/TS32-34-ui-resign.json`（redSees_ms）。

### TS-35 联机对局胜负的积分变化与显示 — 达标
- 1000/1000 B 负 → A 1010、B 990；B=11 负 → 1（A +10）；B=10 负 → 0；B=5 负 → 0（delta −5，A 仍 +10）；B=0 负 → 0（A +10）；B=0 胜 → 10。和棋不变见 TS-33。B 重新登录后 10，大厅“象棋积分”显示 10。结果画面显示每位真人积分变化（如 `1000 → 1010（+10）`）。重复认输只结算一次见 TS-32。
- 证据：`evidence/TS35-39-53-results.json`（r35、reloginB、uiRatingB）、`evidence/TS35-B-lobby-rating.png`、`evidence/TS32-TS34-red-sees-resign.png`。

### TS-36 人机对局同样计分，电脑无积分 — 达标
- 人机将死电脑 1000→1010，认输 1010→1000；`ratingChanges` 只含玩家一人；重新登录后 1000 保持。
- 证据：`evidence/TS28-29-30-36-ai.json`（mateAI、resignAI、ratings、relogin）。

### TS-38 排行榜：前 50 名、排序与同分 — 达标
- 注册 52 名测试用户（直接改库设 900010～900520，其中两名同为 900420），另 1 名低分用户：`/api/leaderboard` 50 项，从高到低；同分两人同为第 11 名、按用户名排序，下一名为 13；积分最低的两名与低分用户不在榜；用户 #5 的 `/api/me` 积分与榜上一致；未登录与登录界面都显示 50 行（名次/用户名/积分）；第 50 名用户赢一局 +10 后名次变为 49（与同分者并列，按用户名在前）。测完按约定删除这 52 名用户。
- 证据：`evidence/TS38-leaderboard.json`、`evidence/TS38-leaderboard-anon.png`、`evidence/TS38-leaderboard-logged-in.png`。

### TS-39 我的战绩：胜、负、和、总场数 — 达标
- C 与 E：开始前认输不计；C 胜→C 1/0/0/1；C 负→1/1/0/2；和→1/1/1/3；C 对局中离开→1/2/1/4；C 人机胜→2/2/1/5。E 最终 胜2负1和1总4。任何时刻胜+负+和=总；大厅“我的战绩”显示 胜2 负2 和1 总场数5；开始前离开不计。
- 证据：`evidence/TS35-39-53-results.json`（s39、leaveBeforeStart、uiStatsC）、`evidence/TS39-C-lobby-stats.png`。

### TS-53 象棋对局中主动离开房间按认输处理 — 不达标（产品缺陷）
- C 在界面点“离开房间”（确认框“对局进行中离开房间将判负，确定离开吗？”）回到大厅；E 页面未刷新出现“黑方胜 / 离开房间 / C 1000→990、E 1000→1010”；战绩各加一负一胜。对局结束后离开、开始前离开：积分战绩不变。人机局中离开：990、负 +1（`TS28-29-30-36-ai.json` afterLeaveAI）。离开后 C 可以创建新房间。
- **不符之处**：C 主动离开后，E 的画面上方红方玩家栏显示“红方 已断线”（用户名消失，状态标为“已断线”）。C 是主动离开房间、已不在房间中，并非断线保留；画面显示的状态与实际状态不符（规格把“已断线”定义为断线保留中的玩家）。积分、结果本身正确。见截图左上玩家栏。
- 证据：`evidence/TS53-E-sees-leave-result.png`、`evidence/TS35-39-53-results.json`（confirmDialog、eResult、after53、eAfterEndLeave、leaveBeforeStart、cCanCreate）、`evidence/TS28-29-30-36-ai.json`。

### TS-40 两人一手完整牌局 — 达标
- 造数指定牌堆、庄位 A（座位 0）：A 底牌 As Ah、B 7c 2d，公共牌 Ad Kc 9s / 4h / 3c。B 加入后自动开局：两人各只看到自己的底牌（A 的 state 中 B 的 holeCards=null，反之亦然）；庄家 A 下小盲 10、B 大盲 20，翻牌前 A 先行动（myOptions callAmount=10、minRaiseTo=40、remainingThisHand=990）。A 在界面上点“跟注 10”，B 过牌→翻牌 Ad Kc 9s；B 下注 40、A 加注到 120、B 跟注→转牌 4h；双方过牌→河牌 3c；B 下注 100、A 跟注→本手结束。每步底池=双方投入之和（40→80→200→280→380→480）。摊牌双方亮牌：A 三条、B 高牌，A 赢 480；deltas A +240、B −240，和为 0；余额 A 1240、B 760，A 重新登录后仍 1240。界面显示“当前行动”“庄家 座位 0”“本手剩余可投入 990”“底池 30”“翻牌前”、本人底牌与对方牌背。
- 证据：`evidence/TS40-hand.json`（pre、lfA、log、lastHand、balances、reloginA）、`evidence/TS40-A-preflop.png`、`evidence/TS40-B-preflop.png`（本手结果画面见 TS-43/TS-46 截图）。

### TS-41 牌型大小比较 — 达标
- 12 手，均造数指定牌、过牌/跟注到摊牌：同花顺>四条、四条>葫芦（四条在 B 手中，B 胜）、葫芦>同花、同花>顺子、顺子>三条、三条>两对、两对>一对、一对>高牌、同为一对比踢脚（A 踢脚胜 K）、2-6 顺子胜 A-5 顺子、公共牌成皇家顺双方平分、用一张底牌成两对胜一对：赢家与牌型名全部正确；每手 deltas 之和 0；最终余额 A 1180、B 820（10 胜 ×20、1 负、1 平）。
- 证据：`evidence/TS41-rankings.json`。

### TS-42 平分底池与零头 — 达标
- 三人（A 座 0 庄、B 座 1、C 座 2）：(b)(c) A 加注到 41、B、C 跟注，底池 123；B、C 同为 K 高顺子平分、A 不得：B（庄位左侧最近赢家）得 62、C 得 61；deltas −41/+21/+20，和 0。(a) 公共牌 5-9 顺子三人都用公共牌：三人各得 20，deltas 全 0。
- 证据：`evidence/TS42-43-49-results.json`（h2、h3）。

### TS-43 只剩一人时立即结束；结果展示 — 达标
- (a) 翻牌前 A、B 弃牌：本手立即结束，公共牌 0 张，C 赢 30 不亮牌（showdown 为空，A 看到的 C 底牌为 null）；(b) 翻牌后 B 下注 40、C 与 A 弃牌：公共牌只有 3 张，B 赢 100，不亮牌；(c) C 翻牌弃牌、A 与 B 摊牌：本手结果显示赢家 B“赢得 60（一对）”、A 与 B 的底牌与牌型、各人 −20/+40/−20，C 的底牌不显示。各手 deltas 和为 0。
- 证据：`evidence/TS43-a-A-view.png`、`evidence/TS43-c-TS49-A-showdown.png`、`evidence/TS42-43-49-results.json`（h4、h5、h6、h6ResultText）。

### TS-49 他人底牌与未发出的牌不发送到浏览器 — 达标
- 在 A 的浏览器记录 6 手全过程收到的 `/api/rooms/` 响应，并逐条检查：非 hand-complete 阶段的响应里不含 B、C 的底牌编码、也不含尚未发出的转牌/河牌编码；摊牌前其他座位 holeCards 全为 null；第 4 手（C 不亮牌胜）与第 6 手（C 弃牌）结束后仍不含 C 的底牌；摊牌者的底牌只在本手结束后出现；A 始终看到自己的底牌。发现泄露 0 处。
- 说明：页面按 `since` 轮询，未变化时返回 204，所以记录到的有内容响应为 23 条（覆盖每一手的各阶段变化）；测试同时以 A 的会话直接读取同一接口用于驱动对局，返回中同样没有他人底牌（例：`h4StateA` 中座 1、座 2 为 null）。
- 证据：`evidence/TS49-A-captured-responses.json`、`evidence/TS42-43-49-results.json`（leaks=[]、h4StateA）、`evidence/TS43-c-TS49-A-showdown.png`。

### TS-44 不合规的行动被拒绝 — 达标
- 三人桌第 2 手（庄座 0）：未轮到的 B 行动 422“还没轮到你行动”；A 需跟注时过牌 422“当前需要跟注，不能过牌”；翻牌无人下注时下注 19 → 422“加注额不足，最少加注到 20”，下注 20 接受；转牌 B 下注 40 后 C 加注到 79 → 422“最少加注到 80”，80 接受；本手结束展示期间行动 → 422“当前没有进行中的牌局”。每次被拒前后 toAct、底池、各人投入完全不变。A 并发两次“跟注”：一次 200、一次 422，A 投入只从 0 增到 20。
- 证据：`evidence/TS44-45-46-results.json`（t44、doubleCall）。

### TS-45 庄家按钮与盲注的移动 — 达标
- 连续 4 手（第 3～6 手）：庄位 1→2→0→1 顺时针；每手庄后第一位下 10、第二位下 20（如庄 1：座 2=10、座 0=20），翻牌前先行动者为大盲后第一位（三人时即庄位：1、2、0、1）；每手结束后自动开始下一手。
- 证据：`evidence/TS44-45-46-results.json`（t45）。

### TS-46 他人行动后不刷新即看到 — 达标
- B 页面全程不刷新：A 跟注后约 0.5 秒 B 画面“座位 0 本手投入”变为 20；翻牌发出约 0.9 秒后 B 画面公共牌显示 10♣ 7♠ J♣（与接口 Tc 7s Jc 一致）；A 弃牌约 0.8 秒后 B 画面 A 座位显示“已弃牌”；本手结束约 1 秒后出现“第 2 手结果”（赢家、数额、亮牌、各人输赢），座位余额同步更新。
- 证据：`evidence/TS46-B-sees-A-call.png`、`evidence/TS46-B-sees-flop.png`、`evidence/TS46-B-sees-result.png`、`evidence/TS44-45-46-results.json`（t46_*）。

### TS-52 对局不限时 — 达标
- 同时开着：象棋联机局（轮到红方）、人机局（轮到玩家）、德州两人桌（轮到座 0），全部不操作，12:41:08～12:46:08（UTC）每 30 秒取样 10 次：始终 playing/preflop、轮到原方，没有结果、没有自动过牌/弃牌、手数仍为 1；5 分钟后三方各走一步/跟注均 200。
- 证据：`evidence/TS52-no-timeout.json`（start、samples、chessMoveAfter/aiMoveAfter/pokerActAfter）。

### TS-47 余额为零或负数仍可入座并参与，输牌后继续变负 — 达标
- 直接改库把 A 的余额依次设为 1、0、−1、−5000：每次 A 都能加入德州房间（200）并被发牌（inHand=true），作为大盲已投 20，“本手剩余可投入”界面与接口均为 980（四种余额相同，未因余额变小）；指定牌使 A 过牌到摊牌输 20：余额变为 −19、−20、−21、−5020（deltas 和 0）；在 −5020 时赢一手 +20 → −5000。牌桌座位余额显示“-5,000”“-5,020”（红字带负号），大厅“德州筹码余额”显示“-5,000”，与 `/api/me` 一致；重新登录仍 −5000；象棋积分全程 1000 不变。
- 证据：`evidence/TS47-48-results.json`（r47、relogin、lobbyBal、chess）、`evidence/TS47-bal1-table.png`、`evidence/TS47-bal0-table.png`、`evidence/TS47-bal-1-table.png`、`evidence/TS47-bal-5000-table.png`、`evidence/TS47-neg-win-table.png`、`evidence/TS47-lobby-negative.png`。

### TS-48 每手每人最多投入 1000 — 达标
- A 余额 5、B 余额 100000：两人 maxRaiseTo 都为 1000（同额度，不论余额）。翻牌前 A 加注到 1001 被拒“超过本手可投入额，最多加注到 1000”；加注到 999 接受，allIn=false，剩余可投入 1；翻牌时 A 的 maxRaiseTo=1，加注到 2 被拒，加注到 1 接受后累计 1000、allIn=true、不再有 myOptions。另一手：A 投到 981（界面“本手剩余可投入”显示 19），B 全下 1000，A 跟注所需 19 恰等于剩余额，跟注被接受，A allIn=true、本手不再被要求行动，直接发完公共牌摊牌；A 输 → 余额 5−1000=−995，B 101000，deltas +1000/−1000。
- 证据：`evidence/TS48-boundary-999.json`、`evidence/TS47-48-results.json`（t48）、`evidence/TS48-after-raise-999.png`（显示剩余 19）。

### TS-50 一名真人加电脑玩家开局，电脑只做合法决策 — 达标
- A 独自入座：阶段“等待玩家”（phase=waiting），不发牌；在界面点“加入电脑玩家”后两人开始翻牌前。电脑座位带“电脑”标记与名字“电脑 1”。A 以跟注/加注/全下/过牌/弃牌多种行动打 10 手，再加 2 名电脑打 5 手，共 15 手：记录电脑 92 次行动，按状态变化核对（面对下注时未过牌、加注不小于最小额、本手投入不超过 1000），不合规 0 次，未卡住；每手 deltas（含电脑）之和均为 0；10 手后 A 余额 1000→−2280，恰等于 A 自己的净输赢 −3280；“电脑 1”座位结余 3280 = 其各手净输赢之和（加入时 0）；排行榜中没有电脑。
- 证据：`evidence/TS50-bots.json`、`evidence/TS50-alone-waiting.png`、`evidence/TS50-with-bot-LF009.png`、`evidence/TS50-three-bots.png`。

### TS-51 电脑玩家的加入、移出与满座 — 达标
- (2) 两手之间 A 加电脑、B 移出：都 200，移出后座位为空；再加入的“电脑 2”结余 0。(1) 第 2 手进行中 A 加电脑（200，新电脑 inHand=false，座位显示“下一手加入”），B 移出本手中的“电脑 2”（200，重复提交仍 200，leavingAfterHand=true，座位显示“本手结束后移出”且仍在本手）；本手按原参与者结算（含电脑 2，−20；新电脑不在 deltas），和为 0；下一手电脑 2 离座、新电脑 inHand=true。(3) 加电脑到 9 座：大厅“9/9 已满”、“加入”禁用；C 加入 409“房间已满”；再加电脑 409 `ROOM_FULL`。(4) 移出一名电脑后 8/9，C 加入 200，当手 inHand=false，下一手被发牌。
- 证据：`evidence/TS51-bots.json`、`evidence/TS51-during-hand-add-remove.png`、`evidence/TS51-lobby-9-of-9.png`、`evidence/TS51-TS58-full-table.png`。

### TS-54 德州一手进行中离开按弃牌处理 — 达标
- (a) 三人第 2 手：A 加注到 120，B、C 跟注，翻牌后 A 调用离开（204）：A 的座位立即为空，底池 360 仍在、eligibleSeats 只剩 B、C；B、C 打完，本手 deltas：A（seat=null）−120、B +240、C −120，和 0；A 余额 1010→890；房间仍在列表中。(b) A 重新加入（当手不在牌局中 inHand=false），在本手结束时离开：余额 890→890 不变。
- 证据：`evidence/TS54-poker-leave.json`。

### TS-58 桌面宽度下大厅、棋盘、牌桌内容完整可用 — 达标
- 1366×768 与 1920×1080 下分别打开大厅、象棋对局、满 9 座（2 真人 + 7 电脑）德州牌桌：`scrollWidth` 均等于视口宽度（无横向滚动）；大厅“创建房间”“加入”“退出登录”按钮全部在视口内；棋盘 90 点位、牌桌 9 个座位与“弃牌/跟注/加注/全下/加入电脑玩家/移出电脑玩家/离开房间”均完整可见（1366×768 时棋盘最下一行需纵向滚动，属正常页面滚动，内容可达）。LF-001～LF-009 对应内容均能在画面上读出（见各 LF 条目）。页面没有报错或调试信息（大厅正文不含 Error/stack/undefined/NaN）。
- 证据：`evidence/TS58-lobby-1366.png`、`evidence/TS58-lobby-1920.png`、`evidence/TS58-lobby.json`、`evidence/TS58-chess-1366.png`、`evidence/TS58-chess-1920.png`、`evidence/TS58-poker-9seats-1366.png`、`evidence/TS58-poker-9seats-1920.png`、`evidence/TS14-19-20-25-27-37-ui.json`（hs1366/hs1920）、`evidence/TS51-bots.json`（hs1366/hs1920）。

## 观感检查点

| 编号 | 结论 | 依据与证据 |
|---|---|---|
| LF-001 房间列表显示游戏类型 | 达标 | 每行“游戏类型”列为“中国象棋盲棋”或“德州扑克”。`evidence/TS07-B-lobby.png`、`evidence/TS12-A-join-R2-rejected.png`、`evidence/TS58-lobby-1366.png` |
| LF-002 已满象棋房间显示“已满” | 达标 | 2/2 行状态“已满”、“加入”禁用。`evidence/TS07-TS13-C-lobby-full.png` |
| LF-003 大厅显示象棋积分；负余额带负号 | 达标 | “象棋积分 1000”“德州筹码余额 -5,000”（红色带负号），与 `/api/me` 一致。`evidence/TS47-lobby-negative.png`、`evidence/TS06-before-logout.png` |
| LF-004 排行榜可读出名次、用户名、积分 | 达标 | 50 行，每行名次/用户名/积分。`evidence/TS38-leaderboard-anon.png` |
| LF-005 开局将帅正面、其余 30 枚背面且位置正确 | 达标 | 见 TS-14。`evidence/TS14-A-opening-1440.png`、`evidence/TS14-B-opening-1440.png` |
| LF-006 对局画面显示棋盘、双方用户名与执子颜色、轮到哪方 | 达标 | 上下玩家栏“用户名 红方/黑方”，右侧“轮到 红方”“我的执子”。`evidence/TS14-A-opening-1440.png` |
| LF-007 翻开或被吃后显示真实棋子名 | 达标 | 对方画面 2,2 显示正面“炮”；被吃列表“馬”。`evidence/TS27-black-sees-reveal-no-refresh.png`、`evidence/TS20-red-sees-captured-dark.png` |
| LF-008 对局结束双方显示结果 | 达标 | “红方胜 / 将死”“红方胜 / 困毙”“红方胜 / 认输”双方均显示。`evidence/TS25-TS34-mate-loser-view.png`、`evidence/TS25-mate-winner-view.png`、`evidence/TS31-stalemate-red.png` |
| LF-009 牌桌显示座位玩家（电脑可分辨）、公共牌、底池、当前行动者 | 达标 | 电脑座位带“电脑”标签；公共牌、底池、“当前行动”“庄家”。`evidence/TS50-with-bot-LF009.png`、`evidence/TS58-poker-9seats-1366.png`、`evidence/TS46-B-sees-flop.png` |

### TS-55 象棋断线：对局保留，重新登录后回到原对局 — 达标
- (a) 轮到 B 时关闭 A 的浏览器（之后不再用 A 的会话发请求）：B 走棋 200；约 10 秒后 B 画面显示 A“已断线”（players 中 A connected=false），对局仍 playing。(b) A 在新浏览器上下文从登录页登录，直接被带到原房间 `/rooms/{id}`，看到断线期间 B 走的“红方 0,3→0,4，翻开为红炮”，轮到 A（黑方），A 走棋 200。(c) 新局中 A 断线后 B 认输：B 负，A 990→1000、B 1010→1000。(d) 再一局 A 断线后 B 离开房间：原因 left，B 负；读库确认最终 A 1010（胜2负1）、B 990（胜1负2）。(e) C 人机局走一步、电脑应着后关闭浏览器，等待 62 秒后登录：直接回到原人机房间，棋盘与断线前完全相同（moveCount=2），仍 playing、轮到红方、无结果，C 继续走棋 200。
- 证据：`evidence/TS55-57-chess.json`（a_*～e_*）、`evidence/TS55-a-B-sees-A-disconnected.png`、`evidence/TS55-b-A-back-in-room.png`、`evidence/TS55-e-C-back-ai-room.png`、`evidence/TS55-d-ratings-db.json`。

### TS-56 德州断线：轮到时等待，之后各手暂不发牌，回来后继续 — 不达标（产品缺陷）
- 行为部分均符合预期：(a) 第 2 手轮到 X（座 0）时关闭 X 的浏览器：约 10 秒后 Y 画面 X 座位与成员列表显示“已断线”；30 秒后仍轮到 X、仍 preflop、X 未弃牌（`after30s`）。(c) Y 离开房间：按弃牌处理（座位清空，本手结算 Y −10），deltas 和 0。(d) X 从登录页登录直接回到原房间 `/rooms/{id}`，仍是座 0、仍轮到 X（myOptions 存在），行动 200。(e) X 在已弃牌的一手中断线后，下一手（第 3 手）X 保留座位、inHand=false、余额不变，第 3 手由 Z 与电脑 2 人进行；X 重新登录后第 4 手 inHand=true。(f) 只剩真人 P、Q、R，P 断线后 Q、R 离开：之后 60 秒内每 10 秒检查一次，该房间始终在大厅列表（接口与界面），P 重新登录直接回到原房间、仍在座 0。
- **不符之处 1**：(f) P 回到牌桌时，牌局阶段显示“等待玩家 · 第 1 手”，但桌面中央仍显示“底池 30”、P 座位“本手投入 10”——此时没有进行中的牌局，底池与本手投入显示的是上一手的数，与实际状态不符。见 `evidence/TS56-f-P-back-at-seat.png` 桌面中央与下方座位。
- **不符之处 2**：(e) 断线中的真人 X 的座位同时显示“已断线”与“下一手加入”。按 H-17/FR-075，X 断线期间下一手不会被发牌，只有回来后才参与；“下一手加入”与实际不符（技术方案中此文字用于手牌中加入的电脑玩家）。见 `evidence/TS56-e-X-seat-kept-not-dealt.png` 右下座位。
- 证据：`evidence/TS56-poker-disconnect.json`（a～d）、`evidence/TS56-ef-57poker.json`（e、f）、`evidence/TS56-a-Y-sees-X-disconnected.png`、`evidence/TS56-d-X-back.png`、`evidence/TS56-e-X-seat-kept-not-dealt.png`、`evidence/TS56-f-room-still-listed.png`、`evidence/TS56-f-P-back-at-seat.png`。

### TS-57 对局中退出登录按断线处理 — 达标
- 象棋：A 在对局页点“退出登录”回到大厅；B 读到 A connected=false，对局仍 playing、无结果、成员保留 A；A 从登录页登录后直接回到原房间，执子不变，双方积分不变（1000）。德州：S 手牌中点“退出登录”，T 读到 S connected=false、S 未弃牌仍 inHand；S 重新登录直接回到原牌桌座 0、未弃牌，余额不变（1000）。
- 证据：`evidence/TS55-57-chess.json`（t57_*）、`evidence/TS57-chess-relogin-back.png`、`evidence/TS56-ef-57poker.json`（t57、t57_back）、`evidence/TS57-poker-relogin-back.png`。

## 未申报的自定事项

无。操作中看到的行为（认输/离开前的确认框、房主离开后的房主显示、排行榜 10 秒刷新、“加注到”步长与滑杆、走子后提和失效、未登录访问房间页跳登录等）均已在实现报告“实现中自定的事项”中列出，或在规格/测试计划中有写。

## 观察（不判达标或不达标）

- 手机竖屏宽度（390）：大厅（scrollWidth 578）、象棋对局（635）、德州牌桌（516）都出现横向滚动，顶部栏与大厅说明文字被挤压。意图假设 A1（已确认）与锁定测试计划“视口”一节把产品限定为桌面浏览器、手机竖屏不作判定，因此本轮只记录、未判不达标；如 G4 认为手机竖屏属于常用视口，请决定是否纳入。证据：`evidence/TS01-lobby-390.png`、`evidence/OBS-chess-390.png`、`evidence/OBS-poker-390.png`、`evidence/TS01-04-results.json`（hs390）、`evidence/TS14-19-20-25-27-37-ui.json`（hs390）、`evidence/TS51-bots.json`（hs390）。
- 有断线保留玩家的房间会一直留在大厅列表（如测试中断线后未回来的账号的房间显示“2/2 已满”），符合 FR-017/H-6 的“断线保留”规则，仅记录。
- 测试环境中同时有其他使用者的房间（房主 waychow），不影响判定。

## 冒烟的挑选与确认

- 候选：未挑选。本次端到端用例只有一条整体命令 `npm ci && npm run test:e2e`（运行全部端到端用例），不是能单独、短时运行的单条主路径用例；仓库副本中没有端到端用例文件可供按名称挑出单条命令。
- 实现报告没有“冒烟用例更新”；项目尚无冒烟集（`.ai-delivery/smoke/` 不存在），无需确认或去掉的用例。

## 汇总

- 场景：58 条，达标 56 条，不达标 2 条（TS-53、TS-56，均为产品缺陷：画面显示的状态与实际不符），无法验证 0 条。全部为高、中风险，全部亲手验证，无抽查。
- 观感检查点：9 条全部达标。
- 按意图验收标准：AC-1～AC-10、AC-14 达标；AC-11、AC-12（含 TS-53）与 AC-13（含 TS-56）不达标（产品缺陷）。

---

# 第 2 轮（重测）

- 测试环境：`AIDH_SERVICE_DEONGAME_URL`（cand-23e1c0ed4a71），候选 `de706e2d5e9bf90b7100623a4591b154d5d39392`（缺陷修复 S13 之后）。
- recheck：AC-11、AC-12、AC-13（上一轮不达标，原因分别在 TS-53、TS-56）。本轮只重验这三条验收标准：完整重做不达标的 TS-53、TS-56；这三条下上一轮已达标的其余场景（TS-31～34、35、36、38、39、06、40～46、49～52、54、57、58）沿用上一轮结论，另抽查 TS-31、TS-35、TS-40 作回归核对（标明为抽查）。AC-1～AC-10、AC-14 与观感检查点 LF-001～LF-009 沿用第 1 轮结论，不重做。
- 方式同第 1 轮：仓库外 `/tmp/qa` 临时 Playwright 脚本；每个场景新注册独立账号；造数口令只从环境变量读取。
- 实现报告新增“实现中自定的事项”第 10 条（离开者显示用户名与“已离开”标签），本轮据此判定，不记为未申报。

## 第 2 轮逐条结论

### TS-53 象棋对局中主动离开房间按认输处理（第 2 轮重做）— 达标
- 预期：对局中离开者负、对方胜、原因“离开房间”；对方不刷新看到结果；离开者 1000→990、对方 1000→1010，战绩各 +1 负/+1 胜；开始前、结束后离开不改积分战绩；人机局中离开 −10、负 +1；离开后可进其他房间；对方画面上离开者不得显示为“已断线”（上一轮缺陷），按实现报告自定事项 10 显示用户名与“已离开”。
- 操作：新注册 C、E；C 建联机房间、E 加入，两人在各自浏览器点“开始”；C 在界面点“离开房间”，确认框文字“对局进行中离开房间将判负，确定离开吗？”，确认后回到大厅。
- 看到：E 页面未刷新出现“黑方胜 / 离开房间 / twgubi2f3q 1000 → 1010（+10）、tnkjz7w2d1 1000 → 990（-10）”；E 画面上方红方玩家栏为“tnkjz7w2d1 红方 已离开”，13 秒后（超过 10 秒断线判定）仍为“已离开”，不再出现“已断线”；接口 `chess.players` 中离开者 `left=true`，`members` 只剩 E。C 大厅显示积分 990、负 1、总场数 1；E 积分 1010、胜 1。C 随后创建新房间 201。结束后 E 离开：积分仍 1010。开始前 G 离开：F、G 均 1000、0 场。人机局 J 离开：990、负 1（另一人机账号离开后立即读 `/api/me` 仍为 1000，稍后再读为 990、负 1，见观察）。
- 证据：`evidence/R2-TS53-1-E-playing-before-leave.png`、`evidence/R2-TS53-2-E-after-C-left-1440.png`、`evidence/R2-TS53-3-E-after-13s-1440.png`（左上玩家栏“已离开”、右侧结果卡）、`evidence/R2-TS53-4-E-after-C-left-390.png`、`evidence/R2-TS53-5-C-lobby-after-leave.png`（右上 990、负 1）、`evidence/R2-TS53-results.json`（confirmDialog、eStateAfter、eState13s、meC、meE、cCreateNew、meEAfterLeave、beforeStart）、`evidence/R2-TS53-ai-leave.json`、`evidence/R2-TS53-ai-leave-first-user-later.json`。

### TS-56 德州断线：轮到时等待，之后各手暂不发牌，回来后继续（第 2 轮重做）— 达标
- 预期：(a)(c) 轮到断线者时该手一直等待、不自动过牌/弃牌，其他人看到“已断线”；(c) 他人离开按弃牌；(d) 断线者回来看到当前状态、仍轮到他、可行动；(e) 下一手开始时仍断线则保留座位、不发牌，回来后再下一手参与；断线中的座位不得显示“下一手加入”（上一轮缺陷）；(f) 只剩断线真人时房间不关闭、始终在列表中，回来仍在原座位；牌局阶段为“等待玩家”时不得显示上一手的底池与本手投入（上一轮缺陷）；每手输赢之和为 0。
- (a)～(d)：新注册 X、Y、Z 进同一德州房间（各开浏览器页面）。第 2 手翻牌前 3 人在手、轮到 X（座 0）时关闭 X 的浏览器：11 秒后 Y 画面成员列表与 X 座位显示“已断线”“行动中”；再等 30 秒仍 preflop、仍轮到 X、X 未弃牌。Y 在界面点“离开房间”（确认后回大厅）：Y 座位清空，X、Z 仍在手，仍轮到 X。X 从登录页登录，直接回到 `/rooms/{id}`，画面“轮到你行动”、“跟注 10”、本手剩余可投入 990（1000−已投 10），跟注 200。本手结算：X −20、Y（离开）−20、Z +40，和 0；Y 余额 990→970。
- (e)：新注册 X、Z 加 1 名电脑。第 2 手轮到 X 时 X 弃牌，然后关闭 X 的浏览器；X 被判断线后 Z 打完本手。第 3 手：X 保留座 0，`inHand=false`、`connected=false`、余额不变（1000），本手由 Z 与电脑进行；Z 画面中 X 座位显示“余额 1,000 / 本手投入 0 / 已断线”，**没有“下一手加入”**。X 登录后直接回到原房间，自己座位显示“下一手加入”（此时已在线，下一手确会发牌，与实际一致）；第 4 手 X `inHand=true` 被发牌。
- (f)：新注册 P、Q、R（只有真人）。第 2 手中关闭 P 的浏览器，Q 画面显示 P“已断线”；Q、R 依次在界面点“离开房间”。Q 在大厅每 10 秒查看一次、共 60 秒：该房间始终在接口与界面列表中（房主 P、1/9、可加入）。P 登录后直接回到 `/rooms/{id}`、仍坐座 0；画面阶段“等待玩家 · 第 2 手”，**底池 0**、无公共牌、P“本手投入 0”，当前行动/庄家/本手剩余可投入均为“—”，右侧“第 2 手结果”列出 P +20、Q −20、R 0（和 0）；接口 `pots=[]`、`board=[]`、`committedThisHand=0`，与画面一致。P 余额 1030。
- 证据：`evidence/R2-TS56-abcd.json`、`evidence/R2-TS56-a0-Y-before-X-disconnect.png`、`evidence/R2-TS56-a-Y-sees-X-disconnected.png`（右下 X 座位“已断线 行动中”）、`evidence/R2-TS56-d-X-back-1440.png`（右侧“轮到你行动”）、`evidence/R2-TS56-ef.json`（e.nextHand、e.zSeatXText、e.xSeatOwnText、e.handAfterReturn；f.listChecks、f.pBack、f.pTableText、f.pBackLastHand）、`evidence/R2-TS56-e-Z-sees-X-disconnected-next-hand.png`（右下 X 座位只有“已断线”）、`evidence/R2-TS56-e-X-back-1440.png`、`evidence/R2-TS56-e-X-dealt-again.png`、`evidence/R2-TS56-f-Q-sees-P-disconnected.png`、`evidence/R2-TS56-f-Q-lobby-room-listed-60s.png`（列表末行房主 thg3jiypor）、`evidence/R2-TS56-f-P-back-at-seat-1440.png`（桌面中央“底池 0 / 等待玩家”）、`evidence/R2-TS56-f-P-back-at-seat-390.png`。

### 回归抽查（AC-11/12/13 下上一轮已达标的场景，抽查，结论仍沿用第 1 轮）
- TS-31 将死（抽查）：联机局用造数入口设残局（红帅 3,0、红车 0,8 与 8,7，黑将 4,9，轮红），红方在界面点“8,7 红车”→“8,9 空”。双方画面不刷新均显示“红方胜 / 将死 / 红 1000 → 1010（+10）、黑 1000 → 990（-10）”；`result.reason=checkmate`、`settled=true`；战绩红胜 1、黑负 1（同时覆盖 TS-35 的积分与战绩）。与预期一致。证据：`evidence/R2-TS31-mate-red-view.png`、`evidence/R2-TS31-mate-black-view.png`、`evidence/R2-TS31-35-regression.json`。
- TS-40 两人一手（抽查）：两人都只过牌/跟注，阶段依次 preflop→flop→turn→river→hand-complete；摊牌一对 3 胜高牌，底池 40 归赢家，−20/+20 和 0，余额 980/1020；画面“本手结束 · 第 1 手”、5 张公共牌、“第 1 手结果”列出双方底牌与牌型。证据：`evidence/R2-TS40-B-river.png`、`evidence/R2-TS40-B-hand-result.png`、`evidence/R2-TS40-regression.json`；另 TS-56 第 2 手三人摊牌（一对 Q 胜一对 5，含离开者 −20，和 0）见 `evidence/R2-TS56-abcd.json` handResult。
- 抽查未发现回归。

## 第 2 轮按验收标准的结论

| 验收标准 | 结论 | 依据 |
|---|---|---|
| AC-11 | 达标 | TS-53 第 2 轮重做达标；TS-31（本轮抽查）、TS-32～34 沿用第 1 轮达标 |
| AC-12 | 达标 | TS-53 第 2 轮重做达标；TS-35（本轮随 TS-31 抽查）、TS-36、38、39、06 沿用第 1 轮达标 |
| AC-13 | 达标 | TS-56 第 2 轮重做达标；TS-40（本轮抽查）、TS-41～46、49～52、54、57、58 沿用第 1 轮达标 |

## 第 2 轮未申报的自定事项

无。离开者显示“已离开”已列入实现报告“实现中自定的事项”第 10 条；回到牌桌的断线者自己座位显示“下一手加入”与其下一手确会被发牌一致，属已有标签。

## 第 2 轮观察（不判达标或不达标）

- 手机竖屏宽度（390）：象棋对局页（scrollWidth 654）与德州牌桌（516）仍有横向滚动，象棋右侧栏被挤成竖排文字（`evidence/R2-TS53-4-E-after-C-left-390.png`、`evidence/R2-TS56-f-P-back-at-seat-390.png`）。与第 1 轮相同：已确认的意图假设 A1 与锁定测试计划把产品限定为桌面浏览器，本轮仍只记录，请 G4 决定是否纳入。
- 人机局中离开房间后立即读 `/api/me`，有一次仍为离开前的 1000、0 场，稍后再读为 990、负 1（`evidence/R2-TS53-results.json` aiMe 与 `evidence/R2-TS53-ai-leave-first-user-later.json`）；另一次立即读即为 990。最终结果正确，测试计划未规定写入时延，仅记录。

## 第 2 轮冒烟的挑选与确认

- 候选：未挑选，理由同第 1 轮（端到端用例只有整体命令 `npm ci && npm run test:e2e`，不是可单独短时运行的单条主路径）。
- 缺陷修复 S13 的实现报告没有“冒烟用例更新”；项目尚无冒烟集，无需确认或去掉的用例。

## 第 2 轮汇总

- 重验 3 条验收标准（AC-11、AC-12、AC-13）：达标 3，不达标 0，无法验证 0。重做场景 TS-53、TS-56 均达标（高风险，亲手验证）；抽查 TS-31、TS-35、TS-40 无回归。
- 其余验收标准 AC-1～AC-10、AC-14 与观感检查点 LF-001～LF-009 沿用第 1 轮结论（均达标）。
