# Kotoba OS 功能验收清单

本清单依据 [产品需求](PRD.md) 和 [开发路线图](ROADMAP.md)。只有使用真实数据路径验证通过的能力才勾选。未勾选项在后续版本继续实现，注明局部已实现的范围。每次提交前更新本表及 [测试结果](TEST_PLAN.md)。

## 日常词汇流程

- [x] 首页直接收词，自动整理后先显示词形、假名和已有释义，确认入库。进阶编辑与原始收件箱可继续使用。证据：`dictionary.spec.ts`。
- [x] 到期和新词分开显示。逐词回忆后报告是否想起来，忘记的词到期重新出现。词库可见真实学习状态和下次时间。证据：`study.spec.ts`。
- [x] 独立单词听写在播放前解释题目类型和答法。核对保存首次作答，错题支持当场重听重写及后续排程。朗读失败给出处理办法且不计为播放。证据：`study.spec.ts`、`speech.spec.ts`。

## P0 · 收录、整理和知识库

- [x] 快速收录原文、来源及时间，刷新后可查。证据：`backup.test.ts`、`phase-one.spec.ts`。
- [x] 首页自动整理词汇和短语，预填可采用的离线词典义项，保存待确认草稿后一次确认入库。证据：`dictionary.spec.ts`、`organize.test.ts`。
- [x] 收件箱分页，TXT、CSV、JSON 原文导入前预览，确认后事务写入。证据：`organize.test.ts`、`organize.spec.ts`。
- [x] 统一知识模型、规则候选、编辑候选并选择入库。证据：`organize.test.ts`、`organize.spec.ts`。
- [x] 同形表达可分开保存，人工确定重复时记为再次遇见并保留上下文。证据：`organize.test.ts`。
- [x] 手动复制 AI 提示、校验候选 JSON、预览并确认入库。证据：`organize.test.ts`、`organize.spec.ts`。
- [x] 候选草稿保存、恢复、随备份迁移；入库后清理草稿。证据：`organize.test.ts`、`morphology.spec.ts`。
- [x] 多条原文的 AI 候选批量校验和事务保存为待确认草稿，本地形态分析记录整理中和失败状态。证据：`organize.spec.ts`、`organize.test.ts`。
- [x] 浏览器日语分词、离线 JMdict 常用英语义项与读音、人工确认使用。证据：`dictionary.spec.ts`。
- [x] Kuromoji 活用形态分析、保留源形式、原形候选和缓存后离线分析。证据：`morphology.spec.ts`。
- [ ] 中日文释义及搭配的本地自动补全。
- [x] 同音和不同表记查重提示。不同表记须同时满足读音及词义证据，保留各次遇见。证据：`organize.test.ts`。
- [ ] 进一步完善多音候选补全。
- [x] 知识库当前页批量添加词条级标签、收藏和取消收藏。证据：`organize.test.ts`、`organize.spec.ts`。
- [x] 基础知识检索、标签与释义筛选、分页、条目详情及四种条目读音模式。证据：`organize.spec.ts`、`scale.spec.ts`。
- [x] 自定义父子标签、编辑、关联到词条或词义、知识库筛选与同维度合并。证据：`organize.test.ts`、`organize.spec.ts`。
- [x] 六维标准标签及子类、上下文与明确来源的规则建议、置信度保留。证据：`organize.test.ts`。
- [x] 次要词义检索、双标签交集。证据：`organize.spec.ts`。
- [x] 任意多个标签取交集、收藏筛选、表达排序及场景专项传递多标签。证据：`organize.spec.ts`。
- [x] 词条、原文与多义项的全文索引，兼容旧库和备份，并支持按遇见次数和掌握阶段排序。证据：`backup.test.ts`、`scale.spec.ts`。
- [x] 检索独立例句、译文及历史遇见原文，恢复旧库和备份后也可按内容查询。证据：`backup.test.ts`、`organize.spec.ts`、`scale.spec.ts`、[实际升级测试](TEST_PLAN.md)。
- [x] 知识库跨页批量选择、清空筛选后的选择、同时添加或移除词条级标签并调整收藏。保留同名词义标签。证据：`organize.spec.ts`、`organize.test.ts`。
- [x] 知识详情中词条、日文释义、例句、搭配和遇见原文支持注音候选与人工校正，随备份保存。证据：`morphology.spec.ts`、`study.test.ts`。
- [ ] 补齐练习选项、动态语料和解析的独立注音编辑。
- [x] 按场景筛选、查看知识与复习统计，从场景进入专项练习。证据：`organize.spec.ts`。
- [x] 场景专项的释义回忆与语料填空可更新已到期的回忆卡。证据：`study.test.ts`、`organize.spec.ts`。
- [x] 场景逐级浏览、父场景去重统计与专项练习继承组合标签范围。证据：`organize.test.ts`、`organize.spec.ts`。
- [ ] 补齐薄弱知识识别依据与浏览器验收、接入其余题型的对应 FSRS 卡片。
- [x] 知识 CSV 导出的文件内容验收。证据：`organize.spec.ts`。

