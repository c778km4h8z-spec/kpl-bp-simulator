# 修复与联机后续计划

日期：2026-11-16。执行者：**grokbot**。来源：`docs/AUDIT-2026-09-29.md` 中尚未处理的问题，以及 v4 联机首版之后的后续项。

已完成、不在本计划内的：测试入口在 root 容器下可运行；对弈界面 v4；联机首版（房间、席位、服务器校验、撤销申请、限时、重连）；英雄卡键盘操作；输入框内 Ctrl+Z；导出复制的误报。见 README「v4 对弈界面与联机对战」。

## 开工前必读

- 先读仓库根目录 `AGENTS.md`（规则 1–19），尤其是：
  - 改 BP 规则前后都跑全部测试；
  - 修 Bug 必须新增能复现它的回归测试；
  - 不得删除、跳过或弱化已有测试；
  - 第 19 条：BP 流程变了要同步 `shared/bp-rules.js` 和 `shared/heroes.js`。
- **基线分支**：`claude/bp-simulator-improvements-ij7mqf`；合并进 `main` 之后改用 `main`。每批从基线（或上一批的分支）新开分支，命名 `grokbot/<批次号>-<简称>`，例如 `grokbot/a1-series-order`。
- **一批一个分支、一次提交**：中文提交信息，推送分支，不开 PR，不合并，不部署。
- **测试命令**：
  - 全部：`npm test`（浏览器套件 + Node 房间逻辑）；
  - 单个套件：`KPL_TEST_SUITE=<套件> node --test tests/regression.test.mjs`；
  - 房间逻辑：`npm run test:room`。
  - 环境里装了 Playwright 会自动使用；否则用本机 Chrome，可用 `CHROME_PATH` 指定。
- **当前基线**：浏览器 123/126，失败 3 项见 A3；Node 房间 14/14。每批完成后，除了本批要修的项，失败数不得增加。
- **实施记录**：写在本文件对应批次的「实施记录」小节。内容包括：做了什么、新增/修改的测试与通过数、与计划的差异、对联机的影响。
- **回报格式**：分支、提交号、改动文件、测试命令与通过/失败数、与计划的差异、风险。

## 分工与顺序

| 批次 | 内容 | 依赖 | 执行者 | 分支 | 状态 |
|---|---|---|---|---|---|
| A3 | 查清 3 项失败测试 | — | grokbot | `grokbot/a3-failing-tests` | 已完成 |
| A1 | 单机按顺序推进，消除跳局重复选用 | — | grokbot | `grokbot/a1-series-order` | 已完成 |
| A2 | 存档/导入的语义校验与原子替换 | A1 | grokbot | `grokbot/a2-state-validation` | 已完成 |
| A4 | 保存失败的提示与损坏存档处理 | A2 | grokbot | `grokbot/a4-save-errors` | 已完成 |
| B1 | 队伍身份与蓝红方分离、录入胜负、BO7 结束（单机） | A2 | grokbot | `grokbot/b1-team-identity` | 已完成 |
| B2 | 联机房间接入队伍身份、选边、胜负 | B1 | grokbot | `grokbot/b2-online-series` | 已完成 |
| D1 | 联机回看已完成对局（只读） | B2 | grokbot | `grokbot/d1-online-review` | 已完成 |
| D2 | 联机体验：对手掉线提示、创建房间限流、观战标识 | B2 | grokbot | `grokbot/d2-online-polish` | 已完成 |
| C1 | 未核实英雄在评审中保持中性 | A3 | grokbot | `grokbot/c1-neutral-profiles` | 已完成 |
| C2 | 职业数据按赛事/版本分别衰减 | C1 | grokbot | `grokbot/c2-patch-decay` | 已完成 |

- A3 可以和 A1 并行，两者改的文件不重叠。
- 其余批次按表中依赖顺序做，后一批在前一批的分支上继续。
- C 组改的是评分模型。用户已在 2026-11-16 要求写进计划，算作 `AGENTS.md` 第 12 条要求的明确授权。

---

## A3 查清 3 项失败测试

**现象**（基线就失败）：

