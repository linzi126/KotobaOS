// 从 npm 包 @johnmorrisdotca/jisho 的 KANJIDIC2 表生成 public/lookup/kanji.json：汉字 → 音读和训读。
// 用法：node scripts/build-kanji.mjs <解压后的 package 目录>/dist/data/kanji.data.js
import { readFileSync, writeFileSync } from 'node:fs'

// 只当文本解析，不执行下载来的代码。
const source = readFileSync(process.argv[2], 'utf8')
const start = source.indexOf('rows: [') + 6
const rows = JSON.parse(source.slice(start, source.lastIndexOf(']]') + 2))
const data = Object.fromEntries(rows.map(([kanji, , , , , on, kun]) => [kanji, [...on, ...kun].map(item => item.replace(/-/gu, '')).join(' ')]))
writeFileSync(new URL('../public/lookup/kanji.json', import.meta.url), JSON.stringify(data) + '\n')
console.log(rows.length + ' 个汉字')
