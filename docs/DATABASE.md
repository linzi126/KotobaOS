# 数据库

IndexedDB 名称 `kotoba-os`，用 Dexie 4 访问。定义在 `src/data/db.ts`，字段校验在 `src/data/schema.ts`（zod）。时间统一为 ISO UTC 字符串，ID 为 UUID。

## 表（v8）

| 表 | 索引 | 内容 |
| --- | --- | --- |
| `scenes` | `id,group,order` | 场景：`name`、`icon`、`group`（生活 / 职场 / 媒体 / 自定义）、`order`、`note` |
| `entries` | `id,due,createdAt,updatedAt,kind,*sceneIds,text` | 表达：`kind`（word / phrase / sentence）、`text`、`reading`、`meaning`、`example`、`exampleMeaning`、`note`、`source`、`sceneIds[]`、`starred`、`card`（FSRS 状态）、`due` |
| `reviewLog` | `id,entryId,createdAt` | 复习记录：`rating`（1–4）、`mode`（recognize / produce / cloze / legacy）、评分前的 `before` 卡片 |
| `stories` | `id,sceneId,updatedAt` | 场景文章：`sceneId`、`title`、`genre`、`body`、`translation`、`entryIds[]`（已写进或说明过不适合的表达，最多 30 条）、`uses[]`（在正文里的写法）、`skipped[]`（不适合的原因） |
| `settings` | `id` | 键值，见下 |

`card` 保存 ts-fsrs 的卡片字段（日期为 ISO 字符串，不保存已弃用的 `elapsed_days`）。`due` 冗余保存一份，便于按到期排序。

### settings 中的键

| id | 内容 |
| --- | --- |
| `preferences` | 每日新词数、朗读方式和语速、显示读音、上次使用的场景、上次备份时间 |
| `scenes-seeded` | 默认场景只在第一次创建；之后删除的默认场景不会再出现 |
| `legacy-migration` | 旧版数据迁移的时间和数量（表达、场景、复习记录、跳过的记录） |
| `meaning-undo` | 最近一次批量补中文前的原值，用来撤销 |
| `restore-undo` | 最近一次恢复备份前被覆盖或新增的内容，用来撤销 |
| `english-dropped`、`english-undo` | 启动时一次性去掉旧版留下的英文（「（英）」开头的意思、备注里「英：」开头的行），原值存在 english-undo，设置里可以还原 |
| `jlpt-undo` | 最近一次从 JLPT 词库加入的新条目 ID，以及合并前的原条目，用来撤销 |
| `sync-state` | GitHub 同步状态：上次同步时文件的 sha、内容哈希、时间，上次同步时本机有哪些 ID（用来发现本机删除），以及删除记录 |
| `story-undo` | 最近一次保存或删除场景文章前的版本，用来撤销 |
| `sync-undo` | 最近一次同步从 GitHub 拉下来时新增、覆盖、删除的内容，用来撤销 |

GitHub 同步的仓库、分支、文件路径和访问令牌只存在 localStorage `kotoba-github-sync`，不进数据库、备份和同步文件。「同步链接」把这些设置（含令牌）用 base64url 编在 `#/settings?sync=` 后面，只在用户复制或显示二维码时生成；打开链接后应用立即把它从地址栏去掉，确认后才写入 localStorage。应用不保存任何 AI 密钥；旧版本留下的 localStorage `kotoba-ai` 在启动时删除。收录输入框和草稿保存在 localStorage：`kotoba-quick-input`、`kotoba-quick-drafts`、`kotoba-add-draft`。粘贴的 AI 聊天回复在填入前也先保存在本机：`kotoba-chat-reply`（收录页）、`kotoba-chat-form-reply`（手动填写）、`kotoba-chat-meaning-reply`（批量补中文）。

## 版本与迁移

- v1–v6 是旧版的表结构（inbox、knowledge、meanings、cards、reviews 等），定义原样保留，以便旧数据库能逐级升级。
- v7 新增 `scenes`、`entries`、`reviewLog`。升级事务调用 `migrateLegacy`：
  - 只有在 `entries` 为空、并且旧 `knowledge` 表有数据时才转换（`src/data/legacy.ts` 的 `convertLegacy`）。
  - 旧表一律不删除、不修改。
  - 场景：带 `scene:` 前缀的标签归到它的第一层场景，组名取根标签（daily → 生活，work → 职场）。
  - 中文意思：依次取中文义项、日文义项；英文义项不导入，没有中文的留空，之后用 AI 聊天批量补。
  - 例句：取自 examples 表，或者遇见原文。搭配、近义、反义写进备注。
  - 学习进度：保留旧版回忆卡的 FSRS 状态，复习记录导入为 `legacy` 模式。
  - 没有日语的记录跳过，并计入 `skipped`。日期损坏的记录改用迁移时间。
- v8 只新增 `stories`，其他表不变。测试：`tests/stories.test.ts`。
- 测试：`tests/migration.test.ts` 先用真实的 v6 结构写入旧数据，再升级到 v7 进行验证。

## 写入规则