1. `ownership｜真实阵容的未解决并发冲突进入独立账本`（`tests/suites.js:1171`）：预期出现职责冲突，实际返回 `naturally-resolved`。
2. `phase｜真实前期阵容与后期阵容形成阶段交叉且蓝红对称`（`tests/suites.js:793`）：报错「后期阵容没有取得后期兑现优势」。
3. `legacy｜原结构倾向兼容入口`（`tests/suites.js:1207` → 页面里的 `runProbabilityCalibrationTests()`）：`standard-close` 等用例的区间不符合预期。其中「狄仁杰应为 notImported」的旧断言已经与当前数据（exact）不一致。

**规则**

- 逐项判断属于哪一类，并在实施记录里写出证据（相关数据、中间分数）：
  - (a) 测试预期已经过时，原因是数据更新了；
  - (b) 模型行为退步了。
- (a) 类：更新预期，并写明产品依据，例如「2026-07-21 起狄仁杰职业数据为 exact」。不得放宽阈值、不得删除断言。保留规则不变量（蓝红对称、账本闭合、有界）。
- (b) 类：修模型，不改测试。

**验收**：3 项全部通过，其他测试不受影响，每项都有原因说明。

**测试**：`npm run test:ownership`、`npm run test:phase`、`npm run test:probability`，最后跑 `npm test`。

**实施记录**：

三类都是 (a) 测试预期过时，不是模型退步。对照 `3fa1ac0`（手工校准前）与 `d6f7037`（加入 `HERO_MECHANIC_MANUAL_CALIBRATION` 与最近一年 KPL 窗口）后，职责算法、`realized = potential * (0.7 + 0.03 * readiness)` 和时间窗比较符都没有改；失败从这一笔数据更新开始，且与当前 HEAD 的中间分数一致。

1. 职责并发。校准前 `side-objective-presence` 为 `unresolved`，处罚约 `-0.0077`：司空震同时是边线 6.90 与资源 4.97 的个人第一，团队聚合仍过阈值，替补补不满。校准后司空震（hybridMage）资源升到 5.80，边线第一换成姬小满 6.8，两人不同，状态变为 `naturally-resolved`，`dutyConcurrency` 为 0。阈值 5.2 / 5.05 未放宽。断言改为这两名主责、都过原来的阈值、处罚精确为 0、不是绝对缺口、账本仍闭合。合成矩阵里的未解决冲突用例没有改。
2. 时间窗。旧样本校准前后期兑现：蓝前期 6.001 > 红前期 5.431，红后期 5.812 > 蓝后期 5.354。校准后蓝后期升到 6.277（狂铁后期 7.24、公孙离后期 7.34、裴擒虎后期仍有 7.09），红后期仍是 5.812（孙膑前期 7.26 高于后期 6.56，露娜后期 5.35）。公式未变，是曲线数据变了。样本换成当前已核实、曲线仍分属前后期的阵容：蚩奼/裴擒虎/不知火舞/公孙离/钟馗 对 曹操/阿古朵/海诺/后羿/庄周。前期 6.117 > 5.617，后期 6.727 > 5.657。比较仍是严格大于，蓝红互换和换序不变量保留。
3. 结构倾向。校准前 `runProbabilityCalibrationTests` 为 15/15，`standard-close` 在 45–55、`moderate-defect` 在 55–65。校准后展示值是 60 与 71（收缩前点估计约 59.96 与 70.67；分差约 +7.19 与 +18.17，主要来自基础结构和后羿保护联动、资源冲突）。区间没有放宽，改成精确等于 60 与 71，职业闭环和「双方均具备职业级闭环」仍在。狄仁杰：`Di Renjie` 映射后春季赛 47 次选用 + 夏季赛 13 次选用，窗口 `2025-07-21` 至 `2026-07-21`，样本 60，状态 `exact`。旧的 `notImported` 断言改成 exact、样本 60、窗口结束日 2026-07-21。

与计划的差异：没有改评分模型。职责用例标题改成校准后的结论，避免名称仍写「未解决冲突」。对联机无影响。

---

## A1 单机按顺序推进，消除跳局重复选用

**问题**：先在 G2 选廉颇，再回 G1 也能选廉颇，两局同时保留。原因是 `usedByTeamBefore()`（`index.html:1677`）只检查当前局之前的对局，而 `setGameIndex()`（`index.html:2010`）允许进入任意一局。

**规则**（产品决定，2026-11-16）：

