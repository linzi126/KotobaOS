# ことば帖 — 场景日语

在日本生活和工作时，把遇到的、还不会的日语单词、短语和好句子随手收下来，按场景（餐厅、医院、会议、邮件……）整理。之后按遗忘曲线复习，最后形成一张自己的「日语场景地图」：到了某个场景，就能调出那里要用的表达。

- **收录**：只输入日语，自动推测读音、类型和场景，并从离线 JLPT 词典带出中文意思和例句。可直接收录或先预览，重复词只补充已有条目。查不到的可以复制提示词给 Claude、ChatGPT 等 AI 聊天，再把回复粘贴回来自动补全（免费，应用不调用 AI 接口）。输入一个词时显示离线词典查询结果（JMdict 完整词表，约 11 万词有中文意思或日语解释）：中文意思、日语解释、例句和相关词，一键加入。
- **场景读物**  在「AI 读物管理」复制任务给 AI Agent，粘贴 JSON 回复后导入。系统按正文核对场景词汇，缺少读物的表达仍可查看补充例句。
- **JLPT 词库**：N5–N1 约一万词，挑想学的加入复习。
- **复习**：看日文想意思、看中文想日文、原句填空三种题型，FSRS 安排下次时间。
- **场景地图与演练**：每个场景的掌握情况一目了然，可以按场景演练。
- **朗读**：优先用设备的日语语音，没有时改用 Google 在线朗读。
- **离线与备份**可安装到主屏幕，数据默认保存在本机，可通过 JSON 备份迁移。在设置页连接一次 GitHub，就能在多台手机间同步。

## 开发

需要 Node.js 22.13+ 或 24 LTS。

```sh
npm ci
npm run dev
npm test
npm run build
npx playwright install chromium
npm run test:e2e
```

- 生产构建输出到 `dist/`。
- GitHub Pages 通过 Actions 从 `KotobaApp` 分支部署。
- 哈希路由和相对资源路径支持项目子目录。
- 不同域名和浏览器的数据库相互独立，在设备之间迁移请用备份。

## 数据与许可

- JLPT 词库：「【egg rolls】JLPT N1-N5 一万词」，作者 5mdld，**CC BY-NC 4.0**，仅限非商业使用。
- JLPT 中文词典：「小梦的词书」LDream-wordbook 附带的词典，CC BY-SA 4.0 等。
- 读音：JMdict（CC BY-SA 4.0）、Kuromoji + IPADIC（Apache 2.0）。

详见 [离线词典与词库数据](docs/DICTIONARY.md) 及各 `public/*/NOTICE.txt`。

## 文档

- [产品需求](docs/PRD.md)
- [路线图](docs/ROADMAP.md)
- [功能验收清单](docs/FEATURE_CHECKLIST.md)
- [架构](docs/ARCHITECTURE.md)
- [数据库](docs/DATABASE.md)
- [学习引擎](docs/LEARNING_ENGINE.md)
- [离线词典与词库数据](docs/DICTIONARY.md)
- [测试计划](docs/TEST_PLAN.md)
- [GitHub 项目同步部署](docs/GITHUB_PROJECT_SYNC.md)
- [变更记录](CHANGELOG.md)
