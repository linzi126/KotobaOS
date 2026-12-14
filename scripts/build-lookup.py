"""生成收录页「词典查询」用的离线数据。

用法：
  python -I scripts/build-lookup.py <jmdict-eng-3.6.2+20261208010459.json.zip> <ja.wiktionary jsonl>
      <zh.wiktionary 日语 jsonl> <zh.wiktionary 日語 jsonl> <wnja-2.1.xml> <zh2hans.json>

来源（全部校验 SHA-256，见 SOURCES）：
- JMdict 完整版（jmdict-simplified，只用写法、读音和常用标记，不用英文释义）。
- 日本語版ウィクショナリー（kaikki.org / wiktextract 提取）：日语解释和例句。
- 中文维基词典的日语词条（kaikki.org / wiktextract 提取，「日语」和「日語」两个分类）：中文意思和例句。
- 日本語 WordNet 2.1：维基词典没有日语解释时补上。
- zh2hans.json：zhconv 1.4.3（MIT）附带的繁简对照表，只在生成时把繁体中文转成简体，不随应用发布。

输出 public/lookup/：
- index.json：常用词表 [[写法, 读音, 级别, 标记], …]，按常用程度排序，打开收录页时下载，用于模糊查询和相关词。
  来源：JMdict 常用词、JLPT 词库（public/jlpt-deck）、LDream 词典（public/jlpt）。级别 5..1 对应 N5..N1；标记 c = 常用。
- full-00.json … full-63.json：JMdict 其余写法 [[写法, 读音], …]，按规范化后的第一个字分桶（写法和读音各放一次），
  只在完全一致或开头一致时查，用到哪个桶下载哪个。
- word-000.json … word-255.json：每个词的解释，按规范化写法分桶：
  {写法: [词性, [日语解释…], [日语例句…], 日语解释来源, [中文意思…], [[日语例句, 中文翻译]…]]}
  日语解释来源：w = 维基词典，n = 日本語 WordNet（由英文 WordNet 翻译而来，较生硬）。
"""
import hashlib
import json
import re
import sys
import unicodedata
import xml.etree.ElementTree as ET
import zipfile
from pathlib import Path

SOURCES = {
    'jmdict': '7588faf8783b5b99f3b8da6c0e2a6219038e38369081c36a25c81b1a58bbfa32',
    'jawikt': '7cb7524a4c670cc9485846ecfab790695fc56c03b4d0d842bfb29bdeefb3d242',
    'zh-hans': '5af7f998409ea83b9661d37a29edd2879917d9c9e91a9c3508e42e5edf8102e3',
    'zh-hant': 'c7390f1277ef0bbb93885e421555c7c3c12a2a93c7bef6b14a8bf1943586b635',
    'wordnet': '0e08760cd3fd82ac583b846d210a7db25282378af28e8d6c1612aaac51139919',
    'zh2hans': '014b9ae4a983e1328a2c0a54e343fd9346a5ce4f68a5e178e2e6fa7c54df70c6',
}
FULL_BUCKETS = 64
WORD_BUCKETS = 256
ROOT = Path(__file__).resolve().parent.parent
POS = {
    'noun': '名词', 'verb': '动词', 'adj': '形容词', 'adj_noun': '形容动词', 'adv': '副词', 'phrase': '短语',
    'suffix': '后缀', 'prefix': '前缀', 'intj': '感叹词', 'pron': '代词', 'particle': '助词', 'conj': '接续词',
    'adnominal': '连体词', 'num': '数词', 'counter': '量词', 'proverb': '谚语', 'abbrev': '缩略语', 'idiom': '惯用语',
}
# 中文维基词典「日语」词条里的日式词性缩写。
ZH_POS = [('形動', '形容动词'), ('連体', '连体词'), ('接尾', '后缀'), ('接頭', '前缀'), ('感', '感叹词'), ('副', '副词'),
          ('形', '形容词'), ('自', '动词'), ('他', '动词'), ('動', '动词'), ('名', '名词'), ('代', '代词'), ('接', '接续词')]
SKIP_KANJI = {'iK', 'rK', 'sK', 'oK'}
SKIP_KANA = {'ik', 'rk', 'sk', 'ok'}
KANA = re.compile('[぀-ヿ]')
HAN = re.compile('[一-鿿]')


def check(path: Path, name: str) -> Path:
    digest = hashlib.sha256()
    with path.open('rb') as source:
        for chunk in iter(lambda: source.read(1 << 20), b''):
            digest.update(chunk)
    if digest.hexdigest() != SOURCES[name]:
        raise SystemExit(f'{name} 校验失败：{path}')
    return path