- 单机和联机一致：**只有前面各局都已完成，才能进入后一局**。
- 已完成或更早的局可以随时回去查看；在那些局里仍可重选 Ban、调整分路（已有功能）。
- 点击还不能进入的局：标签显示为锁定，并提示「请先完成第 N 局」，不切换。
- 「强制进入下一局」保留（会把本局标记为完成）。被强制完成的局里没选的空位保持空。
- 重选更早一局的 Ban 时，若新 Ban 的英雄在**本局**已被选用，继续按现有规则拒绝。Ban 不影响跨局限制，无需额外处理。
- 在 `shared/bp-rules.js` 新增 `findSeriesConflicts(state)`：返回普通局里同一方跨局重复选用的英雄清单 `[{team, hero, games:[i,j]}]`。G7 巅峰对决不参与。A2 和服务端都会复用它。

**改动文件**：
- `index.html`：`setGameIndex`、`renderTabs`（锁定样式）；
- `shared/bp-rules.js`：新增函数；
- `tests/suites.js`。

**验收与测试**：
- 新增回归测试：复现审计里的路径（先点 G2 → 完成 4 个 Ban → 蓝方选廉颇 → 回 G1），断言无法进入 G2，且不会出现重复选用。
- 新增 `findSeriesConflicts` 的单元断言：放在 parity 套件，或在 `tests/room.test.mjs` 新增用例。
- 跑 `npm run test:bp`、`npm run test:parity`、`npm run test:room`，最后跑 `npm test`。

**实施记录**：

按 2026-11-16 的产品规则实现。只有更早的每一局都已完成，才能进入后面的局；已完成或更早的局可以回去查看，重选 Ban 和调整分路仍走原来的规则。点还不能进的局只加锁定样式并提示「请先完成第 N 局」，不切换。强制进入下一局仍会把当前局标成完成，没选的空位保持空。`shared/bp-rules.js` 新增 `findSeriesConflicts`：普通局里同一方跨局重复选用，返回 `[{team, hero, games:[i,j]}]`，每局都与第一次选用配对；G7 巅峰对决、Ban、同一局内重复都不计入。

与计划的差异：服务端本来就调用共享的 `nextGame`，所以那里也在当前局已完成、但更早有未完成局时返回 `previous-game-incomplete`。单机 `goToNextGame` 用同一条件。联机点标签时，若更早的局没完成，先提示顺序，否则仍是「联机对局按顺序进行，由房间统一切换。」回看已完成的局留给 D1。两条旧测试原先用 `setGameIndex` 直接跳局：撤销用例改成强制完成后再进下一局；重置用例用 `replaceState` 把 `gameIndex` 放到 G7，因为界面不再允许跳局。`findSeriesConflicts` 的单测放在 `tests/room.test.mjs`。

测试：`npm run test:room` 15/15；`npm run test:bp` 浏览器 31/31；`npm run test:parity` 浏览器 3/3；`npm test` 浏览器 127/127，Node 143/143，失败 0。对联机的影响只是服务端拒绝「当前局已完成但前面有洞」的 `next-game`；按顺序打完再进下一局的房间不变。

---

## A2 存档/导入的语义校验与原子替换

**问题**：`normalizeState()`（`index.html:1602`）只修整数据形状，不验证比赛状态：

- `stepIndex=0.5` 会让渲染报错；
- `stepIndex=20` 配合空阵容会被当作已完成；
- 同一英雄同时被 Ban 和 Pick、同队两人同一分路，这些状态都会被接受。

**规则**：

- 先校验，再替换。在 `index.html` 新增 `validateState(raw)`，返回 `{ok, errors:[中文说明]}`。对 `normalizeState` 之后的结果检查：
  1. `gameIndex`、`stepIndex` 是整数，且在范围内；
  2. 每局已填的 Ban/Pick 槽与「已经过的步骤」一一对应：步骤号小于 `stepIndex` 的槽可以有值，也可以是空（空 Ban 或强制完成）；**步骤号大于等于 `stepIndex` 的槽必须为空**；
  3. 普通局内，同一英雄不能既被 Ban 又被 Pick，也不能被选两次；巅峰局不检查；
  4. 同一队里，两人不能是同一分路；
  5. 同队同一局最多一个元流形态；
  6. 跨局重复用 A1 的 `findSeriesConflicts`；
  7. `gameIndex` 之前的局必须全部 `complete`（A1 的顺序规则）。
