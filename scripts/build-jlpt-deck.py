"""从「egg rolls JLPT N1-N5 一万词」(5mdld/anki-jlpt-decks) 的 deck-source/notes.csv 生成 JLPT 词库。

用法：python -I scripts/build-jlpt-deck.py <notes.csv 路径>
输出：public/jlpt-deck/n5.json … n1.json，每个级别一个文件，按牌组原有顺序（N4/N5 由易到难，N3 以上按词频）。

每条为 [id, 单词, 读音, 词性, 中文意思, 例句, 例句中文, 频度, 标记]：
- 频度：1 高频、2 中频、3 低频、0 未分（N4、N5）
- 标记：k 片假名词、o 拟声拟态词
只用文字，不带音频。数据许可 CC BY-NC 4.0（见 public/jlpt-deck/NOTICE.txt），仅限非商业使用。
"""
import json
import re
import sys
from pathlib import Path

TAG = re.compile(r'<[^>]+>')
LEVELS = {'1-N5': 'N5', '2-N4': 'N4', '3-N3': 'N3', '4-N2': 'N2', '5-N1': 'N1'}
FREQ = {'1-高频': 1, '2-中频': 2, '3-低频': 3}


def text(value: str) -> str:
    value = value.replace('<sub>', '').replace('</sub>', '').replace('&nbsp;', ' ')
    return re.sub(r'\s+', ' ', TAG.sub('', value)).strip()


def main(source: str) -> None:
    out: dict[str, list[tuple[float, int, list]]] = {level: [] for level in LEVELS.values()}
    for line_no, line in enumerate(Path(source).read_text(encoding='utf-8').splitlines()):
        if line.startswith('#'):
            continue
        cols = line.split('\t')
        if len(cols) < 39:
            raise SystemExit(f'第 {line_no + 1} 行列数不对：{len(cols)}')
        deck = cols[1].split('::')
        level = LEVELS[deck[1]]
        freq = FREQ.get(deck[2], 0) if len(deck) > 2 else 0
        tags = cols[38]
        flags = ('k' if 'カタカナ語' in tags else '') + ('o' if 'オノマトペ' in tags else '')
        word, reading, meaning = text(cols[3]), text(cols[6]), text(cols[7])
        if not word or not meaning:
            continue
        # 第一条例句（[関]/[対] 标记的是关联词，不当作例句）。
        example, example_zh = '', ''
        for start in (12, 18, 24, 30):
            if cols[start] and not cols[start - 1]:
                example, example_zh = text(cols[start]), text(cols[start + 2])
                break
        try:
            order = float(cols[35])
        except ValueError:
            order = float('inf')
        row = [cols[2][:8], word, '' if reading == word else reading, text(cols[5]), meaning, example, example_zh, freq, flags]
        out[level].append((order, line_no, row))

    target = Path(__file__).resolve().parent.parent / 'public' / 'jlpt-deck'
    target.mkdir(parents=True, exist_ok=True)
    total = 0
    for level, rows in out.items():
        rows.sort(key=lambda item: (item[0], item[1]))
        data = [row for _, _, row in rows]
        total += len(data)
        (target / f'{level.lower()}.json').write_text(json.dumps(data, ensure_ascii=False, separators=(',', ':')), encoding='utf-8')
        print(level, len(data))
    print(f'{total} entries written to {target}')


if __name__ == '__main__':
    if len(sys.argv) != 2:
        sys.exit('用法：python -I scripts/build-jlpt-deck.py <notes.csv>')
    main(sys.argv[1])
