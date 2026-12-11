# 架构设计

Vue 3 + Vue Router 哈希路由，Vite 相对资源路径兼容 GitHub Pages 子目录。Pinia 的状态读取 Dexie liveQuery。页面负责交互，模型、存储、事务与备份在 src/data 单独维护。PWA 构建缓存应用壳与资源，用户数据在 IndexedDB。站点部署和数据备份独立。

六个引擎分别承担原始收录、候选知识整理、标签关系、FSRS 调度、练习与复测、统计分析。Capture 先落盘；Knowledge 与 Classification 产生候选，用户确认后写入；Memory 与 Practice 支持不同能力证据和原子记录；Analytics 只根据实际历史聚合。词典和图表按需加载，必要时将重任务移到 Worker。