- `importState()`（`index.html:4828`）：校验失败时整体拒绝、原状态不变，并列出前几条错误；校验通过才替换并保存。
- `loadState()`（`index.html:1593`）：启动时校验失败，就把原始文本另存到 `wzry-kpl-bp-simulator-v1-broken`，用全新状态启动，并提示「本地存档损坏，已另存并重新开始」。不得白屏。
- 在 `shared/bp-rules.js` 实现同样的 `validateState`，供服务端在 B2 使用。parity 套件新增对照：用一组手写的非法状态和随机生成的合法状态，比较两边的 `ok` 与错误码，两边结论必须一致。

**改动文件**：`index.html`、`shared/bp-rules.js`、`tests/suites.js`。

**验收与测试**：
- 审计列出的 3 个坏存档各写一个回归测试，均被拒绝且原状态不变。
- 现有导入测试全部通过。
- 跑 `npm run test:import`、`npm run test:bugbash`、`npm run test:parity`，最后跑 `npm test`。

**实施记录**：

`validateState` 在页面和 `shared/bp-rules.js` 各有一份，返回 `{ok, errors:[{code, message}]}`。先检查原始 `gameIndex`、`stepIndex` 是不是范围内的整数，再在形状修复后的结果上检查：已走步骤之后的槽必须为空，步骤走完却还有空 Pick 的局拒绝（这就是 `stepIndex=20` 的空阵容），普通局不能禁选重叠、重复选用或同队多个元流形态，同队不能有两人同一分路，前面的局必须已完成，跨局重复用 `findSeriesConflicts`。导入失败不替换状态，提示前 3 条中文原因。启动时校验失败或 JSON 无法解析，把原文写到 `wzry-kpl-bp-simulator-v1-broken`，删掉原键，用新局启动。提示延后到 `toast` 可用之后，避免启动阶段抛错白屏。

与计划的差异：巅峰局继续允许重复英雄和多个元流形态，否则现有 G7 合法存档无法导入。`stepIndex=999` 按「先校验再替换」整份拒绝，不再钳制成已完成；未知英雄和非法分路在步骤本身合法时仍由形状修复清掉。错误码对照放在 parity。服务端本批不调用校验，留给 B2。

测试：`npm run test:import` 浏览器 7/7；`npm run test:bugbash` 浏览器 10/10；`npm run test:parity` 浏览器 4/4；`npm test` 浏览器 130/130，Node 146/146，失败 0。联机房间行为不变。

---

## A4 保存失败的提示与损坏存档处理

**问题**：`save()`（`index.html:1658`）直接调用 `localStorage.setItem`，没有 try/catch。容量不足、隐私模式、权限被拒时会抛异常，用户没有任何提示。

**规则**：

- `save()` 用 try/catch 包住。失败时提示「本地保存失败，刷新后可能丢失进度，建议先导出」；同一会话里同类提示最多出现一次。函数返回 `true/false`。
- `loadState` 读取时的异常同样捕获（A2 已处理损坏的存档内容，这里处理读取本身出错）。
- 页面其他直接读写 localStorage 的地方（图片模式、音量、联机 clientId 与队名）统一改用 `safeStorageGet/Set`，这两个函数已在联机代码里定义。

**验收与测试**：
- 新增回归测试：把 `localStorage.setItem` 换成会抛错的函数，然后执行一次 Ban；断言出现提示、BP 状态照常推进、页面不报错。
- 跑 `npm run test:bugbash`，最后跑 `npm test`。

**实施记录**：

`save()` 捕获 `localStorage.setItem` 的异常，失败返回 `false`，成功或联机跳过返回 `true`。同一会话只提示一次「本地保存失败，刷新后可能丢失进度，建议先导出」。读取异常仍由 A2 的 `loadState` 捕获，不会白屏。图片模式、贴图路径、音量改用已有的 `safeStorageGet/Set`；联机 clientId 和队名本来就在用它们。内置手工测试恢复存档时的写入也包进 try/catch。

测试：`npm run test:bugbash` 浏览器 11/11；`npm test` 浏览器 131/131，Node 147/147，失败 0。联机协议不变。

---

## B1 队伍身份与蓝红方分离、录入胜负、BO7 结束（单机）

