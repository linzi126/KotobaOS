# AI 数据交换

[候选 JSON Schema](../schemas/ai-import.schema.json) 使用 2020-12。根节点 schemaVersion 为 1，每批最多 1000 条。按 inboxId 关联输入，义项独立，未知读音用 null，标签使用标准名称。Phase 2 实现提示生成、校验、引用匹配、预览与确认。本地资料默认留在本机。