def normalized(value: str) -> str:
    text = unicodedata.normalize('NFKC', value).strip().lower()
    return ''.join(chr(ord(c) - 96) if 'ァ' <= c <= 'ヶ' else c for c in text)


def bucket(key: str, buckets: int) -> int:
    h = 0
    for ch in key:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % buckets


def clip(text: str, limit: int) -> str:
    text = re.sub(r'\s+', ' ', text).strip()
    return text if len(text) <= limit else text[:limit - 1] + '…'


class Simplifier:
    """繁体转简体：按对照表最长匹配。"""

    def __init__(self, table: dict[str, str]):
        self.table = table
        self.longest = max(map(len, table))

    def __call__(self, text: str) -> str:
        out, i = [], 0
        while i < len(text):
            for size in range(min(self.longest, len(text) - i), 0, -1):
                piece = text[i:i + size]
                if piece in self.table:
                    out.append(self.table[piece])
                    i += size
                    break
            else:
                out.append(text[i])
                i += 1
        return ''.join(out)


def load_jmdict(jmdict_zip: Path):
    """返回 (常用词表, 其余写法)。"""
    with zipfile.ZipFile(jmdict_zip) as source:
        name = next(n for n in source.namelist() if n.endswith('.json'))
        data = json.loads(source.read(name))
    rows: dict[tuple[str, str], list] = {}

    def add(word: str, reading: str, level: int = 0, common: bool = False, order: int = 10**9):
        word, reading = word.strip(), reading.strip()
        if not word:
            return
        # JLPT 词库里外来词的“读音”常是英文原词（route、(フ) début），不当读音。
        if reading == word or not KANA.search(reading) or re.search('[A-Za-z]', reading):
            reading = ''
        key = (word, reading)
        row = rows.get(key)
        if row is None:
            rows[key] = [word, reading, level, 'c' if common else '', order]
        else:
            if level and (not row[2] or level > row[2]):
                row[2] = level
            if common:
                row[3] = 'c'
            row[4] = min(row[4], order)

    # JLPT 词库与 LDream 词典：带级别，最优先。
    levels = {'n5': 5, 'n4': 4, 'n3': 3, 'n2': 2, 'n1': 1}
    for name, level in levels.items():
        for i, row in enumerate(json.loads((ROOT / 'public' / 'jlpt-deck' / f'{name}.json').read_text(encoding='utf-8'))):
            add(row[1].strip('〜'), row[2], level, True, (5 - level) * 5000 + i)
    for index in range(32):
        for key, entries in json.loads((ROOT / 'public' / 'jlpt' / f'jlpt-{index:02d}.json').read_text(encoding='utf-8')).items():
            for reading, _meaning, level, *_ in entries:
                add(key, reading, levels.get(level.lower(), 0), True, 30000)

    full: list[tuple[str, str]] = []
    for i, word in enumerate(data['words']):
        kanji = [k for k in word['kanji'] if not SKIP_KANJI & set(k['tags'])]
        kana = [k for k in word['kana'] if not SKIP_KANA & set(k['tags'])]
        if not kana:
            continue
        common = any(k['common'] for k in word['kanji'] + word['kana'])
        usually_kana = not kanji or any('uk' in s.get('misc', []) for s in word['sense'])

        def reading_for(form: str) -> str:
            fitting = [k for k in kana if '*' in k['appliesToKanji'] or form in k['appliesToKanji']]
            fitting.sort(key=lambda k: not k['common'])
            return (fitting or kana)[0]['text']

        if common:
            # 常用词：常用写法进常用词表（保留片假名原样）。
            for form in [k for k in kanji if k['common']]:
                add(form['text'], reading_for(form['text']), 0, True, 40000 + i)
            if usually_kana:
                add((([k for k in kana if k['common']]) or kana)[0]['text'], '', 0, True, 40000 + i)
        for form in kanji:
            full.append((form['text'], reading_for(form['text'])))
        if usually_kana:
            full.extend((k['text'], '') for k in kana)
    core = sorted(rows.values(), key=lambda r: (r[4], len(r[0])))
    in_core = {(r[0], r[1]) for r in core} | {(r[0], '') for r in core}
    rest = list(dict.fromkeys(item for item in full if item not in in_core and (item[0], '') not in in_core))
    return core, rest


