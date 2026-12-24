import { db } from './db'
import { SyncError, syncNow, type SyncConfig, type SyncResult } from './sync'
import type { SyncReply } from '../workers/sync'

let worker: Worker | undefined
let unavailable = false
let lastId = 0
/** 后台线程一直没有结果（例如数据库被别的页面占着）时放弃，下次重新开始。 */
const giveUp = 5 * 60_000
class WorkerDown extends Error {}
/** 切到别的应用时主动停下的，不算失败。 */
export class SyncPaused extends Error {}
let pause: (() => void) | undefined

/**
 * 立刻停下正在进行的同步，放开数据库。手机会冻结切走的应用：冻在读写到一半时，
 * 词库一直锁着，别的页面都打不开。结束线程会撤销没做完的写入，数据不会只写一半。
 */
export const pauseSync = () => pause?.()

function inWorker(config: SyncConfig, cancel: AbortSignal) {
  const id = ++lastId
  return new Promise<SyncResult>((resolve, reject) => {
    const active = worker ??= new Worker(new URL('../workers/sync.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      clearTimeout(timer)
      clearInterval(probe)
      active.removeEventListener('message', message)
      active.removeEventListener('error', crashed)
      cancel.removeEventListener('abort', abort)
      pause = undefined
    }
    const stop = (error: Error) => { finish(); active.terminate(); if (worker === active) worker = undefined; reject(error) }
    const crashed = () => stop(new WorkerDown())
    const abort = () => active.postMessage({ abort: id })
    function message({ data }: MessageEvent<SyncReply>) {
      if (data.id !== id) return
      finish()
      if ('result' in data) resolve(data.result)
      else reject(data.status === undefined ? new Error(data.error || '同步失败，请稍后再试。') : new SyncError(data.error, data.status))
    }
    const timer = setTimeout(() => stop(new Error('同步没有完成，稍后会自动重试。')), giveUp)
    // 线程排队等词库时，页面里读一下也会排队，等太久就会请占着的页面放手（见 db-guard.ts）。
    const probe = setInterval(() => { void db.transaction('r', [db.scenes, db.entries, db.reviewLog, db.stories, db.settings], () => db.settings.get('sync-state')).catch(() => undefined) }, 3000)
    pause = () => stop(new SyncPaused('切到了别的应用，同步先停下了，请再点一次。'))
    active.addEventListener('message', message)
    active.addEventListener('error', crashed)
    cancel.addEventListener('abort', abort, { once: true })
    // 令牌只发给这个应用自己的后台线程。
    active.postMessage({ id, config: { ...config } })
  })
}

/** 在后台线程同步一次；浏览器开不了后台线程时在页面里做。 */
export async function syncInBackground(config: SyncConfig, cancel: AbortSignal): Promise<SyncResult> {
  if (!unavailable && typeof Worker !== 'undefined') {
    try { return await inWorker(config, cancel) } catch (error) {
      if (!(error instanceof WorkerDown)) throw error
      unavailable = true
    }
  }
  return syncNow(config, cancel)
}
