"""生成收录页「词典查询」用的离线数据。

用法：
  python -I scripts/build-lookup.py <jmdict-eng-common-3.6.2+20261208010459.json.zip> <kaikki 日本語 jsonl>

输出 public/lookup/：
- index.json：可搜索的词表 [[写法, 读音, 级别, 标记], …]，按常用程度排序。
  来源：JMdict 常用词（只用写法和读音）、JLPT 词库（public/jlpt-deck）、LDream 词典（public/jlpt）。
  级别 5..1 对应 N5..N1，0 为未知；标记 c = JMdict 常用。
- ja-00.json … ja-31.json：日语解释（日本語版ウィクショナリー，经 kaikki.org / wiktextract 提取），
  按 search-keys 的规范化写法分桶：{写法: [词性, [释义…], [例句…]]}。

许可：JMdict CC BY-SA 4.0（EDRDG），维基词典 CC BY-SA 4.0（见 public/lookup/NOTICE.txt）。
"""
import hashlib
import json
import re
import sys
import unicodedata
import zipfile
from pathlib import Path

JMDICT_SHA = "6f8cf9c5a04edc5f9f15d2a9f858cdd7fd2d7634c40820549dce8565ce579569"
BUCKETS = 32
ROOT = Path(__file__).resolve().parent.parent
POS = {
    'noun': '名词', 'verb': '动词', 'adj': '形容词', 'adj_noun': '形容动词', 'adv': '副词', 'phrase': '短语',
    'suffix': '后缀', 'prefix': '前缀', 'intj': '感叹词', 'pron': '代词', 'particle': '助词', 'conj': '接续词',
    'adnominal': '连体词', 'num': '数词', 'counter': '量词', 'proverb': '谚语', 'abbrev': '缩略语', 'idiom': '惯用语',
}


def normalized(value: str) -> str:
    text = unicodedata.normalize('NFKC', value).strip().lower()
    return ''.join(chr(ord(c) - 96) if 'ァ' <= c <= 'ヶ' else c for c in text)


def bucket(key: str) -> int:
    h = 0
    for ch in key:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % BUCKETS


def clip(text: str, limit: int) -> str:
    text = re.sub(r'\s+', ' ', text).strip()
    return text if len(text) <= limit else text[:limit - 1] + '…'


def load_index(jmdict_zip: Path):
    if hashlib.sha256(jmdict_zip.read_bytes()).hexdigest() != JMDICT_SHA:
        raise SystemExit('JMdict 压缩包校验失败')
    with zipfile.ZipFile(jmdict_zip) as source:
        name = next(n for n in source.namelist() if n.endswith('.json'))
        data = json.loads(source.read(name))
    rows: dict[tuple[str, str], list] = {}

    def add(word: str, reading: str, level: int = 0, common: bool = False, order: int = 10**9):
        word, reading = word.strip(), reading.strip()
        if not word:
            return
        # JLPT 词库里外来词的“读音”常是英文原词（route、(フ) début），不当读音。
        if reading == word or not re.search('[぀-ヿ]', reading) or re.search('[A-Za-z]', reading):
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
            word = row[1].strip('〜')
            add(word, row[2], level, True, (5 - level) * 5000 + i)
    for index in range(BUCKETS):
        for key, entries in json.loads((ROOT / 'public' / 'jlpt' / f'jlpt-{index:02d}.json').read_text(encoding='utf-8')).items():
            for reading, _meaning, level, *_ in entries:
                add(key, reading, levels.get(level.lower(), 0), True, 30000)
    # JMdict 常用词：保留原写法（片假名不转平假名）。
    for i, word in enumerate(data['words']):
        kana = [k['text'] for k in word['kana'] if k.get('common')] or [k['text'] for k in word['kana']]
        kanji = [k['text'] for k in word['kanji'] if k.get('common')]
        for form in kanji:
            add(form, kana[0], 0, True, 40000 + i)
        if not word['kanji'] or any('uk' in s.get('misc', []) for s in word['sense']):
            for form in kana[:1]:
                add(form, '', 0, True, 40000 + i)
    return sorted(rows.values(), key=lambda r: (r[4], len(r[0])))


def load_wikt(jsonl: Path):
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


def main(jmdict_zip: str, jsonl: str) -> None:
    index = load_index(Path(jmdict_zip))
    wikt, redirects = load_wikt(Path(jsonl))
    out: list[dict] = [{} for _ in range(BUCKETS)]
    found = 0
    for word, reading, *_ in index:
        key = normalized(word)
        if key in out[bucket(key)]:
            continue
        data = wikt.get(word)
        if data is None and word in redirects:
            data = wikt.get(redirects[word])
        if data is None and not reading:
            data = wikt.get(normalized(word))
        if data is None:
            continue
        out[bucket(key)][key] = [data[0], data[1][:4], data[2][:2]]
        found += 1

    target = ROOT / 'public' / 'lookup'
    target.mkdir(parents=True, exist_ok=True)
    rows = [[w, r, lv, flag] for w, r, lv, flag, _ in index]
    (target / 'index.json').write_text(json.dumps(rows, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    for i, data in enumerate(out):
        (target / f'ja-{i:02d}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{len(rows)} index rows, {found} Japanese definitions')


if __name__ == '__main__':
    if len(sys.argv) != 3:
        sys.exit(__doc__)
    main(sys.argv[1], sys.argv[2])
