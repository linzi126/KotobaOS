// GitHub 同步：把本机词库保存成仓库里的一个 JSON 文件，多台设备通过它合并。
// 手动同步直连 GitHub；项目同步用服务中转。两者共用同步文件与合并逻辑。
import { z } from 'zod'
import { canonical, exportBackup, parseBackup, type Backup } from './backup'
import { db, type KotobaDB } from './db'
import { defaultScenes, sceneIdFor, plainIcon } from './legacy'
import { projectSyncUrl } from './project-sync'
import type { Entry, ReviewLog, Scene, Story } from './schema'

export type SyncConfig = { repo: string; branch: string; path: string; token: string; auth?: 'project' }
type Table = 'scenes' | 'entries' | 'reviewLog' | 'stories'
type Row = Scene | Entry | ReviewLog | Story
/** 删除记录：id → 删除时间。另一台设备据此删除同一条记录。 */
export type Tombstones = Record<Table, Record<string, string>>
type SyncState = { destination?: string; sha?: string; hash?: string; at?: string; base: Record<Table, string[]>; deleted: Tombstones }
type SyncUndo = { at: string; added: Record<Table, string[]>; replaced: Record<Table, Row[]>; removed: Record<Table, Row[]> }
export type SyncResult = { added: number; updated: number; removed: number; pushed: boolean }

const tables: Table[] = ['scenes', 'entries', 'reviewLog', 'stories']
const configKey = 'kotoba-github-sync'
/** 词库固定存在这个私有仓库里。令牌不能写进代码（代码和网页都是公开的），由用户在每台设备连接一次。 */
export const syncRepo = 'linzi126/zhanggao-data'
export const syncPath = 'kotoba-sync.json'
export const syncFormat = 'kotoba-os-sync'
const empty = <T>(make: () => T) => ({ scenes: make(), entries: make(), reviewLog: make(), stories: make() })

const configSchema = z.object({
  repo: z.string().regex(/^[\w.-]+\/[\w.-]+$/u, '仓库格式应为「用户名/仓库名」'),
  // 空白表示仓库的默认分支。
  branch: z.string().trim().default(''),
  path: z.string().trim().min(1).regex(/^[^/].*\.json$/u, '文件路径应以 .json 结尾，不以 / 开头').default(syncPath),
  token: z.string().trim().min(10, '请填写访问令牌'),
  auth: z.literal('project').optional(),
})
const tombstoneSchema = z.record(z.string(), z.string())
const fileSchema = z.object({
  format: z.literal(syncFormat),
  version: z.literal(1),
  savedAt: z.string(),
  backup: z.unknown(),
  // 场景文章放在 backup 外面：还没更新的设备按旧格式校验 backup，不会因此同步失败。
  stories: z.unknown().optional(),
  // 较早版本写的同步文件没有 stories。
  deleted: z.object({ scenes: tombstoneSchema, entries: tombstoneSchema, reviewLog: tombstoneSchema, stories: tombstoneSchema.default({}) }),
})

const ownRepo = (config: SyncConfig) => !config.auth && config.repo.toLowerCase() === syncRepo

export function loadSyncConfig(): SyncConfig | undefined {
  try {
    const parsed = configSchema.safeParse(JSON.parse(localStorage.getItem(configKey) ?? 'null'))
    return parsed.success && ownRepo(parsed.data) ? parsed.data : undefined
  } catch { return undefined }
}
export function saveSyncConfig(value: SyncConfig) {
  const parsed = configSchema.safeParse(value)
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? '同步设置不完整。')
  localStorage.setItem(configKey, JSON.stringify(parsed.data))
  return parsed.data
}
// —— 同步链接：在一台设备填好后，用链接或二维码带到其他设备，不用再输入令牌 ——
// 设置放在 # 后面，不会发给 GitHub Pages 服务器；打开后应用立刻把它从地址栏去掉。
export function syncLink(config: SyncConfig, base: string) {
  if (config.auth === 'project') return ''
  const json = JSON.stringify({ r: config.repo, b: config.branch, p: config.path, t: config.token })
  const bytes = new TextEncoder().encode(json)
  const code = btoa(String.fromCharCode(...bytes)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '')
  return base.replace(/#.*$/u, '') + '#/settings?sync=' + code
}
export function parseSyncCode(code: string): SyncConfig | undefined {
  try {
    const binary = atob(code.replace(/-/gu, '+').replace(/_/gu, '/'))
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)))) as Record<string, unknown>
    const parsed = configSchema.safeParse({ repo: raw.r, branch: raw.b, path: raw.p, token: raw.t })
    return parsed.success ? parsed.data : undefined
  } catch { return undefined }
}