def load_jawikt(jsonl: Path):
    entries: dict[str, list] = {}
    redirects: dict[str, str] = {}
    for line in jsonl.open(encoding='utf-8'):
        d = json.loads(line)
        word, pos = d.get('word', ''), d.get('pos', '')
        if pos in ('name', 'character', 'symbol', 'romanization'):
            for s in d.get('senses', []):
                for f in s.get('form_of', []):
                    redirects.setdefault(word, f.get('word', ''))
            continue
        defs, examples = [], []
        for s in d.get('senses', []):
            if 'form_of' in s or 'alt_of' in s or not s.get('glosses'):
                for f in s.get('form_of', []):
                    redirects.setdefault(word, f.get('word', ''))
                continue
            if {'archaic', 'obsolete', 'vulgar', 'dated'} & set(s.get('tags', [])) or {'sex', 'vulgar'} & set(s.get('topics', [])):
                continue
            gloss = clip('；'.join(s['glosses']), 90)
            # 「…」を参照 之类只是跳转说明，不算释义。
            if re.fullmatch(r'.*を参照。?', gloss) or gloss.endswith('の漢字表記。'):
                continue
            if gloss and gloss not in defs:
                defs.append(gloss)
            for e in s.get('examples', []):
                text = e.get('text', '').strip()
                # 文学作品引文多为旧式表达，只取自编的短例句。
                if text and not e.get('ref') and len(text) <= 60 and text not in examples:
                    examples.append(text)
        if not defs:
            continue
        entries.setdefault(word, []).append((POS.get(pos, ''), defs, examples))
    # 同一个词有多个词性时，义项最多的那个排在前面。
    merged: dict[str, list] = {}
    for word, groups in entries.items():
        groups.sort(key=lambda g: -len(g[1]))
        defs = [d for g in groups for d in g[1]]
        examples = [e for g in groups for e in g[2]]
        merged[word] = [groups[0][0], list(dict.fromkeys(defs)), list(dict.fromkeys(examples))]
    return merged, redirects


def load_wordnet(xml: Path):
    """日本語 WordNet：词 → 各义项的日语定义（按 JSemCor 频度排序）。"""
    definitions: dict[str, str] = {}
    senses: dict[str, list[tuple[int, str]]] = {}
    for _event, el in ET.iterparse(xml, events=('end',)):
        if el.tag == 'LexicalEntry':
            word = el.find('Lemma').get('writtenForm')
            for s in el.findall('Sense'):
                count = sum(int(c.text or 0) for c in s.findall('Count'))
                senses.setdefault(word, []).append((count, s.get('synset')))
            el.clear()
        elif el.tag == 'Synset':
            for d in el.findall('Definition'):
                if d.text and d.text.strip():
                    definitions[el.get('id')] = d.text.strip()
                    break
            el.clear()
    result: dict[str, list[str]] = {}
    for word, items in senses.items():
        items.sort(key=lambda item: -item[0])
        defs = [clip(definitions[s], 90) for _c, s in items if s in definitions]
        if defs:
            result[word] = list(dict.fromkeys(defs))
    return result


def zh_pos(line: str) -> str:
    for mark, name in ZH_POS:
        if line.startswith(mark):
            return name
    return ''


def parse_zh_text(word: str, gloss: str, simplify) -> tuple[str, list[str], list[list[str]]]:
    """「日语」分类：从词典式文本里取词性、编号义项和「日语短语 / 中文」例句。"""
    lines = [line.strip() for line in gloss.split('\n') if line.strip()]
    if lines and '【' in lines[0]:
        lines = lines[1:]
    pos = ''
    if lines and len(lines[0]) <= 8 and not lines[0].endswith('。') and zh_pos(lines[0]):
        pos = zh_pos(lines[0])
        lines = lines[1:]
    meanings, examples = [], []
    numbered = any(re.match(r'^\d+[.．、]\s*', line) for line in lines)
    i = 0
    while i < len(lines):
        line = lines[i]
        m = re.match(r'^\d+[.．、]\s*(.*)$', line)
        text = m.group(1) if m else line
        nxt = lines[i + 1] if i + 1 < len(lines) else ''
        if KANA.search(text) and nxt and not KANA.search(nxt) and HAN.search(nxt) and not re.match(r'^\d+[.．、]', nxt):
            # 日语短语后面紧跟中文翻译。
            if len(text) <= 40:
                examples.append([text, simplify(nxt.rstrip('。'))])
            i += 2
            continue
        if (m or not numbered) and HAN.search(text) and not KANA.search(text):
            meanings.append(clip(simplify(text.rstrip('。')), 60))
        i += 1
    return pos, meanings, examples