## P0 · 学习与记忆

- [x] 使用 ts-fsrs 建卡、四级反馈、目标保持率、到期优先、防重复提交、关联卡隔离。证据：`study.test.ts`。
- [x] 5／15／30 分钟计划、按积压限制新卡、主动回忆、单张草稿刷新恢复。证据：`study.test.ts`、`study.spec.ts`。
- [x] 1–90 分钟自定义，按训练模式暂停和恢复整轮完成数及题目草稿。证据：`study.test.ts`、`study.spec.ts`。
- [x] 每日新知识目标可配置，按近期客观题正确率及积压下调，同批新词优先考虑个人真实遇见次数。证据：`study.test.ts`。
- [ ] 按能力维度分配完整计划、长期抽查和历史易忘强化。
- [x] 单条日语听写判分，记录错题并由 FSRS 排重学。证据：`study.test.ts`、`study.spec.ts`。
- [x] 有例句或读音素材时的变式复测，保留复测历史。证据：`study.spec.ts`。
- [x] 听写音频循环、播放计数、可调语速和逐字增删错。证据：`study.test.ts`、`study.spec.ts`（语音接口使用测试替身）。
- [x] 从已收录素材生成搭配听写、例句听写、短文听写及听力填空，支持本地 TTS、判分和逐字差异。证据：`study.test.ts`、`organize.spec.ts`。
- [x] 专项听写可选本地日语语音、调整语速及循环播放，提供播放次数反馈。证据：`organize.spec.ts`（使用测试替身）。
- [x] 兼容 ja_JP 语言代码和联网日语语音；没有日语语音时默认使用内置离线日语引擎（piper-plus + CSS10 模型），断网可用。证据：`speech.test.ts`、`speech.spec.ts`（真实合成，系统语音接口使用测试替身）。
- [x] 独立听写中心、单词和语法听写、逐级提示、听后复述与自评，提示次数和未评分复述随备份保存。证据：`study.test.ts`、`study.spec.ts`、`organize.spec.ts`。
- [ ] Android／iOS 真机日语音频。浏览器自动测试用 Web Speech 测试替身验证调用与播放计数，当前无真机。
- [x] 中文／日语释义回忆、读音双向、原文填空与开放式情景造句。客观错题入库，主观作答保留为未评分。证据：`study.test.ts`、`organize.spec.ts`。
- [x] 日语到中文／日文释义的自评，以及从真实语料生成语法填空。证据：`study.test.ts`。
- [x] 自编搭配、近义和语法选择、排序、纠错与情景填空，客观判分可入错题库。证据：`study.test.ts`、`organize.spec.ts`。
- [x] 自编听音辨词，播放当前知识点词形并判分。证据：`study.test.ts`。
- [ ] 基于真实素材自动生成其余客观题及干扰项。
- [x] 错题原因保存、按同类筛选、错题分页及旧记录迁移。证据：`study.spec.ts`、`backup.test.ts`。
- [x] 同类错题专项队列与近期已记录错因计数。证据：`study.test.ts`。
- [ ] 自动识别未标注错因、远期抽查和专项队列浏览器验收。
- [x] 按最近的已评估作答和实际用语记录呈现分维度证据和动态阶段，缺少样本时显示未评估。证据：`study.test.ts`、`study.spec.ts`。
- [ ] 独立口语评估、跨时间 L4/L5 进阶长周期验收。

