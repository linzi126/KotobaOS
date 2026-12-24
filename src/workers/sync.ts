// 同步在后台线程里做：读词库、比对、合并、上传都不占用页面，词再多也不影响点击和滚动。
import { syncNow, SyncError, type SyncConfig, type SyncResult } from '../data/sync'

export type SyncJob = { id: number; config: SyncConfig } | { abort: number }
export type SyncReply = { id: number; result: SyncResult } | { id: number; error: string; status?: number }
const scope = self as unknown as { onmessage: ((event: MessageEvent<SyncJob>) => void) | null; postMessage(value: SyncReply): void }
const running = new Map<number, AbortController>()

scope.onmessage = ({ data }) => {
  if ('abort' in data) { running.get(data.abort)?.abort(); return }
  const { id, config } = data
  const controller = new AbortController()
  running.set(id, controller)
  syncNow(config, controller.signal)
    .then(result => scope.postMessage({ id, result }))
    .catch((error: unknown) => scope.postMessage({ id, error: error instanceof Error ? error.message : '', status: error instanceof SyncError ? error.status : undefined }))
    .finally(() => running.delete(id))
}
