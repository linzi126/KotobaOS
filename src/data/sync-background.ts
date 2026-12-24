import { SyncError, syncNow, type SyncConfig, type SyncResult } from './sync'
import type { SyncReply } from '../workers/sync'

let worker: Worker | undefined
let unavailable = false
let lastId = 0
/** 后台线程一直没有结果（例如数据库被别的页面占着）时放弃，下次重新开始。 */
const giveUp = 5 * 60_000
class WorkerDown extends Error {}

function inWorker(config: SyncConfig, cancel: AbortSignal) {
  const id = ++lastId
  return new Promise<SyncResult>((resolve, reject) => {
    const active = worker ??= new Worker(new URL('../workers/sync.ts', import.meta.url), { type: 'module' })
    const finish = () => {
      clearTimeout(timer)
      active.removeEventListener('message', message)
      active.removeEventListener('error', crashed)
      cancel.removeEventListener('abort', abort)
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
