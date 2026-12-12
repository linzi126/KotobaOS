import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'

const require = createRequire(import.meta.url)
const source = new URL('../node_modules/kuromoji/', import.meta.url)
const { version } = require('../node_modules/kuromoji/package.json')
const destination = new URL('../public/morphology/' + version + '/', import.meta.url)
const outputDict = new URL('dict/', destination)
await mkdir(outputDict, { recursive: true })

const definitions = (await readdir(new URL('dict/', source))).filter(name => name.endsWith('.dat.gz'))
const bundle = await readFile(new URL('build/kuromoji.js', source), 'utf8')
// Keep the bytes compressed in transit to Kuromoji, which inflates its own dictionary.
const adapted = bundle.replaceAll(/([\w_]+\.dat\.gz)(?=["'])/g, '$1.bin')
if (!definitions.every(name => adapted.includes(name + '.bin'))) throw new Error('Unexpected Kuromoji dictionary filenames')
await Promise.all([
  ...definitions.map(name => copyFile(new URL('dict/' + name, source), new URL(name + '.bin', outputDict))),
  writeFile(new URL('kuromoji.js', destination), adapted),
  copyFile(new URL('LICENSE-2.0.txt', source), new URL('LICENSE-2.0.txt', destination)),
  copyFile(new URL('NOTICE.md', source), new URL('NOTICE.md', destination)),
])
