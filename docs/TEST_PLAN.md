# 测试计划

提交前运行：

```sh
npm test          # Vitest + fake-indexeddb：数据层、迁移、备份、复习调度、词典数据
npm run build     # vue-tsc 严格类型检查 + 生产构建
npm run test:e2e  # Playwright（Chromium）：生产构建上的完整用户流程
```

Windows 下如果在 Git Bash 里运行 Vitest 报「failed to find the runner」，是盘符大小写（`d:` 与 `D:`）导致的，请在 PowerShell 中 `Set-Location D:\...` 后再运行。

## 覆盖范围

| 文件 | 内容 |
| --- | --- |
| `tests/migration.test.ts` | 真实 Dexie v6 数据库升级到 v7，旧表保留，坏记录处理 |
| `tests/entries.test.ts` | 收录、查重、批量、编辑、删除、场景、检索、批量补中文与撤销、偏好 |
| `tests/review.test.ts` | 每日新词上限、到期顺序、20 分钟内重现、撤销、场景筛选、题型轮换、掌握度 |
| `tests/prepare.test.ts` | 自动整理（离线）、场景推测、合并重复；LDream 词典分桶 |
| `tests/jlpt-deck.test.ts` | JLPT 词库数据完整性；加入学习、合并、撤销、保留已复习 |
| `tests/backup.test.ts` | 备份 v2 往返、较新版本优先、撤销恢复、v1 兼容、加密 |
| `tests/chat-ai.test.ts` | AI 聊天补全：提示词、JSON 提取与校验、按原文配对、合并规则、词性 / JLPT 考点 / 例句写入备注 |
| `tests/speech.test.ts` | 日语语音识别、Google 朗读地址和切分、假名转换 |
| `tests/lookup.test.ts` | 离线查词：排序、假名模糊匹配、中文反查、完整词表查询、分桶哈希、索引和解释数据（中文意思、繁转简、WordNet 补充） |
| `tests/sync.test.ts` | GitHub 同步（假 GitHub）：首次上传、拉取、较新优先、删除同步、删除后再改、409 重试、撤销、错误时不改本机 |
| `tests/app-update.test.ts` | 更新提示与更新日志解析 |
| `tests/stories.test.ts` | 场景文章：提示词素材、回复核对、改写与分篇、撤销、备份、同步（含旧版设备）、v7 升级 v8 |
| `tests/reader.test.ts`、`tests/e2e/reader.spec.ts` | 场景读物：用随应用发布的词典取例句、过滤杂质、读音不同不混用、变形高亮；新收录自动加入、隐藏中文、断网可读、手机宽度 |
| `tests/e2e/core.spec.ts` | 场景地图（有收录 / 全部切换）、收录、草稿、复习、演练、自动整理、AI 聊天补全（含一键粘贴替换回复）、场景管理、备份恢复、朗读（替身）、手机宽度、设置、JLPT 词库、离线词典与词语关联、首页「今天」入口 |
| `tests/dictation.test.ts`、`tests/e2e/dictation.spec.ts` | 单词听写：判断对错、错音说明、出题顺序、三步进退和题型、例句挖空；从听懂到填空、答错重出并进复习、朗读关闭或失败（语音为替身） |
| `tests/search.test.ts`、`tests/e2e/search.spec.ts` | 搜索：罗马音各种打法、变形、排序、速度；首页搜索、输入法边打边搜、最近记录、返回保留结果 |
| `tests/listen.test.ts`、`tests/e2e/listen.spec.ts` | 隐藏中文；连续朗读的顺序、停顿、暂停、翻卡、接着听、重听没记住的、朗读失败重试 |
| `tests/e2e/startup.spec.ts` | 启动不白屏：数据库没有响应或被另一个页面占用、主程序下载失败或很慢 |
| `tests/e2e/sync.spec.ts` | 两台设备通过假 GitHub 同步：填错令牌、连接、扫码链接、收录后自动上传、切出应用时停下回来再传、打开时自动更新、令牌失效后重连、断开；GitHub 不回应时超时、重试 |
| `tests/repository-sync-service.test.mjs` | 通过模拟 GitHub 测试项目同步服务的账号限制、OAuth 回调、令牌续期、冲突和会话撤销 |
| `tests/e2e/pwa-*.spec.ts`、`app-update.spec.ts` | Service Worker 更新、旧版接管、离线、更新说明 |

