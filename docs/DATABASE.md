# 数据库

IndexedDB 名称 `kotoba-os`，用 Dexie 4 访问。定义在 `src/data/db.ts`，字段校验在 `src/data/schema.ts`（zod）。时间统一为 ISO UTC 字符串，ID 为 UUID。

## 表（v7）

| 表 | 索引 | 内容 |
| --- | --- | --- |
| `scenes` | `id,group,order` | 场景：`name`、`icon`、`group`（生活 / 职场 / 媒体 / 自定义）、`order`、`note` |
| `entries` | `id,due,createdAt,updatedAt,kind,*sceneIds,text` | 表达：`kind`（word / phrase / sentence）、`text`、`reading`、`meaning`、`example`、`exampleMeaning`、`note`、`source`、`sceneIds[]`、`starred`、`card`（FSRS 状态）、`due` |
| `reviewLog` | `id,entryId,createdAt` | 复习记录：`rating`（1–4）、`mode`（recognize / produce / cloze / legacy）、评分前的 `before` 卡片 |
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

应用不保存任何 AI 密钥；旧版本留下的 localStorage `kotoba-ai` 在启动时删除。收录输入框和草稿保存在 localStorage：`kotoba-quick-input`、`kotoba-quick-drafts`、`kotoba-add-draft`。粘贴的 AI 聊天回复在填入前也先保存在本机：`kotoba-chat-reply`（收录页）、`kotoba-chat-form-reply`（手动填写）、`kotoba-chat-meaning-reply`（批量补中文）。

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
- 测试：`tests/migration.test.ts` 先用真实的 v6 结构写入旧数据，再升级到 v7 进行验证。

## 写入规则

- 评分在一个事务内更新卡片并写复习记录。撤销评分时，恢复评分前的卡片并删除这条记录。
- 删除表达时，同时删除它的复习记录。删除场景只解除关联，表达保留。
- 批量写入（JLPT 加入、批量补中文、恢复备份、批量粘贴）都在单个事务里完成；前三种还会记下撤销信息。
- JLPT 撤销不会删除已经复习过、或之后又修改过的条目。

## 备份（v2）

```json
{ "format": "kotoba-os", "version": 2, "exportedAt": "…", "scenes": [], "entries": [], "reviewLog": [] }
```

- 恢复流程：
  1. 校验结构、重复 ID，以及指向不存在条目的复习记录。
  2. 预览：新增 / 相同 / 备份较新 / 本机较新。
  3. 在一个事务里合并：同一条表达取 `updatedAt` 较新的版本。
  4. 被覆盖的内容存进 `restore-undo`，可以撤销。
- 读取旧版 v1 备份时，先用 `convertLegacy` 转换。
- 可选加密：PBKDF2-SHA256 600,000 轮派生 AES-GCM-256 密钥，每次导出用随机盐和 IV，口令不保存。
- 测试：`tests/backup.test.ts`。
