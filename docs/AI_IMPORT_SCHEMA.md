# AI 数据交换

[候选 JSON Schema](../schemas/ai-import.schema.json) 使用 2020-12。根节点 schemaVersion 为 1，每批最多 1000 条。按 inboxId 关联输入，义项独立，未知读音用 null，标签使用标准名称。整理页已实现提示生成、JSON Schema 校验、当前收件箱 ID 检查、预览及人工确认。未匹配到标准标签的建议不写入标签表。本地资料默认留在本机。
