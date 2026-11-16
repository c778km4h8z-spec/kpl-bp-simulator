# 项目长期规则

1. 修改任何 BP 规则前，先运行全部测试。
2. 修改完成后必须再次运行全部测试。
3. 修复一个 Bug 时，必须新增一个能复现该 Bug 的回归测试。
4. 不得删除、跳过或弱化已有测试来让修改通过；确需改变规则时，必须先记录产品规则变更依据。
5. 测试失败时继续修复，不能把失败测试留给用户。
6. 不允许只改界面提示而不改实际状态机。
7. 不允许通过英雄名、步骤号或测试输入的专属硬编码跳过测试案例。
8. 修改英雄数据后必须执行数据完整性和分路测试。
9. 修改流程后必须执行完整 BP、撤销和模式测试。
10. 每次完成后报告测试命令、通过数量和失败数量。
11. 修改前后保留 Git 检查点，以便发生回归时恢复。
12. 除非用户明确要求，不改变 UI、音乐、动画、评分模型和现有功能。
13. 扩充英雄数据时必须记录版本、来源、样本量和状态；来源未披露样本量时使用 `proxy`，不得伪装成精确统计。
14. 未完成逐项机制复核的英雄必须标记 `notImported` 并保持中性，不得用旧版启发式画像冒充已验证事实。
15. 修改职业、巅峰或实际位置数据后必须运行 `npm run test:coverage`，确认 131 名英雄记录和 131×5 位置证据仍完整。
16. 最近一年 KPL 数据必须使用显式英文—中文英雄映射；别名重复只能记录在 `duplicateRows`，不得重复累加，无法确认的标签写入 `unmatchedLabels` 并保持中性。
17. 跨赛事职业记录必须保留 `dataWindow`、`sourceIds`、`recentEvents`、版本和样本量；来源未披露或无法确认时，不得把推测写成 `exact`。
18. 手工机制校准必须记录英雄、战术原型、特殊机制、来源和置信度；模板只能展开统一字段，不能用职业标签直接批量覆盖机制数值。
19. 修改 BP 流程或英雄名单时，必须同步 `shared/bp-rules.js` 与 `shared/heroes.js`（`npm run sync:heroes`），并运行 `npm run test:parity` 与 `npm run test:room`；联机服务端只信任共享规则，不信任客户端提交的状态。

## 测试入口

- 全部测试：`npm test`
- BP 与模式：`npm run test:bp`
- 英雄数据与分路：`npm run test:data`
- 导入导出：`npm run test:import`
- 主动 Bug Bash：`npm run test:bugbash`
- 赛训评审：`npm run test:evaluation`
- 职责所有者与并发冲突：`npm run test:ownership`
- 时间窗与节奏兑现：`npm run test:phase`
- 结构倾向与敏感区间：`npm run test:probability`
- 共享规则对照：`npm run test:parity`
- 联机房间逻辑：`npm run test:room`

测试说明见 `tests/README.md`。正式页面必须继续保持单 HTML 可运行；测试接口只能在 `?test=1` 下安装。
