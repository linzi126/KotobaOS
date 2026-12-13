# Kotoba OS

日本語知識・学習管理システム。服务于长期在日本生活和工作的日语学习者。

当前版本完成 Phase 1，并实现 Phase 2 的收录到入库流程。可保存原文、预览并批量导入 TXT/CSV/JSON，在收件箱中整理候选、导入经 Schema 校验的 AI JSON、确认入库，并从知识库或场景按类型、标签、阶段搜索。支持 CSV 导出、JSON 备份预览与恢复。入库后可以进入学习中心做主动回忆或日语听写，使用 FSRS 复习并查看错题、变式复测和真实统计。知识详情内可以记录实际用语。

## 开发

需要 Node.js 22.13+ 或 24 LTS，推荐 Node 24。

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

生产构建位于 `dist/`。运行 `npm run preview` 可检查 PWA，首次联网加载后可离线使用已安装版本。遇到新版就绪提示时，先保存编辑中的内容，再选择更新并刷新。GitHub Pages 通过 Actions 从获准的 `KotobaApp` 分支部署 `dist/`，已验收的同一提交也合入 `main`。前端哈希路由和相对资源路径支持项目子目录。不同域名及浏览器配置的数据库相互独立，设备间迁移请使用 JSON 备份。

## 整理原文

CSV 使用 `raw` 列，`source` 可选。JSON 原文导入使用字符串数组或包含 `raw`、`source` 的对象数组，AI 交换 JSON 从单条收件箱记录的整理页验证。候选可先保存为草稿，下次从待确认的原文继续。发现同形词时，由用户选择另存义项或记录再次遇见。当前本地候选支持浏览器日语分词、词面规则及 JMdict 查词，JMdict 采用常用词英语义项。整理页可用 Kuromoji 还原活用词形，自动中日文释义仍在计划中。

## 学习

新收录的知识会生成适用的卡片。旧数据可在学习中心的空队列里补建卡片。每天优先安排到期复习，积压时限制新卡，同一知识点的不同模式间隔十分钟。评分、作答和错题均保存在浏览器，完整备份会携带这些记录。听写使用设备中可用的本地日语语音。

## 文档

- [功能验收清单](docs/FEATURE_CHECKLIST.md)
- [离线词典数据与许可](docs/DICTIONARY.md)
- [日语朗读与离线引擎](docs/SPEECH.md)
- [产品需求](docs/PRD.md)
- [架构](docs/ARCHITECTURE.md)
- [数据库](docs/DATABASE.md)
- [标签规范](docs/TAG_TAXONOMY.md)
- [学习引擎](docs/LEARNING_ENGINE.md)
- [AI 数据交换](docs/AI_IMPORT_SCHEMA.md)
- [测试计划](docs/TEST_PLAN.md)
- [阶段路线图](docs/ROADMAP.md)
- [变更记录](CHANGELOG.md)
