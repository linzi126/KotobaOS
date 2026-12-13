// 旧版 Kotoba OS 页面没有“新版已就绪”提示，新的 Service Worker 会一直等待，导致手机卡在旧版。
// 安装时询问所有打开的页面：只要有一个页面能处理更新提示，就照常等待用户确认；
// 打开的全是旧版页面时，直接接管，下次打开应用即为新版。
const awareQuestion = 'kotoba-update-aware?'

function askClient(client) {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), 3000)
    channel.port1.onmessage = event => {
      clearTimeout(timer)
      resolve(event.data === true)
    }
    try { client.postMessage({ type: awareQuestion }, [channel.port2]) }
    catch { clearTimeout(timer); resolve(false) }
  })
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
    if (!windows.length) return
    const answers = await Promise.all(windows.map(askClient))
    if (!answers.some(Boolean)) await self.skipWaiting()
  })())
})