/** 连接时用户贴的内容：访问令牌，或另一台设备的同步链接。仓库和文件都是固定的。 */
export function configFromInput(input: string): SyncConfig | undefined {
  const code = /sync=([\w-]+)/u.exec(input)?.[1]
  if (code) {
    const config = parseSyncCode(code)
    return config && ownRepo(config) ? config : undefined
  }
  const token = input.trim()
  return /^(?:github_pat_|ghp_)\w+$/u.test(token) ? { repo: syncRepo, branch: '', path: syncPath, token } : undefined
}

/** 停止同步：删除本机保存的令牌和同步状态（GitHub 上的文件保留）。 */
export async function clearSync(database = db) {
  localStorage.removeItem(configKey)
  await database.settings.delete('sync-state')
}

// —— GitHub Contents API ——
type Fetch = typeof fetch
const api = (config: SyncConfig) => `https://api.github.com/repos/${config.repo}/contents/${config.path.split('/').map(encodeURIComponent).join('/')}`
const headers = (config: SyncConfig, accept = 'application/vnd.github+json') => ({ Accept: accept, Authorization: 'Bearer ' + config.token, 'X-GitHub-Api-Version': '2022-11-28' })

export class SyncError extends Error {
  constructor(message: string, readonly status: number) { super(message) }
}
const explain = (status: number, action: string, config: SyncConfig) => new SyncError(explanation(status, action, config), status)
function explanation(status: number, action: string, config: SyncConfig) {
  if (config.auth === 'project' && status === 401) return 'GitHub 登录已到期，请重新授权。'
  if (config.auth === 'project' && status === 403) return 'GitHub 写入权限已失效，请检查应用授权。'
  if (status === 413) return '同步文件太大，超过了授权服务的上传限制。'
  if (status === 401) return 'GitHub 访问令牌无效或已过期，请重新生成。'
  if (status === 403) return '访问令牌没有这个仓库的「Contents 读写」权限，或请求太频繁。'
  if (status === 404) return '这个令牌打不开你的数据仓库。请确认令牌勾选了 ' + config.repo + '。'
  return `GitHub ${action}失败（${status}），请稍后再试。`
}

function decodeBase64(text: string) {
  const binary = atob(text.replace(/\s/gu, ''))
  return new TextDecoder().decode(Uint8Array.from(binary, char => char.charCodeAt(0)))
}
function encodeBase64(text: string) {
  const bytes = new TextEncoder().encode(text)
  let binary = ''
  for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(binary)
}

// 等待上限：GitHub 不回应时要结束等待，否则后面的同步全都排不上。传全文的给慢网络多留时间。
export const syncTimeouts = { check: 20_000, transfer: 120_000 }
/** 发请求并读完内容，超时就中断。连不上和超时都说明原因。 */
async function request<T>(fetcher: Fetch, url: string, init: RequestInit, limit: number, read: (response: Response) => Promise<T>): Promise<T> {
  const controller = new AbortController()
  let timer: ReturnType<typeof setTimeout> | undefined
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      reject(new SyncError('GitHub 一直没有回应，可能是网络不稳定，请重试。本机数据不受影响。', 0))
      controller.abort()
    }, limit)
  })
  const work = (async () => {
    let response: Response
    try { response = await fetcher(url, { ...init, signal: controller.signal }) }
    catch { throw new SyncError('连不上 GitHub，请检查网络后重试。本机数据不受影响。', 0) }
    return read(response)
  })()
  try { return await Promise.race([work, timeout]) }
  finally { clearTimeout(timer) }
}

/** 内容和 knownSha 相同时不下载全文（text 为空）。 */
async function readRemote(config: SyncConfig, fetcher: Fetch, knownSha?: string): Promise<{ sha: string; text: string } | undefined> {
  const delegated = config.auth === 'project'
  if (delegated && !projectSyncUrl) throw new Error('GitHub 登录服务尚未接入。')
  const url = delegated ? projectSyncUrl + '/v1/file' : api(config) + (config.branch ? '?ref=' + encodeURIComponent(config.branch) : '')
  const authorization = { Authorization: 'Bearer ' + config.token }
  const options = { cache: 'no-store', redirect: 'error' } as const
  const body = await request(fetcher, url, { ...options, headers: delegated ? authorization : headers(config) }, syncTimeouts.check, async response => {
    if (response.status === 404) return undefined
    if (!response.ok) throw explain(response.status, '读取', config)
    return await response.json() as { sha: string; content?: string; encoding?: string }
  })
  if (!body) return undefined
  if (delegated && !/^[a-f0-9]{40}$/u.test(body.sha ?? '')) throw new Error('同步目标没有指向普通文件。')
  if (knownSha && body.sha === knownSha) return { sha: body.sha, text: '' }
  if (body.encoding === 'base64' && typeof body.content === 'string') return { sha: body.sha, text: decodeBase64(body.content) }
  // 超过 1 MB 的文件要单独取原文。
  const text = await request(fetcher, delegated ? url + '/raw' : url,
    { ...options, headers: delegated ? authorization : headers(config, 'application/vnd.github.raw') }, syncTimeouts.transfer, async raw => {
      if (!raw.ok) throw explain(raw.status, '读取', config)
      return raw.text()
    })
  return { sha: body.sha, text }
}

