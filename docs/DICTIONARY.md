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

## 4. 查词索引与日语解释（`public/lookup/`）

- 来源：
  - 索引：上面的 JLPT 词库、LDream 词典和 JMdict 常用词合并而成。
  - 日语解释和例句：日本語版ウィクショナリー（ja.wiktionary），经 kaikki.org（wiktextract）导出的 JSONL。许可 CC BY-SA 4.0，见 `public/lookup/NOTICE.txt`。
- `index.json`（约 0.9 MB，预缓存）：27,176 行，每行 `[写法, 读音, 级别, 常用标记]`，按 JLPT 级别和常用度排序。级别 5–1 对应 N5–N1，0 为无级别。JLPT 词库里外来词的「读音」常是英文原词，这类读音已去掉。
- `ja-00.json` … `ja-31.json`（约 3.4 MB，第一次查到时下载并缓存）：21,414 个词的 `[词性, 日语解释[], 例句[]]`。
  - 去掉古语、废语、粗俗和成人义项，以及只写「〜を参照」的条目；词形变化指向原词。
  - 每个词最多 4 条解释（每条不超过 90 字）、2 个例句（不超过 60 字）。
- 用途（`src/data/lookup.ts`）：
  - 收录页输入一行时模糊查询：完全一致、前缀、包含（两个字以上），平假名和片假名都能查；也能用中文反查 JLPT 词库。
  - 查词详情合并 JLPT 中文意思、日语解释、例句和共用汉字的相关词；加入确认卡时日语解释写进备注。
  - 词条页的「词语关联」。
- 重建：`python -I scripts/build-lookup.py <jmdict-common.zip> <kaikki-ja.jsonl>`，脚本会校验 JMdict 的 SHA-256。

## 5. Kuromoji 分词（`public/morphology/`）

- Kuromoji 0.1.2 + IPADIC（Apache 2.0），在 Web Worker 中运行。JMdict 查不到时，用它为短语和句子推测读音。
- 资源约 17 MB，第一次用时下载，之后从缓存读取。
- `npm run dev` / `npm run build` 之前，由 `scripts/prepare-morphology.mjs` 复制。

## 外部查词

收录表单和确认卡上的「MOJi」按钮会打开 `https://www.mojidict.com/searchText/<词>`。MOJi 的接口只允许它自己的网站跨域访问，`3parts/MOJiBobPlugin` 用的是模拟官方 App 的私有接口，所以应用不直接调用 MOJi 接口，只跳转网页。
