# 自动化回归测试

本项目仍然是可独立运行的单 HTML 应用。测试系统只使用 Node.js 内置测试模块和本机 Chrome/Chromium，不安装第三方依赖。

## 环境

- Node.js 20 或更高版本；
- Google Chrome 或 Chromium；
- macOS 默认自动查找 `/Applications/Google Chrome.app`；其他环境可设置 `CHROME_PATH`。

不需要执行 `npm install`。

## 命令

```bash
npm test
npm run test:bp
npm run test:data
npm run test:coverage
npm run test:import
npm run test:bugbash
npm run test:evaluation
npm run test:ownership
npm run test:phase
npm run test:probability
```

- `npm test`：运行全部浏览器回归测试；
- `npm run test:bp`：只运行完整 BP、撤销、元流家族和模式测试；
- `npm run test:data`：只运行英雄数据与分路筛选测试；
- `npm run test:coverage`：运行 131 名英雄的机制、最近一年 KPL 职业统计、巅峰千强和实际位置证据覆盖审计，并检查 149 条分赛事记录、英文标签映射、别名去重、数据窗口和中性回退；
- `npm run test:import`：只运行导入、导出和旧数据迁移测试；
- `npm run test:bugbash`：运行快速点击、刷新、筛选、分路和移动尺寸缺陷排查。
- `npm run test:evaluation`：运行通用威胁—应对、评分账本、位置硬门槛及原有评审回归测试。
- `npm run test:ownership`：运行职责所有者、替补分工、并发冲突去重、负向封顶、账本闭合及全部既有评审回归测试。
- `npm run test:phase`：运行三阶段时间窗、节奏兑现、中期断层、确定性、负向封顶及全部相邻评审回归测试。
- `npm run test:probability`：运行未校准结构倾向、数据/模型/位置风险、确定性敏感区间、蓝红镜像、证据单调性、非法输入和报告语义测试，并串联全部相邻评审回归。

职业赛事数据管线：

- `npm run data:pro:check`：校验 `data/pro-stats-summer-2026.json` 的窗口、来源、英文标签映射、Pick/Win/Ban 数值和重复归因；
- `npm run data:pro:sync`：将校验通过的 JSON 生成到正式 `index.html`，页面运行时不依赖网络或服务器。

失败时，Node TAP 输出会显示“套件｜案例”名称和浏览器断言的错误堆栈。测试页面位于 `tests/browser-runner.html`，只会用 `?test=1` 打开模拟器；普通用户不会获得调试接口。
