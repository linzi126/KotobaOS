# 数据库设计

IndexedDB 名称为 kotoba-os。Dexie v1 定义所有基础表，v2 对 inbox 增加状态与时间的复合索引，v3 增加学习卡模式、状态和到期索引，以及知识创建时间索引。测试用旧版记录验证升级保留历史。记录 ID 稳定，时间统一 ISO UTC。文件备份格式版本独立。

| 表 | 职责 |
| --- | --- |
| inbox、knowledge | 原文状态、统一知识点、释义、来源、人工确认与学习阶段 |
| meanings、readings、examples | 多义项、独立读音、例句，索引 itemId |
| tags、knowledgeTags | 标签分层、别名、维度、置信度与词义级关联 |
| relations、encounters | 关联及原文出处，知识 ID 索引 |
| cards、reviews | 到期索引、模式、FSRS 算法版本、历史快照 |
| exercises、attempts、mistakes | 题库、答案、提示、错误及复测引用 |
| usages、sessions | 真实使用和会话进度 |
| settings、imports | 用户设置与导入记录 |

全量备份在只读事务生成快照。恢复先校验类型、重复 ID、引用归属、标签层级，再于一个事务合并。相同内容跳过，冲突取消全次合并。后续支持删除时需事务清理关联且有明确确认。类型专有信息及能力证据完善后追加迁移和兼容测试。

FSRS 卡片日期以 ISO 格式保存在 JSON 状态中。提交评分时在同一事务更新卡片、写入复习日志、作答与适用的错题，并清理当前草稿。复测独立追加作答，引用保存在原错题记录里。早期知识可通过学习中心幂等补卡。
