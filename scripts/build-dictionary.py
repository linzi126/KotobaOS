"""Convert the licensed JMdict common release to per-key offline reading shards.

Only Japanese is kept: normalized written form -> list of kana readings. English glosses are dropped.
"""
import argparse
import hashlib
import json
import re
import unicodedata
import zipfile
from collections import defaultdict
from pathlib import Path

EXPECTED_SHA = "6f8cf9c5a04edc5f9f15d2a9f858cdd7fd2d7634c40820549dce8565ce579569"
SHARDS = 32


def normalize(value):
    value = unicodedata.normalize("NFKC", value).strip().lower()
    return re.sub("[ァ-ヶ]", lambda m: chr(ord(m[0]) - 96), value)


def bucket(value):
    result = 0
    for letter in value:
        result = (result * 31 + ord(letter)) & 0xFFFFFFFF
    return result % SHARDS


def permits(conditions, value):
    return conditions == ["*"] or value in conditions


def write_shards(archive, destination):
    if hashlib.sha256(archive.read_bytes()).hexdigest() != EXPECTED_SHA:
        raise ValueError("Unexpected source archive checksum")
    with zipfile.ZipFile(archive) as source:
        data = json.loads(source.read("jmdict-eng-common-3.6.2.json"))
    groups = [defaultdict(list) for _ in range(SHARDS)]
    for word in data["words"]:
        for reading in word["kana"]:
            kana = reading["text"]
            forms = [form["text"] for form in word["kanji"]
                     if permits(reading["appliesToKanji"], form["text"])]
            for expression in dict.fromkeys(forms + [kana]):
                limits = [expression] if expression in forms else forms or [""]
                meanings = []
                for sense in word["sense"]:
                    if not permits(sense["appliesToKana"], kana):
                        continue
                    if not any(permits(sense["appliesToKanji"], form) for form in limits):
                        continue
                    gloss = " / ".join(item["text"] for item in sense["gloss"] if item["lang"] == "eng")
                    if gloss and gloss not in meanings:
                        meanings.append(gloss)
                if meanings:
                    key = normalize(expression)
                    if kana not in groups[bucket(key)][key]:
                        groups[bucket(key)][key].append(kana)
    destination.mkdir(parents=True, exist_ok=True)
    for index, entries in enumerate(groups):
        (destination / f"common-{index:02}.json").write_text(
            json.dumps(entries, ensure_ascii=False, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"{len(data['words']):,} entries, {sum(len(group) for group in groups):,} lookup keys")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    parser.add_argument("--output", type=Path, default=Path("public/dictionary"))
    args = parser.parse_args()
    write_shards(args.archive, args.output)
