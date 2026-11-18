# 项目长期规则

1. 改任何 BP 规则前后都要跑全部测试（`npm run check`），最后报告测试命令、通过数和失败数。
2. 修 Bug 时必须先加一个能复现它的回归测试。
3. 不得删除、跳过或弱化已有测试来让修改通过。确实要改规则的，先在 README 写明产品规则变更的原因。
4. BP 规则只写在 `shared/rules.ts`。页面和服务器都调用它，不允许在别处再实现一套。
5. 联机服务器只信任 `shared/rules.ts` 算出的结果，不信任客户端发来的状态；每次落盘前都要过 `validate`。
6. 改了联机消息格式或规则语义，把 `shared/protocol.ts` 的 `PROTOCOL_VERSION` 加一。
7. 英雄名单只在 `shared/heroes.ts` 维护。新增英雄时同步在 `shared/traits.ts` 补特征，然后跑 `npm test`（数据测试会检查）。
8. 不允许只改界面提示而不改实际状态；也不允许按英雄名、步骤号做专门的硬编码来通过测试。
9. 阵容体检只做结构检查，不输出胜率、分数或"指数"。AI 评审的提示词由服务器拼，前端不能传任意文字给模型。
10. `index.html` 是构建产物，改 `src/` 后用 `npm run build` 重新生成，必须保持单文件、双击能单机运行。
11. 新代码用 TypeScript，只用可擦除的语法（不用 enum、namespace），这样 Node 能直接运行测试。
12. 除非用户明确要求，不改变界面风格、音乐和现有功能。
13. 版本数据只能由 `scripts/import-kpl-data.ts` 生成，必须写明来源、窗口和局数；不得手改 `shared/meta-data.ts` 或编造样本。
14. 改逐手复盘（`shared/draft-eval.ts`）的判断规则后，跑 `scripts/validate-draft-eval.ts` 用真实比赛检验；某条判断对应的胜率和它的方向相反时，删掉或降级，不要硬留。

## 测试入口

- 全部检查：`npm run check`
- 单元测试：`npm test`（规则、联机房间、体检、AI 接口、文字整理、数据）
- 浏览器端到端：`npm run test:e2e`（两个浏览器窗口联机打一局，再单机走一局）
- 类型检查：`npm run typecheck`