外部服务在测试中均被替换：Google 朗读请求被拦截并检查不带来源页；Web Speech 用测试替身。

## 2026-12-14 结果（重写版 + JLPT 词库 + 离线查词）

- `vue-tsc --noEmit`、`npm run build` 通过。
- Vitest：11 个文件，52 项全部通过。
- 预缓存 103 个文件，共约 5.3 MB（含常用词表；完整词表和解释共约 31 MB 不预缓存，用到哪个分桶下载哪个）。
- Playwright：18 项全部通过（Chromium，桌面和 360px 手机视口）。

尚未验收：真机朗读（Google 在 GitHub Pages 上、安卓和 iOS 系统语音）、真机安装和离线、mojidict.com 链接。

## 换图标：口袋里的单词本

- 用换图标前的生产构建收录、复习并安装 Service Worker，再在同一网址换成新构建并更新：词库、学习进度和本机设置完全一致，manifest 换成新图标，名称、`start_url` 和数据库名未改，仍不加 `id`。
- 图标由 `design/icon.svg` 生成（`node scripts/build-icons.cjs`）。每次换图案都要换文件名，手机才会认出图标变了。
- 桌面图标何时刷新由手机系统决定，待真机验证。

## 改名为ことば帖

- 用改名前的生产构建收录词条并安装 Service Worker，再在同一网址换成新构建并更新：词条、场景关联和本机设置都在，网页名称变为「ことば帖」。manifest 的 `start_url` 和数据库名未改。
- 已经装到桌面的图标和名字何时刷新由手机系统决定，待真机验证。

## 益語图标更新（旧名称）

53 项 Vitest、生产构建和 19 项 Chromium Playwright 通过。390px 视口确认网页和安装名称显示「益語」。断网刷新后，仍能从 Service Worker 预缓存读取并解码 192px、512px、512px 遮罩版和 180px Apple 图标。另看过 48px 标准缩略图和圆形裁切预览。已经安装的主屏幕图标何时刷新由手机系统管理，仍待真机验证。

## 固定项目同步

使用 Node.js 24 运行 `npm run test:sync-service`。浏览器用例需要在生产构建与 Playwright 测试中设置相同的 `VITE_GITHUB_SYNC_URL`。真实 GitHub App 授权及实际写入需要接入正式 HTTPS 服务后验收。

已通过 54 项 Vitest、生产构建、1 项同步服务集成测试和 20 项 Chromium Playwright。测试通过本机替身模拟 GitHub，浏览器覆盖了 390px 视口与两个独立的设备会话。

## 界面检查

- 界面改动后，用手机（Pixel 7）和电脑宽度、浅色和深色各截一遍主要页面：首页（空 / 有收录）、场景、复习（题目 / 答案）、词库、词条、收录、读物、设置。
- 同时看一条单词和一条二十字以上的句子：字号、换行、「拆开看」和评分按钮都不能互相挤占或遮住。

## 收录不重复、不卡住

- 一次整理五行以上，整理途中确认或跳过前面的卡片、切到别的页面再回来、刷新页面：每个词只有一张卡，确认后词库里也只有一条。
- 断开词典文件的网络后整理：约 8 秒后出卡片，读音和意思留空并说明原因，输入框恢复可用。
- 收录一个词后立刻切到别的应用，等一分钟，再从浏览器打开同一网址：词库马上显示，不出现「词库还没读出来」。
- 词库有 1500 条以上时在手机上收录一个词，等自动同步期间页面仍能滚动和点击，不出现同步弹框。

## 精选短文与主题

- 空词库从主导航进入「读物」，手机端切换目录并隐藏中文，在桌面端选择另一篇。检查日文正文、译文、朗读入口与横向溢出。
- 从已有场景打开「连贯文章」，新建时选择会议纪要，复制提示词核对体裁和素材。更新已有文章时保留原有结构。
- 新用户按设备时间在 07:00 和 19:00 切换主题。手动选浅色或深色后刷新，确认选择保留。选择跟随系统后检查系统外观切换。
