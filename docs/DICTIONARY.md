# 离线词典与词库数据

所有数据都是静态 JSON，随应用部署，并由 Service Worker 预缓存，离线也能用。词典数据和用户数据分开，更新词典不需要迁移数据库。

## 1. JLPT 词库（`public/jlpt-deck/`）

- 来源：「【egg rolls】JLPT N1-N5 一万词」，作者 5mdld，https://github.com/5mdld/anki-jlpt-decks，取自 `deck-source/notes.csv`（2026-11-20，提交 bfcaf2f3）。
- 许可：**CC BY-NC 4.0**（署名—非商业性使用），见 `public/jlpt-deck/NOTICE.txt`。本应用免费、非商业使用；不得把带这份数据的版本拿去售卖。
- 规模：N5 807、N4 757、N3 1818、N2 3214、N1 4058，共 10,654 词，约 1.3 MB。
- 格式：每个级别一个文件（`n5.json` … `n1.json`），每条为 `[id, 单词, 读音, 词性, 中文意思, 例句, 例句中文, 频度, 标记]`。
  - 频度：1 高频、2 中频、3 低频、0 未分（N4 / N5）。
  - 标记：`k` 片假名词、`o` 拟声拟态词。
  - 顺序沿用牌组：N4 / N5 由易到难，N3 以上按词频。
- 只取文字，没有使用音频、繁体中文和卡片模板。
- 用途：
  - 「JLPT 词库」页面浏览并加入学习（`src/data/jlpt-deck.ts`）。
  - 收录时优先从这里带出中文意思、例句、级别和词性。
- 重建：`python -I scripts/build-jlpt-deck.py <notes.csv>`。

## 2. JLPT 中文词典（`public/jlpt/`）

- 来源：「小梦的词书」LDream-wordbook（https://github.com/QZLDream/LDream-wordbook）附带的 `dict_ja.db`。
- 许可：CC BY-SA 4.0，各部分的来源见 `public/jlpt/NOTICE.txt`：
  - JMdict
  - 维基词典
  - Tatoeba 例句（CC BY 2.0 FR）
  - tanos JLPT 词表（CC BY）
- 规模：7,900 条，约 1.3 MB，分 32 个桶（`jlpt-00.json` … `jlpt-31.json`），分桶规则与 JMdict 相同。
- 每条为 `[读音, 中文意思, 级别, 例句, 例句中文, 中文来源]`。来源为 `ecdict` 的中文是按英文释义自动匹配的，界面会提示「仅供参考」。
- 用途：JLPT 词库查不到的词，用它补中文意思和例句（`src/data/jlpt.ts`）。
- 重建：`python -I scripts/build-jlpt.py <dict_ja.db>`。

两份数据的许可不同（CC BY-NC 与 CC BY-SA），所以分开存放，不合并成一个文件。

## 3. JMdict 常用词（`public/dictionary/`）

- 来源：JMdict 常用词（jmdict-simplified 3.6.2 common 版，数据日期 2026-12-07），CC BY-SA 4.0，见 `public/dictionary/NOTICE.txt`。
- 只保留日语：每个写法（规范化后）对应它的假名读音列表，共 49,742 个写法，约 1.7 MB，分 32 个桶。英文义项和条目编号已去掉。
- 用途：推测单词读音（`src/data/reading.ts`）。
- 重建：`python scripts/build-dictionary.py <archive>`，脚本会校验 SHA-256。

## 4. 查词：完整词表、中文意思与日语解释（`public/lookup/`）

### 来源

| 来源 | 用途 | 许可 |
| --- | --- | --- |
| JMdict 完整版（jmdict-simplified 3.6.2，219,426 条，只用写法、读音和常用标记） | 完整词表 | CC BY-SA 4.0（EDRDG） |
| 日本語版ウィクショナリー（kaikki.org / wiktextract，2026-12-13） | 日语解释、日语例句 | CC BY-SA 4.0 |
| 中文维基词典的日语词条（「日语」「日語」两个分类，kaikki.org / wiktextract，2026-12-13） | 中文意思、带中文翻译的例句 | CC BY-SA 4.0 |
| 日本語 WordNet 2.1（NICT、Francis Bond 等） | 维基词典没有日语解释时补上 | WordNet 许可，见 `public/lookup/WORDNET-LICENSE.txt` |
| zhconv 1.4.3 附带的繁简对照表 | 生成时把繁体中文转成简体，不随应用发布 | MIT |

署名和修改说明见 `public/lookup/NOTICE.txt`。

### 文件

