import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { KotobaDB } from '../src/data/db'
import { addEntry, deleteEntry, patchEntry, type EntryInput } from '../src/data/entries'
import { ensureDefaultScenes } from '../src/data/scenes'
import { bindOldSyncState, checkRemote, configFromInput, localChanges, parseSyncCode, syncRepo, syncLink, syncNow, syncTimeouts, undoLastSync, type SyncConfig } from '../src/data/sync'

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
    expect(await syncNow(config, phone, github.fetcher)).toMatchObject({ pushed: true, added: 0 })
    const file = JSON.parse(github.store.text)
    expect(file).toMatchObject({ format: 'kotoba-os-sync', version: 1 })
    expect(file.backup.entries.map((row: { text: string }) => row.text)).toEqual(['会計'])
    // 令牌只出现在请求头里，不进同步文件。
    expect(github.store.text).not.toContain('github_pat_test')
    expect(github.store.authorized.every(value => value === 'Bearer github_pat_test')).toBe(true)

    expect(await syncNow(config, laptop, github.fetcher)).toMatchObject({ added: 1, pushed: false })
    expect((await laptop.entries.get(entry.id))?.meaning).toBe('结账')
    expect(await syncNow(config, phone, github.fetcher)).toMatchObject({ pushed: false, added: 0 })
    expect(github.store.puts).toBe(1)
  })

  it('两边都改：同一条取较新的；各自新增的都保留', async () => {
    const github = fakeGitHub()
    const shared = await addEntry({ ...base, text: '見直す', meaning: '重新审视' }, phone)
    await syncNow(config, phone, github.fetcher)
    await syncNow(config, laptop, github.fetcher)

    await addEntry({ ...base, text: '議事録', meaning: '会议记录' }, laptop)
    await wait()
    await patchEntry(shared.id, { meaning: '旧的改动' }, phone)
    await wait()
    await patchEntry(shared.id, { meaning: '重新认识' }, laptop)
    await syncNow(config, laptop, github.fetcher)
    expect(await syncNow(config, phone, github.fetcher)).toMatchObject({ added: 1, updated: 1, pushed: false })
    expect((await phone.entries.get(shared.id))?.meaning).toBe('重新认识')
    expect((await phone.entries.toArray()).map(row => row.text).sort()).toEqual(['議事録', '見直す'].sort())
  })

  it('一台设备删除，另一台同步后也删除；删除后又改过的保留；可以撤销', async () => {
    const github = fakeGitHub()
    const a = await addEntry({ ...base, text: '取り急ぎ', meaning: '先简单（回复）' }, phone)
    const b = await addEntry({ ...base, text: '恐れ入ります', meaning: '不好意思' }, phone)
    await syncNow(config, phone, github.fetcher)
    await syncNow(config, laptop, github.fetcher)

    await deleteEntry(a.id, phone)
    await deleteEntry(b.id, phone)
    await syncNow(config, phone, github.fetcher)
    expect(Object.keys(JSON.parse(github.store.text).deleted.entries).sort()).toEqual([a.id, b.id].sort())
    // 删除同步之后，笔记本上又改了其中一条。
    await wait()
    await patchEntry(b.id, { meaning: '笔记本上刚改过' }, laptop)

    expect(await syncNow(config, laptop, github.fetcher)).toMatchObject({ removed: 1, pushed: true })
    expect(await laptop.entries.get(a.id)).toBeUndefined()
    expect((await laptop.entries.get(b.id))?.meaning).toBe('笔记本上刚改过')
    // 笔记本上保留的那条又同步回手机，删除记录随之清除。
    expect(await syncNow(config, phone, github.fetcher)).toMatchObject({ added: 1 })
    expect(Object.keys(JSON.parse(github.store.text).deleted.entries)).toEqual([a.id])

    // 撤销笔记本上那次同步：删掉的又回来，下次同步以本机为准。
    expect(await undoLastSync(laptop)).toBe(true)
    expect((await laptop.entries.get(a.id))?.text).toBe('取り急ぎ')
    await syncNow(config, laptop, github.fetcher)
    expect(JSON.parse(github.store.text).deleted.entries).toEqual({})
  })

  it('写入时另一台设备刚好也写了（409）：重新读取、合并后再写', async () => {
    const github = fakeGitHub()
    await addEntry({ ...base, text: '会計', meaning: '结账' }, phone)
    await syncNow(config, phone, github.fetcher)
    await addEntry({ ...base, text: '勘定', meaning: '账单' }, laptop)
    let raced = false
    const racing = (async (input: string | URL | Request, init?: RequestInit) => {
      if (init?.method === 'PUT' && !raced) {
        raced = true
        await addEntry({ ...base, text: '予約', meaning: '预约' }, phone)
        await syncNow(config, phone, github.fetcher)
      }
      return github.fetcher(input, init)
    }) as typeof fetch
    await syncNow(config, laptop, racing)
    const texts = JSON.parse(github.store.text).backup.entries.map((row: { text: string }) => row.text).sort()
    expect(texts).toEqual(['予約', '会計', '勘定'].sort())
  })

  it('切换同步仓库时，旧仓库的删除记录不会写进新仓库', async () => {
    const first = fakeGitHub()
    const nextConfig = { ...config, repo: 'me/another' }
    const second = fakeGitHub(nextConfig)
    const entry = await addEntry({ ...base, text: '会計' }, phone)
    await syncNow(config, phone, first.fetcher)
    await syncNow(nextConfig, phone, second.fetcher)
    await deleteEntry(entry.id, phone)
    await syncNow(nextConfig, phone, second.fetcher)
    const oldState = { ...((await phone.settings.get('sync-state'))!.value as Record<string, unknown>) }
    delete oldState.destination
    await phone.settings.put({ id: 'sync-state', value: oldState })
    await bindOldSyncState(nextConfig, phone)

    await syncNow(config, phone, first.fetcher)
    expect((await phone.entries.get(entry.id))?.text).toBe('会計')
    expect(JSON.parse(first.store.text).deleted.entries).toEqual({})
  })

  it('令牌无效、文件格式不对时报错，不改本机数据', async () => {
    await addEntry({ ...base, text: '会計' }, phone)
    const denied = (async () => new Response('{}', { status: 401 })) as typeof fetch
    await expect(syncNow(config, phone, denied)).rejects.toThrow('令牌无效')
    const github = fakeGitHub()
    github.store.sha = 'x'
    github.store.text = '{"hello":1}'
    await expect(syncNow(config, phone, github.fetcher)).rejects.toThrow('格式不对')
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
    await expect(syncNow(config, phone, hang)).rejects.toThrow('一直没有回应')
    expect(aborted).toBe(true)
    await expect(checkRemote(config, phone, hang)).rejects.toThrow('一直没有回应')
    const halfway = (async () => ({ ok: true, status: 200, json: () => never })) as unknown as typeof fetch
    await expect(syncNow(config, phone, halfway)).rejects.toThrow('一直没有回应')

    // 其实已经写进 GitHub，只是回应丢了。
    const lost = (async (url: string, init?: RequestInit) => {
      const response = await github.fetcher(url, init)
      return init?.method === 'PUT' ? never : response
    }) as typeof fetch
    await expect(syncNow(config, phone, lost)).rejects.toThrow('一直没有回应')
    expect(github.store.puts).toBe(1)
    expect(await phone.entries.count()).toBe(1)
    await syncNow(config, phone, github.fetcher)
    await syncNow(config, laptop, github.fetcher)
    expect(await laptop.entries.count()).toBe(1)
    expect(await localChanges(config, phone)).toBeUndefined()
  })

  it('断网时用中文说明，不改本机', async () => {
    const offline = (async () => { throw new TypeError('Failed to fetch') }) as typeof fetch
    await expect(syncNow(config, phone, offline)).rejects.toThrow('连不上 GitHub')
  })
})

