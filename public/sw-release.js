// 手机会冻结切走的页面。冻在读写到一半时，词库一直锁着，别的页面全部卡住。
// 有页面排队太久时会来求助（见 src/data/db-guard.ts）：把看不见又没有回应的页面换成一张空白页。
// 空白页的响应头要求单独的进程，浏览器会结束旧进程，它占着的词库就放开了；
// 只刷新不行，被系统冻结的进程收不到。用户回到那个页面时，自动回到原来的位置。
const restingPage = new URL('resting.html', self.registration.scope)
const restingHtml = `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>ことば帖</title><script>
const back = () => { if (document.visibilityState === 'visible') location.replace('./' + location.hash) }
document.addEventListener('visibilitychange', back)
back()
</script></html>`

/** 新版页面看不见时不占词库，能回应就不用动它。旧版和被冻结的页面不会回应。 */
function isResting(client) {
  return new Promise(resolve => {
    const channel = new MessageChannel()
    const timer = setTimeout(() => resolve(false), 600)
    channel.port1.onmessage = event => { clearTimeout(timer); resolve(event.data === true) }
    try { client.postMessage({ type: 'kotoba-resting?' }, [channel.port2]) }
    catch { clearTimeout(timer); resolve(false) }
  })
}

async function releaseOthers(asking) {
  const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true })
  await Promise.all(windows.map(async client => {
    if (client.id === asking?.id || client.visibilityState !== 'hidden') return
    if (await isResting(client)) return
    await client.navigate(restingPage.href + new URL(client.url).hash).catch(() => undefined)
  }))
}

self.addEventListener('message', event => {
  if (event.data?.type === 'kotoba-release') event.waitUntil(releaseOthers(event.source))
})

self.addEventListener('fetch', event => {
  if (new URL(event.request.url).pathname !== restingPage.pathname) return
  // 不再交给 Workbox，否则会被当成普通页面打开应用。
  event.stopImmediatePropagation()
  event.respondWith(new Response(restingHtml, {
    headers: {
      'Content-Type': 'text/html; charset=utf-8',
      'Cross-Origin-Opener-Policy': 'same-origin',
      'Cross-Origin-Embedder-Policy': 'require-corp',
    },
  }))
})
