"""从「小梦的词书」(LDream-wordbook) 的 dict_ja.db 生成离线 JLPT 中文词典。

用法：python -I scripts/build-jlpt.py <dict_ja.db 路径>
输出：public/jlpt/jlpt-00.json … jlpt-31.json，按词分桶，和 public/dictionary 的分桶规则相同。

每条为 [读音, 中文意思, JLPT 级别, 例句, 例句中文, 中文来源]。
数据许可：JMdict / 维基词典为 CC BY-SA 4.0，Tatoeba 例句为 CC BY 2.0 FR，JLPT 词表为 CC BY（见 public/jlpt/NOTICE.txt）。
"""
import json
import re
import sqlite3
import sys
import unicodedata
from pathlib import Path

BUCKETS = 32
POS = re.compile(r'^(?:(?:[a-z]+\.)(?:/[a-z]+\.)*\s*)+', re.I)


def normalized(value: str) -> str:
    # 与 src/data/search-keys.ts 的 normalized 一致：NFKC、去空白、小写、片假名转平假名。
    text = unicodedata.normalize('NFKC', value).strip().lower()
    return ''.join(chr(ord(c) - 96) if 'ァ' <= c <= 'ヶ' else c for c in text)


def bucket(key: str) -> int:
    # 与 src/data/dictionary.ts 的 dictionaryBucket 一致（31 进制哈希，按 Unicode 码点）。
    h = 0
    for ch in key:
        h = (h * 31 + ord(ch)) & 0xFFFFFFFF
    return h % BUCKETS


def clean_meaning(value: str) -> str:
    parts = []
    for line in re.split(r'[\n]', value or ''):
        line = POS.sub('', line.strip()).strip()
        for piece in re.split(r'[；;]', line):
            piece = piece.strip()
            if piece and piece not in parts:
                parts.append(piece)
    return '；'.join(parts[:4])


def main(source: str) -> None:
    con = sqlite3.connect(f'file:{source}?mode=ro', uri=True)
    sentences = {sid: (ja, zh, mt) for sid, ja, zh, mt in con.execute('select sid, en, zh, mt from sentences')}
    examples: dict[str, list[int]] = {}
    for word, sid in con.execute('select word, sid from examples'):
        examples.setdefault(word, []).append(sid)

    out: list[dict[str, list]] = [{} for _ in range(BUCKETS)]
    count = 0
    for word, phonetic, zh, tags, zh_src in con.execute('select word, phonetic, translation_zh, tags, zh_src from entries'):
        meaning = clean_meaning(zh or '')
        if not meaning or not re.search(r'[一-鿿]', meaning):
            continue
        # 例句：先人工译文，再短句。
        candidates = [sentences[sid] for sid in examples.get(word, []) if sid in sentences and sentences[sid][1]]
        candidates.sort(key=lambda s: (s[2] or 0, len(s[0])))
        ja, ja_zh = (candidates[0][0], candidates[0][1]) if candidates else ('', '')
        level = (tags or '').split()[0].upper() if tags else ''
        key = normalized(word)
        out[bucket(key)].setdefault(key, []).append([phonetic or '', meaning, level, ja, ja_zh, zh_src or ''])
        count += 1

    target = Path(__file__).resolve().parent.parent / 'public' / 'jlpt'
    target.mkdir(parents=True, exist_ok=True)
    for index, data in enumerate(out):
        (target / f'jlpt-{index:02d}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
    print(f'{count} entries written to {target}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('用法：python -I scripts/build-jlpt.py <dict_ja.db>')
    main(sys.argv[1])