/** cancel 触发时，正在等的和之后的请求都停下。 */
function cancellable(fetcher: Fetch, cancel: AbortSignal): Fetch {
  return (input, init) => {
    const controller = new AbortController()
    for (const signal of [cancel, init?.signal]) {
      if (signal?.aborted) controller.abort()
      else signal?.addEventListener('abort', () => controller.abort(), { once: true })
    }
    return fetcher(input, { ...init, signal: controller.signal })
  }
}

class Conflict extends Error {}

async function writeRemote(config: SyncConfig, text: string, sha: string | undefined, message: string, fetcher: Fetch) {
  const delegated = config.auth === 'project'
  if (delegated && !projectSyncUrl) throw new Error('GitHub 登录服务尚未接入。')
  const authorization = delegated ? { Authorization: 'Bearer ' + config.token } : headers(config)
  return request(fetcher, delegated ? projectSyncUrl + '/v1/file' : api(config), {
    method: 'PUT',
    redirect: 'error',
    headers: { ...authorization, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: encodeBase64(text), ...(!delegated ? { message, ...(config.branch ? { branch: config.branch } : {}) } : {}), ...(sha ? { sha } : {}) }),
  }, syncTimeouts.transfer, async response => {
    if (response.status === 409 || response.status === 422) throw new Conflict()
    if (!response.ok) throw explain(response.status, '保存', config)
    return ((await response.json()) as { content: { sha: string } }).content.sha
  })
}

// —— 合并 ——
const stamp = (row: Row) => ('updatedAt' in row ? row.updatedAt : undefined) ?? row.createdAt

const destinationKey = (config: SyncConfig) => JSON.stringify([config.repo.toLowerCase(), config.branch, config.path])

async function readState(database: KotobaDB, config?: SyncConfig): Promise<SyncState> {
  const row = await database.settings.get('sync-state')
  const state = row?.value as SyncState | undefined
  if (!state || (config && state.destination && state.destination !== destinationKey(config))) return { base: empty(() => []), deleted: empty(() => ({})) }
  // 较早版本保存的状态没有新加的表。
  return { ...state, base: { ...empty(() => []), ...state.base }, deleted: { ...empty(() => ({})), ...state.deleted } }
}

export async function bindOldSyncState(config: SyncConfig, database = db) {
  await database.transaction('rw', database.settings, async () => {
    const row = await database.settings.get('sync-state')
    const state = row?.value as SyncState | undefined
    if (state && !state.destination) await database.settings.put({ id: 'sync-state', value: { ...state, destination: destinationKey(config) } })
  })
}

/**
 * 把 GitHub 上的数据合并进本机：本机没有的加入；同一条取更新时间较新的；
 * 别的设备删掉的（且本机之后没再改过）删除。记下撤销信息，可以用「撤销上次同步」还原。
 */