describe('有变化时提示', () => {
  it('没上传的改动按表达条数统计，同步后清零；只检查不写本机', async () => {
    const github = fakeGitHub()
    expect(await localChanges(config, laptop)).toMatchObject({ entries: 0 })
    const saved = await addEntry({ ...base, text: '会計' }, phone)
    expect(await localChanges(config, phone)).toMatchObject({ entries: 1 })
    await syncNow(config, phone, github.fetcher)
    expect(await localChanges(config, phone)).toBeUndefined()
    expect(await checkRemote(config, phone, github.fetcher)).toBeUndefined()

    expect(await checkRemote(config, laptop, github.fetcher)).toEqual({ sha: 'sha-1', added: 1, updated: 0, removed: 0 })
    expect(await laptop.entries.count()).toBe(0)
    await syncNow(config, laptop, github.fetcher)
    expect(await laptop.entries.count()).toBe(1)
    expect(await localChanges(config, laptop)).toBeUndefined()

    await wait()
    await deleteEntry(saved.id, phone)
    expect(await localChanges(config, phone)).toMatchObject({ entries: 1 })
    await syncNow(config, phone, github.fetcher)
    expect(await checkRemote(config, laptop, github.fetcher)).toMatchObject({ added: 0, removed: 1 })
    expect(await laptop.entries.count()).toBe(1)
  })

  it('新设备第一次同步：自带的默认场景不盖掉改过的场景，删掉的默认场景不会回来', async () => {
    const github = fakeGitHub()
    await ensureDefaultScenes(phone, new Date('2026-01-01'))
    const [first, second] = await phone.scenes.orderBy('id').toArray()
    await phone.scenes.update(first!.id, { name: '我改过的名字', updatedAt: '2026-02-01T00:00:00.000Z' })
    await syncNow(config, phone, github.fetcher)
    await phone.scenes.delete(second!.id)
    await syncNow(config, phone, github.fetcher, new Date('2026-03-01'))

    await ensureDefaultScenes(laptop, new Date('2026-12-01'))
    await syncNow(config, laptop, github.fetcher)
    expect((await laptop.scenes.get(first!.id))?.name).toBe('我改过的名字')
    expect(await laptop.scenes.get(second!.id)).toBeUndefined()
    expect(await laptop.scenes.count()).toBe(await phone.scenes.count())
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
