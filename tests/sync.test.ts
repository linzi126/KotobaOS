import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { exportBackup, restoreBackup } from '../src/data/backup'
import { KotobaDB } from '../src/data/db'
import { addEntry, deleteEntry, patchEntry, type EntryInput, mergeClones } from '../src/data/entries'
import { gradeEntry, undoReview } from '../src/data/review'
import { dropEmojiIcons, ensureDefaultScenes } from '../src/data/scenes'
import { bindOldSyncState, configFromInput, parseSyncCode, syncRepo, syncLink, syncNow, syncTimeouts, undoLastSync, type SyncConfig } from '../src/data/sync'

const base: EntryInput = { text: '', reading: '', meaning: '', example: '', exampleMeaning: '', note: '', source: '', sceneIds: [] }
const config: SyncConfig = { repo: 'me/data', branch: 'main', path: 'kotoba-sync.json', token: 'github_pat_test' }
const wait = () => new Promise(resolve => setTimeout(resolve, 5))

/** 只实现 Contents API 读写的假 GitHub：写入时 sha 不对就返回 409。 */
function fakeGitHub(target = config) {
  const store = { sha: '', text: '', puts: 0, authorized: [] as string[] }
  const fetcher = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input)
    store.authorized.push(String((init?.headers as Record<string, string>).Authorization))
    expect(url.split('?')[0]).toBe(`https://api.github.com/repos/${target.repo}/contents/${target.path}`)
    if ((init?.method ?? 'GET') === 'GET') {
      if (!store.sha) return new Response('{}', { status: 404 })
      // 和真的一样：超过 1 MB 时不带内容，要用 raw 格式再取一次。
      if (String((init?.headers as Record<string, string>).Accept).endsWith('.raw')) return new Response(store.text)
      if (store.text.length > 300_000) return Response.json({ sha: store.sha, content: '', encoding: 'none' })
      const content = btoa(String.fromCharCode(...new TextEncoder().encode(store.text)))
      return Response.json({ sha: store.sha, content, encoding: 'base64' })
    }
    const body = JSON.parse(String(init!.body)) as { content: string; sha?: string; message: string }
    if ((body.sha ?? '') !== store.sha) return new Response('{}', { status: 409 })
    store.text = new TextDecoder().decode(Uint8Array.from(atob(body.content), char => char.charCodeAt(0)))
    store.sha = 'sha-' + ++store.puts
    return Response.json({ content: { sha: store.sha } })
  }) as typeof fetch
  return { store, fetcher }
}

let phone: KotobaDB
let laptop: KotobaDB
beforeEach(() => {
  phone = new KotobaDB('sync-phone-' + crypto.randomUUID())
  laptop = new KotobaDB('sync-laptop-' + crypto.randomUUID())
})
afterEach(async () => { await phone.delete(); await laptop.delete() })