def load_zhwikt(paths: list[Path], simplify):
    entries: dict[str, list] = {}
    alias: dict[str, str] = {}
    for path in paths:
        for line in path.open(encoding='utf-8'):
            d = json.loads(line)
            word, pos = d.get('word', ''), d.get('pos', '')
            if pos in ('name', 'character', 'symbol', 'romanization', 'soft-redirect'):
                continue
            meanings, examples, kind = [], [], POS.get(pos, '')
            for s in d.get('senses', []):
                if s.get('form_of') or s.get('alt_of') or not s.get('glosses'):
                    continue
                if {'archaic', 'obsolete'} & set(s.get('tags', [])):
                    continue
                gloss = s['glosses'][-1]
                if '\n' in gloss or '【' in gloss:
                    found_pos, found, found_examples = parse_zh_text(word, gloss, simplify)
                    kind = kind or found_pos
                    meanings += found
                    examples += found_examples
                else:
                    text = clip(simplify(gloss.rstrip('。')), 60)
                    if HAN.search(text) and not KANA.search(text):
                        meanings.append(text)
                for e in s.get('examples', []):
                    text, translation = e.get('text', '').strip(), e.get('translation', '').strip()
                    if text and translation and len(text) <= 60:
                        examples.append([text, simplify(translation)])
            meanings = list(dict.fromkeys(m for m in meanings if m))
            if not meanings:
                continue
            row = entries.setdefault(word, [kind, [], []])
            row[0] = row[0] or kind
            row[1] = list(dict.fromkeys(row[1] + meanings))
            row[2] += [e for e in examples if e[0] not in {x[0] for x in row[2]}]
            for form in d.get('forms', []):
                text = form.get('form', '')
                if text and text != word and not {'archaic', 'romanization'} & set(form.get('tags', [])) and KANA.search(text + word):
                    alias.setdefault(text, word)
    return entries, alias


def main(jmdict_zip, jawikt, zh_hans, zh_hant, wordnet, zh2hans) -> None:
    simplify = Simplifier(json.loads(check(Path(zh2hans), 'zh2hans').read_text(encoding='utf-8')))
    core, rest = load_jmdict(check(Path(jmdict_zip), 'jmdict'))
    ja, redirects = load_jawikt(check(Path(jawikt), 'jawikt'))
    zh, alias = load_zhwikt([check(Path(zh_hans), 'zh-hans'), check(Path(zh_hant), 'zh-hant')], simplify)
    wn = load_wordnet(check(Path(wordnet), 'wordnet'))

    words: list[dict] = [{} for _ in range(WORD_BUCKETS)]
    stats = {'ja': 0, 'wordnet': 0, 'zh': 0, 'words': 0}
    for word, reading, *_ in [(r[0], r[1]) for r in core] + rest:
        key = normalized(word)
        target = words[bucket(key, WORD_BUCKETS)]
        if key in target:
            continue
        ja_row = ja.get(word) or ja.get(redirects.get(word, '')) or (ja.get(normalized(word)) if not reading else None)
        source = 'w' if ja_row else ''
        defs, ja_examples, pos = (ja_row[1][:4], ja_row[2][:2], ja_row[0]) if ja_row else ([], [], '')
        if not defs and word in wn:
            defs, source = wn[word][:3], 'n'
        zh_row = zh.get(word) or zh.get(alias.get(word, ''))
        if not zh_row and reading and zh.get(reading) and word in [k for k, v in alias.items() if v == reading]:
            zh_row = zh[reading]
        zh_meanings, zh_examples = (zh_row[1][:5], zh_row[2][:2]) if zh_row else ([], [])
        pos = pos or (zh_row[0] if zh_row else '')
        if not defs and not zh_meanings:
            continue
        target[key] = [pos, defs, ja_examples, source, zh_meanings, zh_examples]
        stats['words'] += 1
        stats['ja'] += source == 'w'
        stats['wordnet'] += source == 'n'
        stats['zh'] += bool(zh_meanings)

    full: list[list] = [[] for _ in range(FULL_BUCKETS)]
    for word, reading in rest:
        first = {normalized(word)[:1]} | ({normalized(reading)[:1]} if reading else set())
        for ch in first:
            if ch:
                full[bucket(ch, FULL_BUCKETS)].append([word, reading] if reading else [word])

    target = ROOT / 'public' / 'lookup'
    target.mkdir(parents=True, exist_ok=True)
    for old in list(target.glob('ja-*.json')) + list(target.glob('full-*.json')) + list(target.glob('word-*.json')):
        old.unlink()
    dump = lambda path, data: path.write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    dump(target / 'index.json', [[w, r, lv, flag] for w, r, lv, flag, _ in core])
    for i, rows in enumerate(full):
        dump(target / f'full-{i:02d}.json', rows)
    for i, data in enumerate(words):
        dump(target / f'word-{i:03d}.json', data)
    print(f"{len(core)} common words, {len(rest)} other forms; {stats['words']} words explained: "
          f"{stats['ja']} Wiktionary + {stats['wordnet']} WordNet Japanese, {stats['zh']} Chinese")


if __name__ == '__main__':
    if len(sys.argv) != 7:
        sys.exit(__doc__)
    main(*sys.argv[1:])