**问题**：状态里只有 `teams.blueName/redName`，各局用颜色 `blue/red` 存阵容，跨局英雄限制也是按颜色累计。因此换边以后，已用英雄会算到另一支队伍头上；`winner` 字段也从未被使用。

**规则**（产品决定，2026-11-16）：

- **状态版本升到 4**：
  - `teams: {A:{name}, B:{name}}`；
  - 每局新增 `sides: {blue:"A"|"B", red:"A"|"B"}`，`winner: "A"|"B"|null`。
  - 阵容仍按颜色存在 `game.blue/red`，所以 BP 流程与现有界面基本不用改。
- **v3 旧存档迁移**：每局 `sides={blue:"A",red:"B"}`；`blueName→A`、`redName→B`；`winner` 保留 null。
- 跨局「己方已用」改为按队伍累计：用 `sides` 把每局的颜色换算成队伍。`usedByTeamBefore`、`shared/bp-rules.js` 的 `usedByTeamBefore`、`findSeriesConflicts` 一起改。
- **录入胜负**：一局 BP 完成后，可以在本局的结果区选「A 胜 / B 胜」，可以修改。
- **选边**：G2 起默认由上一局的败方选边，界面提供「换边」按钮，进入下一局前确认。
- **系列赛结束**：任一队先拿到 4 胜，系列赛结束，后续局锁定并提示。G7 巅峰对决只在 3:3 时进行。
- 顶部局数标签显示比分，例如「A 2 : 1 B」。
- `teamLabel(color)` 改为返回该局对应队伍的名称。赛训评审、导出等仍按颜色取阵容，不用改。

**改动文件**：`index.html`（状态、迁移、渲染、胜负/选边界面）、`shared/bp-rules.js`、`tests/suites.js`。还要运行 `npm run sync:heroes`；英雄名单本身不变，只做确认。

**验收与测试**：
- 新增回归测试：G1 由 A 执蓝方选廉颇 → G2 换边（A 执红方）→ A 在 G2 不能再选廉颇，B 可以选。
- v3 存档迁移测试（导入一份 v3 导出）。
- 先到 4 胜后，后续局锁定。
- 3:3 时才会进入 G7。
- parity 套件按新语义继续逐英雄对照。
- 跑 `npm run test:bp`、`npm run test:import`、`npm run test:parity`，最后跑 `npm test`。

**实施记录**：

状态版本升到 4。`teams` 改为 `{A:{name}, B:{name}}`，每局增加 `sides` 和 `winner`。v3 及更早的存档把 `blueName/redName` 迁到 A/B，每局默认 A 执蓝、B 执红，`winner` 为 null。跨局已用英雄和 `findSeriesConflicts` 按 `sides` 换算队伍，返回的 `team` 是 `A` 或 `B`。BP 完成后可改选 A 胜或 B 胜。进入下一局前确认边，默认沿用上一局，败方可通过「换边」对调；顶部显示 `A n : n B`。任一队 4 胜后后续局锁定；G7 只在此前 3:3 时能进。`teamLabel(颜色)` 返回该局执这个颜色的队伍名。`npm run sync:heroes` 已跑，英雄名单没有变化。

与计划的差异：联机席位仍是蓝/红，服务端暂时把蓝席写成 A、红席写成 B，真正的换边和胜负消息留到 B2。单机进入下一局都会先确认，已有测试改为点确认。房间全流程测试补了交替胜负，否则新规则不允许没有 3:3 就进 G7。胜负按钮只在单机显示。

测试：`npm run test:bp` 浏览器 33/33；`npm run test:import` 浏览器 8/8；`npm run test:parity` 浏览器 4/4；`npm test` 浏览器 134/134，Node 150/150，失败 0。联机协议还没加选边和胜负，但共享 `nextGame` 已拒绝系列赛结束和非 3:3 的 G7。

---

## B2 联机房间接入队伍身份、选边、胜负

**规则**：

- 房间里的席位从 `blue/red` 改为队伍 `A/B`。创建房间时选的「蓝方/红方」变成「G1 执蓝 / 执红」。
- 每局谁能操作，按 `sides` 把当前步骤的颜色换算成队伍再判断。
- **新增消息**：
  - `set-winner {gameIndex, winner, version}`：双方都可以提交；对方提交不同结果时，以最后一次为准，并广播事件；
  - `choose-side {side, version}`：只有上一局败方能在进入下一局前提交，默认保持不变。