describe('GitHub 同步', () => {
  it('第一次上传；另一台设备拉下来；内容没变时不再写入', async () => {
    const github = fakeGitHub()
    const entry = await addEntry({ ...base, text: '会計', meaning: '结账' }, phone)
    expect(await syncNow(config, undefined, phone, github.fetcher)).toMatchObject({ pushed: true, added: 0 })
    const file = JSON.parse(github.store.text)
    expect(file).toMatchObject({ format: 'kotoba-os-sync', version: 1 })
    expect(file.backup.entries.map((row: { text: string }) => row.text)).toEqual(['会計'])
    // 令牌只出现在请求头里，不进同步文件。
    expect(github.store.text).not.toContain('github_pat_test')
    expect(github.store.authorized.every(value => value === 'Bearer github_pat_test')).toBe(true)

    expect(await syncNow(config, undefined, laptop, github.fetcher)).toMatchObject({ added: 1, pushed: false })
    expect((await laptop.entries.get(entry.id))?.meaning).toBe('结账')
    expect(await syncNow(config, undefined, phone, github.fetcher)).toMatchObject({ pushed: false, added: 0 })
    expect(github.store.puts).toBe(1)
  })

  it('两边都改：同一条取较新的；各自新增的都保留', async () => {
    const github = fakeGitHub()
    const shared = await addEntry({ ...base, text: '見直す', meaning: '重新审视' }, phone)
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)

    await addEntry({ ...base, text: '議事録', meaning: '会议记录' }, laptop)
    await wait()
    await patchEntry(shared.id, { meaning: '旧的改动' }, phone)
    await wait()
    await patchEntry(shared.id, { meaning: '重新认识' }, laptop)
    await syncNow(config, undefined, laptop, github.fetcher)
    expect(await syncNow(config, undefined, phone, github.fetcher)).toMatchObject({ added: 1, updated: 1, pushed: false })
    expect((await phone.entries.get(shared.id))?.meaning).toBe('重新认识')
    expect((await phone.entries.toArray()).map(row => row.text).sort()).toEqual(['議事録', '見直す'].sort())
  })

  it('一台设备删除，另一台同步后也删除；删除后又改过的保留；可以撤销', async () => {
    const github = fakeGitHub()
    const a = await addEntry({ ...base, text: '取り急ぎ', meaning: '先简单（回复）' }, phone)
    const b = await addEntry({ ...base, text: '恐れ入ります', meaning: '不好意思' }, phone)
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)

    await deleteEntry(a.id, phone)
    await deleteEntry(b.id, phone)
    await syncNow(config, undefined, phone, github.fetcher)
    expect(Object.keys(JSON.parse(github.store.text).deleted.entries).sort()).toEqual([a.id, b.id].sort())
    // 删除同步之后，笔记本上又改了其中一条。
    await wait()
    await patchEntry(b.id, { meaning: '笔记本上刚改过' }, laptop)

    expect(await syncNow(config, undefined, laptop, github.fetcher)).toMatchObject({ removed: 1, pushed: true })
    expect(await laptop.entries.get(a.id)).toBeUndefined()
    expect((await laptop.entries.get(b.id))?.meaning).toBe('笔记本上刚改过')
    // 笔记本上保留的那条又同步回手机，删除记录随之清除。
    expect(await syncNow(config, undefined, phone, github.fetcher)).toMatchObject({ added: 1 })
    expect(Object.keys(JSON.parse(github.store.text).deleted.entries)).toEqual([a.id])

    // 撤销笔记本上那次同步：删掉的又回来，下次同步以本机为准。
    expect(await undoLastSync(laptop)).toBe(true)
    expect((await laptop.entries.get(a.id))?.text).toBe('取り急ぎ')
    await syncNow(config, undefined, laptop, github.fetcher)
    expect(JSON.parse(github.store.text).deleted.entries).toEqual({})
  })

  it('写入时另一台设备刚好也写了（409）：重新读取、合并后再写', async () => {
    const github = fakeGitHub()
    await addEntry({ ...base, text: '会計', meaning: '结账' }, phone)
    await syncNow(config, undefined, phone, github.fetcher)
    await addEntry({ ...base, text: '勘定', meaning: '账单' }, laptop)
    let raced = false
    const racing = (async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && !raced) {
        raced = true
        await addEntry({ ...base, text: '予約', meaning: '预约' }, phone)
        await syncNow(config, undefined, phone, github.fetcher)
      }
      return github.fetcher(input, init)
    }) as typeof fetch
    await syncNow(config, undefined, laptop, racing)
    const texts = JSON.parse(github.store.text).backup.entries.map((row: { text: string }) => row.text).sort()
    expect(texts).toEqual(['予約', '会計', '勘定'].sort())
  })

  it('切换同步仓库时，旧仓库的删除记录不会写进新仓库', async () => {
    const first = fakeGitHub()
    const nextConfig = { ...config, repo: 'me/another' }
    const second = fakeGitHub(nextConfig)
    const entry = await addEntry({ ...base, text: '会計' }, phone)
    await syncNow(config, undefined, phone, first.fetcher)
    await syncNow(nextConfig, undefined, phone, second.fetcher)
    await deleteEntry(entry.id, phone)
    await syncNow(nextConfig, undefined, phone, second.fetcher)
    const oldState = { ...((await phone.settings.get('sync-state'))!.value as Record<string, unknown>) }
    delete oldState.destination
    await phone.settings.put({ id: 'sync-state', value: oldState })
    await bindOldSyncState(nextConfig, phone)

    await syncNow(config, undefined, phone, first.fetcher)
    expect((await phone.entries.get(entry.id))?.text).toBe('会計')
    expect(JSON.parse(first.store.text).deleted.entries).toEqual({})
  })

  it('令牌无效、文件格式不对时报错，不改本机数据', async () => {
    await addEntry({ ...base, text: '会計' }, phone)
    const denied = (async () => new Response('{}', { status: 401 })) as typeof fetch
    await expect(syncNow(config, undefined, phone, denied)).rejects.toThrow('令牌无效')
    const github = fakeGitHub()
    github.store.sha = 'x'
    github.store.text = '{"hello":1}'
    await expect(syncNow(config, undefined, phone, github.fetcher)).rejects.toThrow('格式不对')
    expect(await phone.entries.count()).toBe(1)
  })
})