async function applyRemote(backup: Backup, deleted: Tombstones, database: KotobaDB, now: string, state: SyncState) {
  const first = !state.at
  // 新设备自带的默认场景时间总是比 GitHub 上的新。第一次同步时，没动过的默认场景让位给已有的数据。
  const seeded = new Set(defaultScenes.map(scene => sceneIdFor(scene.tag)))
  const localStamp = (name: Table, row: Row) => first && name === 'scenes' && seeded.has(row.id) && stamp(row) === row.createdAt ? '' : stamp(row)
  return database.transaction('rw', [database.scenes, database.entries, database.reviewLog, database.stories, database.settings], async () => {
    const undo: SyncUndo = { at: now, added: empty(() => []), replaced: empty(() => []), removed: empty(() => []) }
    const result = { added: 0, updated: 0, removed: 0 }
    for (const name of tables) {
      const table = database.table<Row, string>(name)
      // 删除之后在别的设备上又改过的，以改过的为准。
      const rows = (backup[name] as Row[]).filter(row => !deleted[name][row.id] || stamp(row) > deleted[name][row.id]!)
      const current = await table.bulkGet(rows.map(row => row.id))
      const writes: Row[] = []
      rows.forEach((row, index) => {
        const existing = current[index]
        if (!existing) { writes.push(row); undo.added[name].push(row.id); result.added++ }
        else if (stamp(row) >= localStamp(name, existing)) {
          const [ours, theirs] = [canonical(existing), canonical(row)]
          // 时间相同内容却不同时，每台设备都按同一个规则选同一份，不会来回覆盖。
          if (ours === theirs || (stamp(row) === localStamp(name, existing) && theirs < ours)) return
          writes.push(row); undo.replaced[name].push(existing); result.updated++
        }
      })
      await table.bulkPut(writes)
      const ids = Object.keys(deleted[name])
      const doomed = (await table.bulkGet(ids)).filter((row): row is Row => Boolean(row) && localStamp(name, row!) <= deleted[name][row!.id]!)
      await table.bulkDelete(doomed.map(row => row.id))
      undo.removed[name] = doomed
      result.removed += doomed.length
    }
    // 拉下来的先记住：之后上传没成功、又在本机删掉时，才知道是删除，不会又从 GitHub 拉回来。
    await database.settings.put({ id: 'sync-state', value: { ...state, base: withRows(state.base, backup) } })
    // 别的设备删了词，这里还没同步的复习记录跟着删，否则文件里会有找不到词的记录。
    undo.removed.reviewLog.push(...await dropOrphans(database))
    if (result.added || result.updated || result.removed) await database.settings.put({ id: 'sync-undo', value: undo })
    return result
  })
}

/** 撤销上次同步拉取的改动。恢复的记录更新时间改为现在，下次同步时以本机为准。 */
export async function undoLastSync(database: KotobaDB = db, now = new Date()) {
  return database.transaction('rw', [database.scenes, database.entries, database.reviewLog, database.stories, database.settings], async () => {
    const row = await database.settings.get('sync-undo')
    if (!row) return false
    const saved = row.value as SyncUndo
    const undo: SyncUndo = { at: saved.at, added: { ...empty(() => []), ...saved.added }, replaced: { ...empty(() => []), ...saved.replaced }, removed: { ...empty(() => []), ...saved.removed } }
    const time = now.toISOString()
    const touch = (item: Row) => ('updatedAt' in item ? { ...item, updatedAt: time } : item)
    for (const name of tables) {
      const table = database.table<Row, string>(name)
      await table.bulkDelete(undo.added[name])
      await table.bulkPut([...undo.replaced[name], ...undo.removed[name]].map(touch))
    }
    await database.settings.delete('sync-undo')
    const state = await readState(database)
    for (const name of tables) for (const item of undo.removed[name]) delete state.deleted[name][item.id]
    await database.settings.put({ id: 'sync-state', value: state })
    return true
  })
}

/** 删除找不到对应词条的复习记录。先只读检查，没有时不占着写入。 */
async function dropOrphans(database: KotobaDB) {
  const find = async () => {
    const known = new Set(await database.entries.toCollection().primaryKeys())
    return database.reviewLog.filter(log => !known.has(log.entryId)).toArray()
  }
  const stores = [database.entries, database.reviewLog]
  if (!(await database.transaction('r', stores, find)).length) return []
  return database.transaction('rw', stores, async () => {
    const orphans = await find()
    await database.reviewLog.bulkDelete(orphans.map(log => log.id))
    return orphans
  })
}

async function digest(text: string) {
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))
  return [...bytes].map(byte => byte.toString(16).padStart(2, '0')).join('')
}

/** 本机有过的记录，加上这份数据里的。 */
function withRows(base: SyncState['base'], backup: Backup) {
  return Object.fromEntries(tables.map(name => [name, [...new Set([...base[name], ...(backup[name] as Row[]).map(row => row.id)])]])) as SyncState['base']
}

