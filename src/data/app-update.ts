// 版本升级提示的纯逻辑：版本比较、更新内容摘要、是否可以安全地自动刷新。

export const versionStorageKey = 'kotoba-app-version'

export type VersionChange = 'first-run' | 'same' | 'updated'

export function versionChange(previous: string | null, current: string): VersionChange {
  if (!previous) return 'first-run'
  return previous === current ? 'same' : 'updated'
}

export type ReleaseNotes = { title: string; items: string[] }

// 取 CHANGELOG.md 中最新一节（第一个“## ”标题）及其要点，最多 maxItems 条。
export function latestReleaseNotes(markdown: string, maxItems = 4): ReleaseNotes | undefined {
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n')
  const start = lines.findIndex(line => /^##\s+\S/.test(line))
  if (start < 0) return
  const title = lines[start].replace(/^##\s+/, '').trim()
  const items: string[] = []
  for (const line of lines.slice(start + 1)) {
    if (/^##?\s/.test(line)) break
    const item = line.match(/^\s*[-*]\s+(.+)$/)?.[1]?.trim()
    if (item && items.length < maxItems) items.push(item)
  }
  return { title, items }
}

// 只有页面上没有用户正在填写的内容时，才允许在后台自动刷新，避免输入丢失。
export function canReloadSafely(fieldValues: readonly string[]) {
  return fieldValues.every(value => !value.trim())
}

export const autoUpdateStorageKey = 'kotoba-auto-update'
export const lastCheckedStorageKey = 'kotoba-update-checked-at'

// 自动更新默认打开，只有明确关闭时才保持关闭。
export function parseAutoUpdate(value: string | null) {
  return value !== 'off'
}

// 把 ISO 时间显示成本地的“年-月-日 时:分”；无效值返回“—”。
export function formatTime(value: string | number | undefined) {
  if (value === undefined || value === '') return '—'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return '—'
  const pad = (n: number) => String(n).padStart(2, '0')
  return date.getFullYear() + '-' + pad(date.getMonth() + 1) + '-' + pad(date.getDate()) + ' ' + pad(date.getHours()) + ':' + pad(date.getMinutes())
}