describe('网络不好时', () => {
  const limits = { ...syncTimeouts }
  afterEach(() => { Object.assign(syncTimeouts, limits) })

  it('GitHub 不回应时按时结束并说明；读、写、内容传到一半都一样，恢复后照常同步，不重复', async () => {
    Object.assign(syncTimeouts, { check: 40, transfer: 40 })
    const github = fakeGitHub()
    await addEntry({ ...base, text: '会計' }, phone)
    const never = new Promise<never>(() => undefined)
    let aborted = false
    const hang = (async (_: unknown, init?: RequestInit) => { init?.signal?.addEventListener('abort', () => { aborted = true }); return never }) as typeof fetch
    await expect(syncNow(config, undefined, phone, hang)).rejects.toThrow('一直没有回应')
    expect(aborted).toBe(true)
    const halfway = (async () => ({ ok: true, status: 200, json: () => never })) as unknown as typeof fetch
    await expect(syncNow(config, undefined, phone, halfway)).rejects.toThrow('一直没有回应')

    // 其实已经写进 GitHub，只是回应丢了。
    const lost = (async (url: string, init?: RequestInit) => {
      const response = await github.fetcher(url, init)
      return init?.method === 'PUT' ? never : response
    }) as typeof fetch
    await expect(syncNow(config, undefined, phone, lost)).rejects.toThrow('一直没有回应')
    expect(github.store.puts).toBe(1)
    expect(await phone.entries.count()).toBe(1)
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)
    expect(await laptop.entries.count()).toBe(1)
  })

  it('断网时用中文说明，不改本机', async () => {
    const offline = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
    await expect(syncNow(config, undefined, phone, offline)).rejects.toThrow('连不上 GitHub')
  })
})

describe('同步的数据', () => {
  it('新设备第一次同步：自带的默认场景不盖掉改过的场景，删掉的默认场景不会回来', async () => {
    const github = fakeGitHub()
    await ensureDefaultScenes(phone, new Date('2026-01-01'))
    const [first, second] = await phone.scenes.orderBy('id').toArray()
    await phone.scenes.update(first!.id, { name: '我改过的名字', updatedAt: '2026-02-01T00:00:00.000Z' })
    await syncNow(config, undefined, phone, github.fetcher)
    await phone.scenes.delete(second!.id)
    await syncNow(config, undefined, phone, github.fetcher, new Date('2026-03-01'))

    await ensureDefaultScenes(laptop, new Date('2026-12-01'))
    await syncNow(config, undefined, laptop, github.fetcher)
    expect((await laptop.scenes.get(first!.id))?.name).toBe('我改过的名字')
    expect(await laptop.scenes.get(second!.id)).toBeUndefined()
    expect(await laptop.scenes.count()).toBe(await phone.scenes.count())
  })
})

