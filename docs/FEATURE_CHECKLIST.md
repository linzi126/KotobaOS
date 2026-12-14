# 功能验收清单

依据 [产品需求](PRD.md) 和 [路线图](ROADMAP.md)。只勾选实际运行、可以重复验证通过的项，并注明证据（`tests/` 下的测试）。未勾选的项需要真机或真实外部服务验收。

## 收录

- [x] 手动收录：只需日语和中文意思，读音自动推测，选场景后保存；刷新后仍在。证据：`core.spec.ts`「首次打开…」。
- [x] 收录草稿刷新后恢复；输入已有表达时提示重复。证据：`core.spec.ts`「收录草稿…」、`entries.test.ts`。
- [x] 查重不区分平假名、片假名和多余空格。证据：`entries.test.ts`。
- [x] 自动整理（不用 AI）：多行输入按原顺序生成确认卡，自动推测场景，推测不到时用上次的场景。确认卡可以逐条确认，也可以全部确认；重复的表达合并场景，不新增。证据：`prepare.test.ts`、`core.spec.ts`「自动整理（离线）…」。
- [x] 离线 JLPT 词典自动带出中文意思、例句、级别和词性，手动表单可以一键采用。证据：`prepare.test.ts`、`jlpt-deck.test.ts`、`core.spec.ts`「JLPT 词库…」。
- [x] AI 聊天补全（应用不调用任何 AI 接口）：
  - 复制提示词（最多 30 条，含可选场景），粘贴回复后自动提取 JSON 并校验字段。
  - 按原文配对，对不上时按读音配对，然后填入确认卡。你自己写的中文意思和本地读音保留。
  - 手动填写表单里可以只复制这一条，回复只填空白项。
  - 设置里的批量补中文同样可用：先预览再写入。
  - 旧版保存的 API Key 在启动时清除。
  - 整个过程应用不发出网络请求。
  证据：`chat-ai.test.ts`、`core.spec.ts`「AI 聊天补全…」。
- [x] 批量粘贴：解析多种分隔符并去重，已有的表达只补场景。证据：`entries.test.ts`。
- [ ] MOJi 辞書网页查词链接在手机上可以打开（mojidict.com 拒绝自动化访问，未验证）。

## JLPT 词库

- [x] N5–N1 共 10,654 词。每条都有单词和中文意思，不含 HTML，id 不重复。证据：`jlpt-deck.test.ts`。
- [x] 按级别切换、搜索、按真题频度筛选、隐藏已收录，以及「选前 10 个」。证据：`core.spec.ts`「JLPT 词库…」。
- [x] 加入前确认数量，可以选场景，加入后显示已收录。证据：`core.spec.ts`。
- [x] 已在词库的单词只补空着的内容和场景。证据：`jlpt-deck.test.ts`。
- [x] 撤销上一次加入；已复习过的单词保留。证据：`jlpt-deck.test.ts`、`core.spec.ts`。

## 复习与演练

- [x] 新表达按收录顺序出现，受每日上限限制；评分后排到以后。证据：`review.test.ts`。
- [x] 答错的学习中卡片在 20 分钟内再次出现；撤销评分恢复原状态。证据：`review.test.ts`、`core.spec.ts`「复习…」。
- [x] 到期复习优先，可以只复习某个场景。证据：`review.test.ts`。
- [x] 三种题型按复习次数轮换：
  - 没有中文意思时只出认读题；
  - 原句含目标词时才出填空题。
  证据：`review.test.ts`。
- [x] 场景演练：看中文说日语，不熟的加入今天的复习。证据：`review.test.ts`、`core.spec.ts`「场景演练…」。
- [x] 掌握度按记忆稳定性分级，间隔用中文显示。证据：`review.test.ts`。

## 场景与词库

- [x] 首页显示默认场景地图，每个场景显示表达数量。证据：`core.spec.ts`「首次打开…」。
- [x] 新建场景，在词库按场景筛选；删除场景后表达保留。同名场景会被拒绝。证据：`core.spec.ts`、`entries.test.ts`。
- [x] 检索日语、读音、中文和原句，并按场景、类型筛选。证据：`entries.test.ts`、`core.spec.ts`。
- [x] 编辑时保留学习进度；删除需要两次确认，并同时移除复习记录。证据：`entries.test.ts`、`core.spec.ts`。
- [x] 批量补中文意思：先预览再写入，可以撤销。证据：`entries.test.ts`、`core.spec.ts`。
- [x] 一次性去掉旧版留下的英文意思和备注里的英文行，可以还原；旧版迁移不再导入英文。证据：`entries.test.ts`、`migration.test.ts`。

## 朗读

- [x] 识别 ja-JP 和安卓的 ja_JP 语音，优先用本机语音。证据：`speech.test.ts`、`core.spec.ts`「朗读…」，使用 Web Speech 测试替身。
- [x] 本机没有日语语音时改用 Google 在线朗读：请求不带来源页，长文本自动切分。证据：`speech.test.ts`、`core.spec.ts`，使用拦截后的请求。
- [ ] 在 GitHub Pages 域名上的真机 Google 朗读，以及安卓和 iOS 的日语语音。

## 数据安全

- [x] 旧版数据库升级：转换为场景和表达，保留学习进度和复习记录，旧表原样保留。坏记录跳过并计数。证据：`migration.test.ts`。
- [x] 完整备份在另一台设备恢复：先预览，再次恢复全部相同，可以撤销；同一条表达取较新的版本。证据：`backup.test.ts`、`core.spec.ts`「备份…」。
- [x] 读取旧版（v1）备份并转换，拒绝无效文件。证据：`backup.test.ts`。
- [x] 加密备份：随机盐和 IV，拒绝错误口令和被篡改的文件。证据：`backup.test.ts`。
- [x] 偏好设置（含场景数组）可以写入并重新读取。证据：`entries.test.ts`、`core.spec.ts`「设置…」。

## 应用与离线

- [x] PWA 更新等待确认，刷新后离线保留词库；只有旧版页面打开时，新版直接接管。证据：`pwa-upgrade.spec.ts`、`pwa-legacy.spec.ts`。
- [x] 升级后显示本次更新内容。证据：`app-update.spec.ts`、`app-update.test.ts`。
- [x] 手机宽度：底部导航和收录按钮正常，页面不横向溢出。证据：`core.spec.ts`「手机宽度…」。
- [ ] 真机安装到主屏幕和离线使用（iOS Safari、安卓 Chrome）。
