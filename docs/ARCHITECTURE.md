# 架构

Vue 3 + TypeScript（strict）+ Vite。路由使用 vue-router 的哈希路由，资源用相对路径，兼容 GitHub Pages 的子目录部署。用户数据保存在 IndexedDB（Dexie），应用壳和词典由 vite-plugin-pwa（Workbox）缓存。没有后端。

## 目录

| 路径 | 职责 |
| --- | --- |
| `src/data/schema.ts` | zod 数据结构：场景、表达、卡片、复习记录 |
| `src/data/db.ts`、`legacy.ts` | Dexie 表结构与版本，旧版数据迁移 |
| `src/data/entries.ts`、`scenes.ts` | 收录、查重、合并、编辑、批量写入与撤销；场景管理与统计 |
| `src/data/srs.ts`、`review.ts` | FSRS 卡片、掌握度、题型选择；出题顺序、评分、撤销 |
| `src/data/prepare.ts`、`auto-scene.ts` | 自动整理：推测类型、场景、读音，查重，查词典 |
| `src/data/lookup.ts` | 离线查词索引、模糊查询与中文反查、日语解释、相关词 |
| `src/data/breakdown.ts` | 把句子拆成词库里的词 |
| `src/quick-add.ts` | 自动整理的输入和待确认卡片：放在页面之外，离开或刷新不丢失、不重复 |
| `src/data/jlpt-deck.ts`、`jlpt.ts` | JLPT 词库加载、查询、加入学习与撤销；离线中文词典查询 |
| `src/data/dictionary.ts`、`morphology.ts`、`reading.ts` | JMdict 分桶查询、Kuromoji Worker、读音推测 |
| `src/data/speech.ts` | 系统语音与 Google 在线朗读 |
| `src/data/chat-ai.ts`、`components/ChatAiPanel.vue` | AI 聊天补全：生成提示词，解析和校验粘贴回来的 JSON，按原文或读音配对后合并 |
| `src/data/backup.ts`、`backup-crypto.ts` | 备份 v2 导出、预览、合并、撤销，可选加密 |
| `src/data/sync.ts`、`sync-background.ts`、`src/workers/sync.ts`、`src/sync-runner.ts` | GitHub 同步：读写仓库里的同步文件、合并（含删除记录）、撤销；后台线程；自动同步的时机 |
| `src/data/settings.ts` | 偏好（IndexedDB）；启动时清除旧版保存的 API Key |
| `src/store.ts` | 用 liveQuery 订阅 entries 和 scenes，供各页面共享 |
| `src/views/` | 页面：场景地图、收录、复习、词库、JLPT 词库、场景、演练、条目、设置、旧版收件箱 |
| `src/components/` | 收录表单、确认卡、场景选择、朗读按钮、掌握度条等 |

## 数据流

- 页面通过 `src/data/*` 的函数写入数据库；`store.ts` 的 liveQuery 自动刷新界面。
- 批量写入在一个事务里完成，并在 `settings` 中记下撤销信息。
- 写入 IndexedDB 前，Vue 的响应式对象要先转成普通对象（JSON 复制或 `shallowRef`），否则会出现 DataCloneError。

## 外部请求

只有以下两种，都由用户的操作触发（AI 补全由用户自己复制粘贴，应用不调用任何 AI 接口）：

- **Google 翻译朗读**：本机没有日语语音，或者选择了 Google 朗读时，播放 `translate.google.com/translate_tts`。页面设置了 `no-referrer`。
- **mojidict.com**：新标签页打开查词网页。

## PWA

- 预缓存：应用壳、JMdict 常用词分桶、JLPT 词典分桶、JLPT 词库。
- Kuromoji 资源在运行时按 CacheFirst 缓存。
- 新版本先等待确认；有未保存的输入时不会自动刷新。`public/sw-legacy.js` 负责接管旧版 Service Worker。