describe('大词库和重复词条', () => {
  it('1500 条词、4000 条复习记录：上传后另一台设备拉下来，每一条都一样；再同步不重复上传', async () => {
    const github = fakeGitHub()
    const sample = await addEntry({ ...base, text: '見直す', reading: 'みなおす', meaning: '重新审视；检查', example: '計画を見直す。', exampleMeaning: '重新检查计划。', note: '第一行\n「引号」\\ 和表情 𠮟る' }, phone)
    await phone.entries.bulkPut(Array.from({ length: 1499 }, (_, i) => ({ ...sample, id: crypto.randomUUID(), text: '単語' + i })))
    await phone.reviewLog.bulkPut(Array.from({ length: 4000 }, (_, i) => ({ id: 'log-' + i, entryId: sample.id, mode: 'recognize' as const, rating: 3 as const, createdAt: sample.createdAt, before: sample.card })))
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)
    for (const name of ['entries', 'reviewLog'] as const) {
      expect(await laptop.table(name).orderBy('id').toArray()).toEqual(await phone.table(name).orderBy('id').toArray())
    }
    expect(await syncNow(config, undefined, laptop, github.fetcher)).toMatchObject({ added: 0, updated: 0, removed: 0, pushed: false })
    expect(github.store.puts).toBe(1)
  }, 20_000)

  it('误存的重复词条合并成一条：内容不同或复习过的不动；两台设备都合并也不会把词删光', async () => {
    const github = fakeGitHub()
    const first = await addEntry({ ...base, text: '予約', meaning: '预约', sceneIds: ['a'] }, phone, new Date('2026-01-01'))
    await addEntry({ ...base, text: '予約', meaning: '预约', sceneIds: ['b'] }, phone, new Date('2026-01-02'))
    await addEntry({ ...base, text: '予約', meaning: '预订' }, phone, new Date('2026-01-03'))
    const learned = await addEntry({ ...base, text: '病院', meaning: '医院' }, phone, new Date('2026-01-02'))
    await phone.entries.put({ ...learned, card: { ...learned.card, state: 2, reps: 3 } })
    await addEntry({ ...base, text: '病院', meaning: '医院' }, phone, new Date('2026-01-01'))
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)

    expect(await mergeClones(phone)).toBe(1)
    expect(await mergeClones(laptop)).toBe(1)
    expect((await phone.entries.get(first.id))?.sceneIds).toEqual(['a', 'b'])
    for (const device of [phone, laptop, phone]) await syncNow(config, undefined, device, github.fetcher)
    for (const device of [phone, laptop]) {
      expect((await device.entries.toArray()).map(entry => entry.text + entry.meaning).sort()).toEqual(['予約预约', '予約预订', '病院医院', '病院医院'].sort())
    }
  })

  it('一台复习、另一台删除同一个词：不留下孤立的复习记录，别的设备照常能同步', async () => {
    const github = fakeGitHub()
    const entry = await addEntry({ ...base, text: '予約' }, phone, new Date('2026-01-01'))
    await addEntry({ ...base, text: '電車' }, phone, new Date('2026-01-01'))
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)
    await gradeEntry(entry.id, 3, 'recognize', phone, new Date('2026-01-02'))
    await deleteEntry(entry.id, laptop)
    await syncNow(config, undefined, laptop, github.fetcher)
    await syncNow(config, undefined, phone, github.fetcher)
    expect(await phone.reviewLog.count()).toBe(0)
    const third = new KotobaDB('sync-third-' + crypto.randomUUID())
    expect(await syncNow(config, undefined, third, github.fetcher)).toMatchObject({ added: 1 })
    await third.delete()
  })

  it('GitHub 上已经有孤立复习记录的旧文件：照常读取，并修好', async () => {
    const github = fakeGitHub()
    const entry = await addEntry({ ...base, text: '予約' }, phone)
    await gradeEntry(entry.id, 3, 'recognize', phone)
    await syncNow(config, undefined, phone, github.fetcher)
    const file = JSON.parse(github.store.text)
    file.backup.reviewLog.push({ ...file.backup.reviewLog[0], id: 'orphan', entryId: 'gone' })
    Object.assign(github.store, { text: JSON.stringify(file), sha: 'broken' })
    expect(await syncNow(config, undefined, laptop, github.fetcher)).toMatchObject({ added: 2, pushed: true })
    expect(JSON.parse(github.store.text).backup.reviewLog).toHaveLength(1)
  })

  it('旧版存的表情图标：本机和 GitHub 上都换成字，不算改动，不来回上传', async () => {
    const github = fakeGitHub()
    await ensureDefaultScenes(phone, new Date('2026-01-01'))
    const scenes = await phone.scenes.toArray()
    expect(JSON.stringify(scenes)).not.toMatch(/\p{Extended_Pictographic}/u)
    const meal = scenes.find(scene => scene.icon === '食')!
    await syncNow(config, undefined, phone, github.fetcher)
    const file = JSON.parse(github.store.text)
    for (const scene of file.backup.scenes) scene.icon = scene.id === meal.id ? '🍜' : scene.icon
    file.backup.scenes.push({ ...meal, id: 'mine', name: '健身房', icon: '📁' })
    Object.assign(github.store, { text: JSON.stringify(file), sha: 'old' })
    await phone.scenes.update(meal.id, { icon: '🍜' })

    expect(await dropEmojiIcons(phone)).toBe(1)
    expect(await phone.scenes.get(meal.id)).toEqual(meal)
    expect(await syncNow(config, undefined, phone, github.fetcher)).toMatchObject({ added: 1, updated: 0, pushed: true })
    expect(github.store.text).not.toMatch(/\p{Extended_Pictographic}/u)
    expect((await phone.scenes.get('mine'))?.icon).toBe('')
    await syncNow(config, undefined, laptop, github.fetcher)
    const puts = github.store.puts
    for (const device of [phone, laptop, phone]) await syncNow(config, undefined, device, github.fetcher)
    expect(github.store.puts).toBe(puts)
  })

  it('在本机删除后同步：服务器上也没有了，另一台设备也删掉，不会又回来', async () => {
    const github = fakeGitHub()
    const names = () => (JSON.parse(github.store.text).backup.entries as { text: string }[]).map(row => row.text)
    const entry = await addEntry({ ...base, text: '予約' }, phone)
    await addEntry({ ...base, text: '電車' }, phone)
    await gradeEntry(entry.id, 3, 'recognize', phone)
    for (const device of [phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    await wait()
    await deleteEntry(entry.id, phone)
    for (const device of [phone, laptop, phone]) await syncNow(config, undefined, device, github.fetcher)
    expect(names()).toEqual(['電車'])
    expect(JSON.parse(github.store.text).backup.reviewLog).toEqual([])
    for (const device of [phone, laptop]) expect((await device.entries.toArray()).map(row => row.text)).toEqual(['電車'])
  })

  it('同步中断后删除也不会又回来：拉下来但没传成功、传上去但没收到回应', async () => {
    const github = fakeGitHub()
    const failPut = (after: boolean) => (async (url: string, init?: RequestInit) => {
      if (init?.method !== 'PUT') return github.fetcher(url, init)
      if (after) await github.fetcher(url, init)
      throw new TypeError('Failed to fetch')
    }) as typeof fetch
    const pulled = await addEntry({ ...base, text: '予約' }, phone)
    await syncNow(config, undefined, phone, github.fetcher)
    const pushed = await addEntry({ ...base, text: '電車' }, laptop)
    await expect(syncNow(config, undefined, laptop, failPut(false))).rejects.toThrow('连不上')
    expect(await laptop.entries.count()).toBe(2)
    await expect(syncNow(config, undefined, laptop, failPut(true))).rejects.toThrow('连不上')
    await wait()
    await deleteEntry(pulled.id, laptop)
    await deleteEntry(pushed.id, laptop)
    for (const device of [laptop, phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    expect(JSON.parse(github.store.text).backup.entries).toEqual([])
    for (const device of [phone, laptop]) expect(await device.entries.count()).toBe(0)
  })

  it('删掉的词从备份找回来后，同步不会又把它删掉', async () => {
    const github = fakeGitHub()
    const entry = await addEntry({ ...base, text: '予約' }, phone)
    const backup = await exportBackup(phone)
    for (const device of [phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    await wait()
    await deleteEntry(entry.id, phone)
    for (const device of [phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    await wait()
    await restoreBackup(backup, phone)
    for (const device of [phone, laptop, phone]) await syncNow(config, undefined, device, github.fetcher)
    for (const device of [phone, laptop]) expect(await device.entries.count()).toBe(1)
  })

  it('撤销评分后两台设备一致，不来回上传；修改时间相同、内容不同的也会统一', async () => {
    const github = fakeGitHub()
    const entry = await addEntry({ ...base, text: '予約' }, phone, new Date('2026-01-01'))
    const log = await gradeEntry(entry.id, 3, 'recognize', phone, new Date('2026-01-02'))
    await syncNow(config, undefined, phone, github.fetcher)
    await syncNow(config, undefined, laptop, github.fetcher)
    await undoReview(log.id, phone)
    for (const device of [phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    expect((await laptop.entries.get(entry.id))?.card.reps).toBe(0)

    await laptop.entries.update(entry.id, { note: '旧版留下的差异' })
    for (const device of [laptop, phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    const puts = github.store.puts
    for (const device of [phone, laptop, phone, laptop]) await syncNow(config, undefined, device, github.fetcher)
    expect(github.store.puts).toBe(puts)
    expect(await laptop.entries.toArray()).toEqual(await phone.entries.toArray())
  })

  it('不完整的数据不上传，不会弄坏 GitHub 上的文件', async () => {
    const github = fakeGitHub()
    const entry = await addEntry({ ...base, text: '予約' }, phone)
    await syncNow(config, undefined, phone, github.fetcher)
    await phone.entries.update(entry.id, { text: '' })
    await expect(syncNow(config, undefined, phone, github.fetcher)).rejects.toThrow('没有上传')
    expect(github.store.puts).toBe(1)
  })

  it('取消后不再等 GitHub', async () => {
    const controller = new AbortController()
    const hang = ((_: unknown, init?: RequestInit) => new Promise((_resolve, reject) => init?.signal?.addEventListener('abort', () => reject(new Error('停')), { once: true }))) as typeof fetch
    const work = syncNow(config, controller.signal, phone, hang)
    setTimeout(() => controller.abort(), 20)
    await expect(work).rejects.toThrow('连不上 GitHub')
  })
})

describe('同步链接', () => {
  it('连接时可以贴令牌或同步链接，仓库固定；别的仓库和无关文字不接受', () => {
    const own = configFromInput(' github_pat_abc123456 ')!
    expect(own).toMatchObject({ repo: syncRepo, path: 'kotoba-sync.json', token: 'github_pat_abc123456' })
    expect(configFromInput(syncLink(own, 'https://example.com/'))).toMatchObject({ repo: syncRepo, token: own.token })
    expect(configFromInput(syncLink(config, 'https://example.com/'))).toBeUndefined()
    expect(configFromInput('hello')).toBeUndefined()
  })

  it('把设置编进 # 后面，另一台设备解析出同样的设置；坏链接返回 undefined', () => {
    const link = syncLink({ ...config, path: '日记/kotoba.json' }, 'https://linzi126.github.io/KotobaOS/#/settings')
    expect(link.startsWith('https://linzi126.github.io/KotobaOS/#/settings?sync=')).toBe(true)
    const code = link.split('sync=')[1]!
    expect(code).toMatch(/^[\w-]+$/u)
    expect(parseSyncCode(code)).toEqual({ ...config, path: '日记/kotoba.json' })
    expect(parseSyncCode('abc')).toBeUndefined()
    expect(parseSyncCode(code.slice(0, 20))).toBeUndefined()
  })
})
