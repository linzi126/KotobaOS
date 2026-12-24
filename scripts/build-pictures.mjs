// 由 design/pictures.txt 生成插图：node scripts/build-pictures.mjs <@lobehub/fluent-emoji-3d 的 assets 目录>
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const assets = process.argv[2]
const target = resolve(root, 'public/pictures')
mkdirSync(target, { recursive: true })
for (const file of readdirSync(target)) if (file.endsWith('.webp')) rmSync(resolve(target, file))
const words = {}
const problems = []
let count = 0
for (const line of readFileSync(resolve(root, 'design/pictures.txt'), 'utf8').split('\n')) {
  if (!line.trim() || line.startsWith('#')) continue
  const [emoji, ...list] = line.trim().split(/\s+/u)
  const code = [...emoji].map(char => char.codePointAt(0).toString(16).padStart(4, '0')).join('-')
  const file = [code, code.replaceAll('-fe0f', ''), code + '-fe0f'].find(name => existsSync(resolve(assets, name + '.webp')))
  if (!file) { problems.push('没有图片：' + emoji); continue }
  const name = file.replaceAll('-fe0f', '')
  copyFileSync(resolve(assets, file + '.webp'), resolve(target, name + '.webp'))
  count++
  for (const word of list) {
    if (words[word]) problems.push('重复：' + word)
    words[word] ??= name
  }
}
writeFileSync(resolve(root, 'src/data/pictures.json'), JSON.stringify(words) + '\n')
console.log(count + ' 张图，' + Object.keys(words).length + ' 个词', problems.join('；'))
