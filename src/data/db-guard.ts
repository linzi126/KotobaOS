// 手机会冻结切走的页面。冻在读写到一半时，词库一直锁着：别的页面能看不能存，一存就全部卡住。
// 所以看不见的页面不碰词库；看得见的页面排队太久时，请 Service Worker 让后台卡住的页面放手（public/sw-release.js）。
import Dexie, { type DBCore } from 'dexie'
import { ref } from 'vue'

/** 读写排队好几秒还没轮到。轮到后自动变回 false。 */
export const dbBlocked = ref(false)

const isHidden = () => document.visibilityState === 'hidden'
export function whenVisible() {
  return new Promise<void>(resolve => {
    const check = () => {
      if (isHidden()) return
      document.removeEventListener('visibilitychange', check)
      resolve()
    }
    document.addEventListener('visibilitychange', check)
    check()
  })
}

// —— 排队太久 ——
const tick = 300
const askAfter = 1200
const askAgain = 5000
const tellAfter = 6000
/** 还没轮到的打开和读写，以及各等了多久。 */
const waiting = new Map<object, number>()
let timer: number | undefined
let asked = 0

function check() {
  // 只算看得见的时间：被冻结的时间不算等待。
  if (isHidden()) return
  let longest = 0
  for (const [key, time] of waiting) {
    waiting.set(key, time + tick)
    longest = Math.max(longest, time + tick)
  }
  if (longest >= askAfter && Date.now() - asked > askAgain) {
    asked = Date.now()
    navigator.serviceWorker?.controller?.postMessage({ type: 'kotoba-release' })
  }
  dbBlocked.value = longest >= tellAfter
}
function wait(key: object) {
  waiting.set(key, 0)
  timer ??= window.setInterval(check, tick)
}
function done(key: object) {
  waiting.delete(key)
  if (waiting.size) return
  clearInterval(timer)
  timer = undefined
  dbBlocked.value = false
}

const watchQueue = (core: DBCore): DBCore => ({
  ...core,
  transaction(stores, mode, options) {
    const transaction = core.transaction(stores, mode, options) as ReturnType<DBCore['transaction']> & IDBTransaction
    // 第一个请求有回应就是轮到了；之后写得再久也不算排队。
    const turn = () => done(transaction)
    wait(transaction)
    transaction.addEventListener('abort', turn)
    transaction.objectStore(stores[0]!).getKey('').addEventListener('success', turn)
    return transaction
  },
})

/** 页面启动时调用一次，要在第一次读写之前。后台线程不用：切走时整个线程都会结束。 */
export function guardDatabase(database: Dexie) {
  database.use({ stack: 'dbcore', name: 'watch-queue', create: watchQueue })
  const open = database.open.bind(database)
  let opening: Promise<unknown> | undefined
  let later: Promise<Dexie> | undefined
  const openNow = () => {
    const opened = open()
    wait(opened)
    const settled = opened.then(() => undefined, () => undefined).then(() => {
      done(opened)
      if (opening === settled) opening = undefined
    })
    opening = settled
    return opened
  }
  // 连接关着时，Dexie 会在下一次读写前自动调用 open：看不见时让它们等到回来再做。
  database.open = () => {
    if (!isHidden()) return openNow()
    later ??= whenVisible().then(() => { later = undefined; return openNow() })
    return Dexie.Promise.resolve(later)
  }
  document.addEventListener('visibilitychange', async () => {
    if (!isHidden()) return
    // 正在打开时，等它开完、排着的读写也都开始了再关，否则它们会报错。
    if (opening) { await opening; await new Promise(resolve => setTimeout(resolve)) }
    // 已经开始的写入会做完才真正断开，不会丢。
    if (isHidden() && database.isOpen()) database.close({ disableAutoOpen: false })
  })
}