- `next-game` 增加条件：本局已录入胜负，且系列赛未结束。
- 服务端每次提交后都调用 A2 的 `validateState`；校验不通过就拒绝，状态保持原样（防御性检查）。
- **已有房间迁移**：Durable Object 里存的 v3 房间读取时转成 v4，`seats.blue→A`、`seats.red→B`。
- 客户端：房间徽标和队伍面板显示「你（A 队，本局执蓝）」；不该自己操作时的提示随之更新。

**改动文件**：`server/room-core.js`、`server/worker.js`（只在需要时改）、`shared/bp-rules.js`、`index.html`（联机部分）、`tests/room.test.mjs`、`tests/suites.js`（online 套件）。

**验收与测试**：
- 房间测试覆盖：换边后的回合门控、跨局限制跟着队伍走、录入胜负、先到 4 胜后拒绝 `next-game`、读取旧房间数据的迁移。
- online 套件更新。
- `npm run dev` 下用两个浏览器窗口实测：换边之后，双方的英雄池限制正确。在实施记录里写明实测步骤。
- 跑 `npm run test:room`、`npm run test:parity`，最后跑 `npm test`。

**实施记录**：

席位改为 A/B。创建房间时选「G1 执蓝 / 执红」，创建者坐 A，这个选择只决定 G1 谁执蓝。操作权按当前局 `sides` 把步骤颜色换算成队伍。新增 `set-winner`（双方可提交，后写覆盖）和 `choose-side`（只有本局败方能在进入下一局前选边）。败方不选时，下一局沿用当前边。`next-game` 在房间里要求本局已有胜负，并且系列赛没结束；已到最后一局仍返回 `series-complete`，未完成的局仍返回 `game-not-complete`。每次成功提交前用 `validateState` 检查，不通过就拒绝且不改状态、不消耗 `actionId`。旧房间读取时把 `seats.blue/red` 迁成 A/B，状态交给 v4 迁移。徽标显示「你（A 队，本局执蓝）」。

与计划的差异：胜负条件只加在房间的 `next-game`，没有放进共享 `nextGame`，单机仍可在未录胜负时强制进入下一局。选边记在下一局的 `sideChosen`，避免 `nextGame` 用当前边把它覆盖掉。

实测：`npm run dev` 起在 `http://127.0.0.1:8787`。两个 headless Chrome 分别创建和加入房间 FCB8YF。G1 由 A 执蓝打完，A 记胜，败方 B 改下一局执蓝。换边后徽标分别是「你（A 队，本局执红）」和「你（B 队，本局执蓝）」。B 的选人回合里，A 在 G1 选过的妲己可以选；轮到 A 时，A 在 G1 选过的鲁班七号原因是「己方已用」。两边页面都没有脚本错误。

测试：`npm run test:room` 16/16 通过，0 失败。`npm run test:parity` 浏览器 4/4 通过，0 失败。`npm test` 浏览器 134/134 通过，0 失败；Node 151/151 通过，0 失败。

---

## D1 联机回看已完成对局（只读）

**现状**：联机时点击局数标签会被拦下，玩家看不到前几局。

**规则**：

- 新增本地变量 `viewGameIndex`。联机时点击已完成的局，只切换本地视图，不改动服务器的 `gameIndex`。
- 回看时英雄池禁用；顶部显示「正在回看第 N 局 · 返回当前局」。
- 有新的服务器推送时，回看状态保持，不强制跳回当前局。
- 单机不受影响。

**验收与测试**：online 套件新增用例：回看时不发送任何操作；返回当前局后可以正常操作。跑 `npm test`。

**实施记录**：

联机增加本地 `viewGameIndex`。点击已完成的其他局只切换本地画面，不改服务器的 `gameIndex`，也不发送选人、撤销或下一局。顶部显示「正在回看第 N 局 · 返回当前局」，英雄池全部禁用。点当前局或这行字回到正在进行的局。服务器再推送状态时保留回看。单机点局数仍直接切换。离开房间时清掉回看。

与计划的差异：没有。回看时胜负、分路和改名也不发送。

