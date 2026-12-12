# Kotoba OS

以 docs/PRD.md 和 docs/ROADMAP.md 为产品及实施依据。每次开发和验收同步 docs/FEATURE_CHECKLIST.md，只有可重复验证通过的功能才勾选。只记录实际运行通过的验收项。修改数据格式时，更新迁移测试、备份验证及数据库文档。

用户原始输入先持久化再处理。任何批量写入应可检查、可回滚。不要删除数据库或覆盖现有历史。不要在日志输出原文、用户答案或密钥。外部 AI 传输必须由用户明确发起，应用无需 AI 服务即可完成核心学习流程。

提交前运行 npm test、npm run build 和 npm run test:e2e。保持 Vite 相对路径及哈希路由兼容 GitHub Pages。
