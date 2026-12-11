# Kotoba OS

日本語知識・学習管理システム。服务于长期在日本生活和工作的日语学习者。

当前版本完成 Phase 1 的本地数据基础。可快速保存原文、分页查看收件箱、预览并恢复完整 JSON 备份。主页统计读取真实数据库。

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

生产构建位于 `dist/`。运行 `npm run preview` 可检查 PWA，首次联网加载后可离线使用已安装版本。GitHub Pages 应部署 `dist/`。前端哈希路由和相对资源路径支持项目子目录。不同域名及浏览器配置的数据库相互独立，设备间迁移请使用 JSON 备份。

## 文档

- [产品需求](docs/PRD.md)
- [架构](docs/ARCHITECTURE.md)
- [数据库](docs/DATABASE.md)
- [标签规范](docs/TAG_TAXONOMY.md)
- [学习引擎](docs/LEARNING_ENGINE.md)
- [AI 数据交换](docs/AI_IMPORT_SCHEMA.md)
- [测试计划](docs/TEST_PLAN.md)
- [阶段路线图](docs/ROADMAP.md)
- [变更记录](CHANGELOG.md)