| 文件 | 内容 | 大小 | 何时下载 |
| --- | --- | --- | --- |
| `index.json` | 常用词 27,197 行 `[写法, 读音, 级别, 常用标记]`，按 JLPT 级别和常用度排序。级别 5–1 对应 N5–N1。 | 0.9 MB | 预缓存 |
| `full-00.json` … `full-63.json` | JMdict 其余写法 263,637 个 `[写法, 读音]`，按规范化后的第一个字分桶（写法、读音各放一次） | 共 15 MB，每个 67–670 KB | 查到哪个桶下载哪个 |
| `word-000.json` … `word-255.json` | 109,276 个词的 `[词性, 日语解释[], 日语例句[], 解释来源, 中文意思[], [日语例句, 中文翻译][]]` | 共 16 MB，每个 54–76 KB | 同上 |

- 日语解释：97,158 个词，其中 74,305 个来自维基词典，22,853 个来自日本語 WordNet（`解释来源` 为 `n`，由英文 WordNet 翻译而来，界面会提示可能生硬）。
- 中文意思：50,226 个词。维基词典「日语」分类多为词典式文本（`会計【かいけい】 名 1. 会计… 2. 算账…`），脚本取出词性、编号义项和「日语短语 / 中文」例句。
- 每个词最多 4 条日语解释（每条不超过 90 字）、5 条中文意思（每条不超过 60 字）、2 个例句；去掉古语、废语、粗俗和成人义项，以及只写「〜を参照」的条目。
- 分桶用 31 进制哈希（与 `src/data/lookup.ts` 的 `bucketOf` 相同）。
- JLPT 词库里外来词的「读音」常是英文原词（route、computer），这类读音不进词表、也不显示。

### 查询规则（`src/data/lookup.ts`）

- 收录页输入一行时：先在常用词表里找完全一致、开头一致、包含（两个字以上）；不够 12 个时再查完整词表里同一开头的词（只找完全一致和开头一致）。平假名和片假名都能查；也能用中文反查 JLPT 词库。
- 详情里的中文意思：JLPT 词库 / JLPT 词典核对过的优先；只有自动匹配的（「仅供参考」）或没有时，用中文维基词典的前三个义项。其余维基词典义项另外列出。
- 自动整理和「加入确认卡」用同样的规则填中文意思；日语解释的前两条写进备注；没有例句时用带中文翻译的例句。
- 词条页的「词语关联」只用常用词表。

### 场景读物（`src/data/reader.ts`）

先用词条里保存的例句和备注里的「场景句：」（AI 补全时写入），再依次从 Tatoeba、JLPT 词库、维基词典取例句（最多两句），最后用备注里的「例：」补足，共最多三句；只收真正含有该表达的日语句子，完整句子优先，界面逐句标明来源。不生成句子。

### 重建

```
python -I scripts/build-lookup.py <jmdict-eng-3.6.2+20261208010459.json.zip> <ja.wiktionary jsonl> \
    <zh.wiktionary 日语 jsonl> <zh.wiktionary 日語 jsonl> <wnja-2.1.xml> <zh2hans.json>
```

脚本校验每个输入文件的 SHA-256（见脚本里的 `SOURCES`），约 45 秒。`zh2hans.json` 是 zhconv 1.4.3 源码包里 `zhcdict.json` 的 `zh2Hans` 部分。

文件名不带哈希。改数据格式时，同时改文件名和 `vite.config.ts` 里的缓存名，旧缓存在 `src/main.ts` 启动时删除。

## 5. Kuromoji 分词（`public/morphology/`）

- Kuromoji 0.1.2 + IPADIC（Apache 2.0），在 Web Worker 中运行。JMdict 查不到时，用它为短语和句子推测读音。
- 资源约 17 MB，第一次用时下载，之后从缓存读取。
- `npm run dev` / `npm run build` 之前，由 `scripts/prepare-morphology.mjs` 复制。

## 单词插图

- 来源：Microsoft Fluent Emoji（3D），MIT 许可，取自 npm 包 `@lobehub/fluent-emoji-3d` 1.1.0 的 WebP 文件，见 `public/pictures/NOTICE.txt`。
- `design/pictures.txt` 是人工挑选的「图 → 词」对照，`scripts/build-pictures.mjs` 由它生成 `public/pictures/` 和 `src/data/pictures.json`。共 555 张图、1,538 个词，约 3.6 MB，看到哪张下载哪张，之后离线可用。
- 短语和句子用里面最长的、有图的词；对不上就没有图。

## 拆开看

`src/data/breakdown.ts` 在句子里找 JLPT 词库收录的词，用 `inflect.ts` 把变形对回词典里的写法，读音和意思都取自词库。查不到的词不列出来，也不解释语法。

## 外部查词

收录表单和确认卡上的「MOJi」按钮会打开 `https://www.mojidict.com/searchText/<词>`。MOJi 的接口只允许它自己的网站跨域访问，`3parts/MOJiBobPlugin` 用的是模拟官方 App 的私有接口，所以应用不直接调用 MOJi 接口，只跳转网页。
