# 测试

都用 Node 自带的测试框架，`.ts` 文件直接运行（Node 22.18+）。

| 文件 | 测什么 |
|---|---|
| `rules.test.ts` | KPL 顺序、禁选冲突、元流家族、全局 BP 跟队伍走、败方选边、4 胜结束、G7 巅峰对决、分路、超时、旧存档迁移和校验 |
| `room.test.ts` | 联机房间：协议版本、入座、回合校验、重复提交、抢英雄、胜方不能替败方选边、换边后跨局限制、撤销、计时、旧房间迁移、非法状态不落盘 |
| `checkup.test.ts` | 阵容体检的结论、蓝红对称、不输出胜率；AI 提示词内容 |
| `ai-review.test.ts` | AI 评审接口：限流、请求校验、提示词、引用解析、错误信息不泄露密钥 |
| `markdown.test.ts` | AI 回复里的公式、表格变成可读文字 |
| `data.test.ts` | 英雄名单和特征数据完整性 |
| `draft-eval.test.ts` | 版本数据自洽；2026 年总决赛真实六局符合全局 BP 规则并能逐手评估；浪费的 Ban、放出强势英雄能被指出 |
| `e2e.test.ts` | 真实浏览器：两个窗口联机打一局并换边；单机一局到 AI 评审和刷新恢复 |

```bash
npm test           # 不需要浏览器
npm run test:e2e   # 需要 Playwright：npm i -D playwright && npx playwright install chromium
```

`e2e.test.ts` 会自己启动 `scripts/dev-server.ts`（Node 版的房间服务器），不需要 Cloudflare。