- 评分在一个事务内更新卡片并写复习记录。撤销评分时，恢复评分前的卡片并删除这条记录。
- 删除表达时，同时删除它的复习记录。删除场景只解除关联，表达保留；这个场景的文章一起删除。
- 批量写入（JLPT 加入、批量补中文、恢复备份、批量粘贴）都在单个事务里完成；前三种还会记下撤销信息。
- JLPT 撤销不会删除已经复习过、或之后又修改过的条目。

## 备份（v2）

```json
{ "format": "kotoba-os", "version": 2, "exportedAt": "…", "scenes": [], "entries": [], "reviewLog": [], "stories": [] }
```

- `stories` 可以没有，较早的备份照常恢复。GitHub 同步文件把 `stories` 放在 `backup` 外面，还没更新的旧设备会忽略它，不影响同步；旧设备写回时丢掉的文章由新设备重新写上。
- 恢复流程：
  1. 校验结构、重复 ID，以及指向不存在条目的复习记录。
  2. 预览：新增 / 相同 / 备份较新 / 本机较新。
  3. 在一个事务里合并：同一条表达取 `updatedAt` 较新的版本。
  4. 被覆盖的内容存进 `restore-undo`，可以撤销。
- 读取旧版 v1 备份时，先用 `convertLegacy` 转换。
- 可选加密：PBKDF2-SHA256 600,000 轮派生 AES-GCM-256 密钥，每次导出用随机盐和 IV，口令不保存。
- 测试：`tests/backup.test.ts`。

## GitHub 同步文件

设置里连接「GitHub 同步」后，词库保存为私有仓库 `linzi126/zhanggao-data` 里的 `kotoba-sync.json`（写在 `src/data/sync.ts`，令牌不能写进代码），用 GitHub Contents API 读写，每次写入是一次提交，历史版本都在仓库里。

```json
{ "format": "kotoba-os-sync", "version": 1, "savedAt": "…",
  "backup": { "format": "kotoba-os", "version": 2, … },
  "deleted": { "scenes": { "id": "删除时间" }, "entries": {}, "reviewLog": {}, "stories": {} } }
```

- `backup` 就是备份 v2，读取时同样校验。`deleted` 是删除记录（tombstone）。
- 同步一次（`src/data/sync.ts` 的 `syncNow`）：
  1. 对比 `sync-state` 里上次的 ID 列表，找出本机删除的记录，记上删除时间。
  2. GitHub 上的文件比上次同步时新，就合并进本机（一个事务）：本机没有的加入；同一条取 `updatedAt` 较新的；别的设备删除、且本机之后没再改过的删除。改动存进 `sync-undo`。
  3. 本机内容和 GitHub 上的不同时才写回（带上 sha；别的设备刚好也写了，返回 409，就从第 1 步重来，最多 3 次）。
- 拉下来之后、上传之前都先记住本机有过哪些记录，同步中断后在本机删掉的也能认出是删除。从备份找回已删除的词算新的改动。
- 删除之后在另一台设备上又改过的记录，以改过的为准，删除记录随之清除。
- 同步时机（`src/sync-runner.ts`）：打开或回到应用、联网、每 5 分钟（页面可见时）；本机数据变化后停 5 秒。页面看不见时不开始，切出应用时立刻结束后台线程、放开数据库，回来再接着同步（原因见 ARCHITECTURE.md「手机冻结与词库锁」）。全部自动，不弹提示，只有令牌失效才提示重新连接。
- 同步在后台线程（`src/workers/sync.ts`）里做，读写数据库、比对和上传都不占用页面；开不了后台线程时才在页面里做。
- 旧版误存的重复词条（内容完全相同）在同步成功之后合并：留最早的一条，只删没复习过的副本（`mergeClones`）。
- 设备第一次同步时，没动过的默认场景让位给 GitHub 上的数据。
- 测试：`tests/sync.test.ts`、`tests/e2e/sync.spec.ts`（拦截 api.github.com 的假 GitHub）。

### 读物关联与词条保护

沿用 v2 备份和 v8 数据库。场景下的每篇自写或导入的读物都保存在 `stories`，通过 `sceneId`、`entryIds` 关联原记录，`uses` 可记录正文中的实际写法。自写片段用体裁前缀「自写 · 」标识，后续补词默认另开一篇。未提交的自写草稿只留在本机 `kotoba-memory:<场景 ID>`，不进备份。

阅读页根据词条当前的场景归属和正文重新核对覆盖情况。明确跳过的词、已移出场景的词和正文中已找不到的词不计入。相同词条在不同场景中分别统计。内置读物与原句的匹配结果在本机计算，不写入词条，不重复写入备份。文字匹配不能判断同形词的实际词义，仍需结合原文核对。

为现有备份补读物时，保留原文件，创建副本，使用新 ID 追加文章。逐条核对场景和词条 ID、每条用法在正文中的位置、读音和义项。比较副本中的全部原记录，包括时间、原例句、词义、备注、FSRS 卡片和复习记录。恢复预览应当只出现新增场景文章。若词汇、场景、复习记录或已有文章出现更新，停止导入，核对备份来源和设备上的最新数据。