/** 已知的删除记录，加上本机自上次同步以来删掉的。 */
function localDeleted(state: SyncState, local: Backup, time: string) {
  const deleted = Object.fromEntries(tables.map(name => [name, { ...state.deleted[name] }])) as Tombstones
  for (const name of tables) {
    const present = new Set(local[name].map(row => row.id))
    for (const id of state.base[name]) if (!present.has(id)) deleted[name][id] ??= time
  }
  return deleted
}
function mergeDeleted(target: Tombstones, source: Tombstones) {
  for (const name of tables) for (const [id, at] of Object.entries(source[name])) if (!target[name][id] || at > target[name][id]!) target[name][id] = at
}
function parseRemote(text: string) {
  try {
    const parsed = fileSchema.parse(JSON.parse(text))
    const backup = parsed.backup as { scenes?: { icon?: string }[]; entries?: { id: string }[]; reviewLog?: { entryId: string }[] }
    // 旧版可能上传过找不到词的复习记录：略过它们，不让整个文件读不出来。
    const known = new Set(backup.entries?.map(entry => entry.id))
    const reviewLog = Array.isArray(backup.reviewLog) ? backup.reviewLog.filter(log => known.has(log.entryId)) : backup.reviewLog
    // 旧版场景里的表情图标读取时会换成字，写回去才真的去掉。
    const repaired = reviewLog?.length !== backup.reviewLog?.length || Boolean(backup.scenes?.some(scene => scene.icon && plainIcon(scene.icon) !== scene.icon))
    return { deleted: parsed.deleted, repaired, backup: parseBackup({ ...backup, reviewLog, stories: parsed.stories ?? [] }) }
  } catch { throw new Error('GitHub 上的同步文件格式不对，没有改动本机数据。') }
}

/**
 * 同步一次：读 GitHub 上的文件 → 合并进本机（包括删除）→ 把本机数据写回去。
 * 内容没变时不写；写入时别的设备刚好也写了，就重新读一遍再合并（最多 3 次）。
 */
export async function syncNow(config: SyncConfig, cancel?: AbortSignal, database: KotobaDB = db, network: Fetch = fetch, now = new Date()): Promise<SyncResult> {
  const fetcher = cancel ? cancellable(network, cancel) : network
  const total: SyncResult = { added: 0, updated: 0, removed: 0, pushed: false }
  for (let attempt = 0; attempt < 3; attempt++) {
    const time = now.toISOString()
    const state = { ...await readState(database, config), destination: destinationKey(config) }
    const remote = await readRemote(config, fetcher, state.sha)
    let parsed: ReturnType<typeof parseRemote> | undefined
    let remoteHash = remote ? state.hash : undefined
    if (remote && remote.sha !== state.sha) {
      parsed = parseRemote(remote.text)
      remoteHash = parsed.repaired ? undefined : await digest(canonical({ backup: { ...parsed.backup, legacy: undefined, exportedAt: '' }, deleted: parsed.deleted }))
    }
    // 下载期间本机可能又有改动，合并前才统计删除。
    const before = await exportBackup(database)
    const deleted = localDeleted(state, before, time)
    let base = withRows(state.base, before)
    if (parsed) {
      mergeDeleted(deleted, parsed.deleted)
      const result = await applyRemote(parsed.backup, deleted, database, time, state)
      base = withRows(base, parsed.backup)
      total.added += result.added
      total.updated += result.updated
      total.removed += result.removed
    }

    await dropOrphans(database)
    const local = await exportBackup(database)
    // 合并的同时用户删掉的，也算删除。
    mergeDeleted(deleted, localDeleted({ ...state, base }, local, time))
    // 合并后本机还在的记录（删除之后又改过或重新加入的）不再算删除。
    for (const name of tables) for (const row of local[name] as Row[]) delete deleted[name][row.id]
    const content = { backup: { ...local, exportedAt: '' }, deleted }
    const hash = await digest(canonical(content))
    let sha = remote?.sha
    if (hash !== remoteHash) {
      try { parseBackup(local) } catch (error) { throw new Error('本机有一条数据不完整，为了不弄坏 GitHub 上的文件，这次没有上传。' + (error instanceof Error ? error.message : '')) }
      // 可能传上去了却没收到回应：先记住传了哪些，之后在本机删掉才不会又回来。
      await database.settings.put({ id: 'sync-state', value: { ...state, base: withRows(base, local) } })
      const file = { format: syncFormat, version: 1, savedAt: time, backup: { ...local, stories: undefined }, stories: local.stories, deleted }
      try {
        sha = await writeRemote(config, JSON.stringify(file) + '\n',
          remote?.sha, `Kotoba 同步：${local.entries.length} 条表达（${time.slice(0, 16).replace('T', ' ')} UTC）`, fetcher)
      } catch (error) {
        if (error instanceof Conflict) continue
        throw error
      }
      total.pushed = true
    }
    await database.settings.put({ id: 'sync-state', value: { destination: destinationKey(config), sha, hash, at: time, base: withRows(empty(() => []), local), deleted } satisfies SyncState })
    return total
  }
  throw new Error('GitHub 上的文件一直在被其他设备修改，请稍后再同步。')
}

export async function lastSyncAt(database = db) {
  return (await readState(database)).at
}