测试：online 套件新增「回看已完成的局不发送操作，返回当前局后可以操作」。`npm test` 浏览器 135/135 通过，0 失败；Node 152/152 通过，0 失败。

---

## D2 联机体验

- **对手掉线**：在线点由绿变灰时，提示「对手已离线，房间保留 24 小时」；重新上线时提示「对手已回到房间」。轮到掉线方时计时继续；如果用户另有要求，再改成暂停。
- **创建房间限流**：`POST /api/rooms` 按 `CF-Connecting-IP` 每分钟最多 10 次，超出返回 429，前端提示。最简实现：用一个固定名字的 Durable Object 计数，或者用 Workers 的 Rate Limiting 绑定。实施记录里写明选了哪种。
- **观战标识**：英雄池顶部显示「观战中」，人数显示在房间徽标里。
- **测试**：限流写进房间测试（把计数逻辑做成纯函数再测）；跑 `npm test`。

**实施记录**：

对手在线点从绿变灰时提示「对手已离线，房间保留 24 小时」，重新在线时提示「对手已回到房间」。掉线不改截止时间，轮到掉线方时计时照旧走完。创建房间限流选了固定名字的 Durable Object `create-rate-limit`（复用现有 `BpRoom`，不新增类），计数逻辑是纯函数 `allowRoomCreate`：同一 `CF-Connecting-IP` 每 60 秒最多 10 次，超出返回 429，前端直接提示「创建房间过于频繁，请稍后再试。」观战者的英雄池顶部显示「观战中」，房间徽标显示「观战 N」。

与计划的差异：没有另加 Workers Rate Limiting 绑定。限流计数放在已有的房间 Durable Object 里，名字固定为 `create-rate-limit`。

测试：房间测试新增限流纯函数，并确认到期仍会执行超时。online 套件新增观战标识和上下线提示。`npm test` 浏览器 136/136 通过，0 失败；Node 154/154 通过，0 失败。

---

## C1 未核实英雄在评审中保持中性

**问题**：
- `notImported` 英雄的画像仍然先叠加标签，再套用原型模板，得出差异化的数值，并参与职责、结构和阶段计算。例如刘禅前排 8、控制 7；赵云开团 6.3。相关代码在 `baseMechanics`（`index.html:2910`）、`MANUAL_MECHANIC_TEMPLATES`（`index.html:2952`）、`heroTacticalProfile`（`index.html:3277`）。
- 覆盖测试（`tests/suites.js` 中的 coverage 套件）只检查元数据。

**规则**：

- `notImported` 英雄的机制数值字段一律使用中性值（与 `MECHANIC_NEUTRAL_FIELDS` 的中性值一致）；标签和模板只能影响分路可用性，不能影响数值。
- 由模板展开的 `verified` 画像标记 `source:"template"`。报告中涉及这类数值时，措辞写「模板先验」，不写成已核实的事实。
- 新增测试：任取 3 名 `notImported` 英雄组成阵容，其机制数值全部等于中性值；把其中一名换成另一名 `notImported` 英雄，评审分数不变。
- A3 修好的测试必须继续通过；如果因为本批的预期变化需要调整，在实施记录里写明依据。

**测试**：`npm run test:coverage`、`npm run test:evaluation`、`npm run test:ownership`、`npm run test:phase`、`npm run test:probability`，最后跑 `npm test`。

**实施记录**：

`notImported` 英雄的机制数值在校准循环末尾写回 `MECHANIC_NEUTRAL_NUMBERS`（与 `MECHANIC_NEUTRAL_FIELDS` 的中性值相同）。画像上的标签、特殊机制清空，伤害类型改为 mixed，避免标签继续进入阶段修正、弹道压力和纯类型惩罚。分路矩阵的类别仍然决定能不能打这条路：常规位和稳定副位不再因为中性数值没过硬门槛而被降成不受支持；不受支持的位置照旧不能进入职业闭环。未导入英雄的分路加减分和置信修正固定为 0，所以换成另一名未导入英雄时评审分数不变，分路可用性仍写在报告里。

模板展开的 verified 画像 `source` 为 `template`，方法说明以「模板先验」开头。公孙离这类逐项手写校准仍是 `source:"reviewed"`。报告的机制覆盖句写明模板先验不是逐项核实事实。`partial` 英雄没有被重置。