## P0 · 数据、体验和发布

- [x] IndexedDB 持久化、跨版本索引迁移、完整 JSON、预览恢复、同 ID 冲突整体回滚、复习与错题备份。证据：`backup.test.ts`、`study.test.ts`、`phase-one.spec.ts`。
- [x] 可选加密备份、应用内定期提醒、浏览器持久化申请 UI。证据：`encrypted-backup.test.ts`、`encrypted-backup.spec.ts`。申请测试模拟浏览器批准；实际是否批准由浏览器决定。
- [x] 删除知识点需要双重确认，事务清理关联数据并保留收件箱原文。证据：`study.test.ts`、`organize.spec.ts`。
- [x] Cloud Chromium 验证 360px 移动布局与核心原文流程离线可用。证据：`phase-one.spec.ts`、`organize.spec.ts`、`study.spec.ts`。
- [x] 真实浏览器 50,000 条知识及学习卡的分页、过滤和复习队列。证据：`scale.spec.ts`。
- [x] 50,000 条知识、50,000 张卡片的明文备份、预览与完整恢复。证据：`scale.spec.ts`。
- [x] 50,000 条 TXT 原文的预览、写入进度和重开分页。证据：`raw-import.spec.ts`。
- [x] PWA 更新可确认后刷新，验证新版离线保留原文，以及真实旧发布 `ecdaab5` 更新后的无损重开。证据：`pwa-upgrade.spec.ts`、[测试记录](TEST_PLAN.md)。
- [ ] Android／iOS 真机和完整桌面浏览器矩阵。已验证 Chromium 全量和 Firefox 离线子集，当前环境缺少 WebKit 系统库，详见 [测试记录](TEST_PLAN.md)。
- [x] 跟随系统、浅色、深色主题切换，刷新后保留设置。证据：`organize.spec.ts`。
- [x] 手机四项图标底栏和更多面板，支持触屏切换、拖动关闭、键盘焦点恢复和桌面响应式切换。证据：`mobile-navigation.spec.ts`。
- [ ] 中日文界面切换、全页面视觉验收、安装体验验收。
- [x] GitHub Pages 正式发布，页面及构建资源可访问。
- [x] 回到前台和每小时检查新版本，离开应用且无未保存输入时后台自动更新，升级后显示更新要点。证据：`app-update.test.ts`、`app-update.spec.ts`。
- [x] “更多”中的版本更新页：版本号、构建与检查时间、手动检查、立即更新和自动更新开关（默认打开）。证据：`app-update.test.ts`、`update-center.spec.ts`。
- [x] 只开着早期版本页面时，新版 Service Worker 直接接管，避免设备卡在旧版；新版页面仍等待确认。证据：`pwa-legacy.spec.ts`、`pwa-upgrade.spec.ts`。
- [ ] 正式站点的完整独立端到端验收。已在正式站点的 390px Chromium 隔离会话验证入库、跨表记全文查询与排序入口，详见 [测试记录](TEST_PLAN.md)。

## P1 · 进阶应用

- [x] 实际用语日志、14 日真实新增和复习趋势、客观题正确率。证据：`study.spec.ts`。
- [x] 14 日新增折线与复习柱形各用独立刻度，同步选日，支持触屏、键盘按钮、深色主题和空状态。证据：`dashboard.spec.ts`、`study.spec.ts`。
- [x] 从词条保存、查询和跳转人工知识关联。证据：`study.spec.ts`。
- [x] 从个人词条的场景标签生成实际运用任务，用户记录真实结果。长期统计提供本周、本月、全年数据与阶段分布，FSRS 保持率独立呈现。证据：`study.test.ts`、`study.spec.ts`。
- [ ] 自动生成关系、场景和能力维度汇总、跨周期增长趋势。
- [ ] 可选 AI 服务、变式生成及主观表达评价，外发内容逐次受用户控制。

## P2 · 扩展

- [ ] 语音识别、发音和音调评价、高级 AI 对话。
- [ ] 多设备同步、OCR、Android 分享、浏览器插件、第三方 App 集成。