A3 的三项不变量仍通过。结构倾向的显示值因未导入英雄不再提供差异化数值而改成精确新值，没有放宽区间：标准对局蓝方 60 改为 72，中等缺陷 71 改为 73 且仍高于标准对局，严重缺陷改为精确 48 并仍然不是职业闭环。孙膑的前排用例改用苏烈、夏侯惇，因为猪八戒、赵云、扁鹊未导入，中性数值不再充当前排。钟馗用例改用王昭君、后羿。原先「低登场率但结构完整」现在精确为 29，并出现前排不足。Pick 顺序的原始分差只允许 1e-9 以内的浮点尾差，显示分必须相同。

与计划的差异：中性数值不参与硬门槛和分路加减分，否则未导入英雄会在自己的常规分路上被判失败，或者副位加减分让互换改变分数。分路类别本身保留。

对联机没有影响。评审只在浏览器里计算，服务器不使用这些数值。

测试：新增「未导入英雄的机制数值保持中性，替换同类英雄不改变评审分数」，并检查 8 名可替换英雄以及公孙离仍是逐项校准。`npm run test:coverage` 浏览器 24/24，Node 25/25；`npm run test:evaluation` 17/17，Node 18/18；`npm run test:ownership` 28/28，Node 29/29；`npm run test:phase` 41/41，Node 42/42；`npm run test:probability` 56/56，Node 57/57；`npm test` 浏览器 137/137，Node 155/155。全部 0 失败。

---

## C2 职业数据按赛事/版本分别衰减

**问题**：
- `PATCH_CONTEXT.evaluatedAt` 固定为 2026-07-13，但部分数据截至 7 月 20–21 日（`index.html:2365`）。
- 多赛事数据先合并计数再衰减，旧赛季与新赛季被当作同样新鲜。
- `previousPatchWeight/currentPatchWeight` 只是声明了，计算中没有用到。

**规则**：

- `evaluatedAt` 改为数据窗口的结束日期（2026-07-21），或从 `KPL_RECENT_WINDOW.end` 读取，不再写死另一个日期。
- 先对每个赛事分别按自己的结束日期计算 `recencyWeight`；`effectiveAt` 之前的版本再乘 `previousPatchWeight`；最后才汇总。
- 新增测试：同一英雄胜率相同、只是赛事时间不同时，越近的赛事权重越大；把某赛事的结束日期挪到 `effectiveAt` 之前后，其权重按 `previousPatchWeight` 降低。
- `npm run data:pro:check` 照常通过。

**测试**：`npm run test:coverage`、`npm run test:evaluation`、`npm run test:probability`，最后跑 `npm test`。

**实施记录**：

`PATCH_CONTEXT.evaluatedAt` 改为 `KPL_RECENT_WINDOW.end`（2026-07-21），不再写死 2026-07-13。每个赛事先按自己的 `dataEnd` 计算 `recencyWeight`，结束日期早于 `effectiveAt`（2026-06-25）再乘 `previousPatchWeight`（0.46），否则乘 `currentPatchWeight`（1），然后才把加权后的胜场和登场汇总进贝叶斯胜率与置信度。原始登场数、样本量和 exact 状态保持不变，狄仁杰仍是 60 场。

与计划的差异：没有。夏季赛结束日在版本生效之后，整段使用当前版本权重；春季赛和 2025 总决赛使用旧版本权重。

对联机没有影响。权重只进入浏览器里的职业先验。

测试：新增「同一胜率下越近的赛事权重越大，版本生效前再乘旧版本权重」。`npm run data:pro:check` 通过，errors 为空。`npm run test:coverage` 浏览器 24/24，Node 25/25；`npm run test:evaluation` 18/18，Node 19/19；`npm run test:probability` 57/57，Node 58/58；`npm test` 浏览器 138/138，Node 156/156。全部 0 失败。结构倾向的精确显示值没有变动。

---

## 不在本计划内（另行决定）

- AI 赛后复盘、有限英雄池玩法：见 `docs/ROADMAP.md` 第二、四节，等 B 组完成后再排。
- 部署：由用户执行 `npm run deploy`。首次部署会创建 Durable Objects；部署后在 ROADMAP 记下提交号与 Worker 版本号。
- 真机验收：两台手机联机对打一局，覆盖横竖屏、刷新重连和真实头像。
