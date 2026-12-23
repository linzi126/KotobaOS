import { onUnmounted, ref, watch } from 'vue'
import { onBeforeRouteLeave, useRoute, useRouter } from 'vue-router'

/** 搜索词跟着地址走：看完单词返回时还在；点导航重新进来时清空。 */
export function useSearchQuery() {
  const route = useRoute()
  const router = useRouter()
  const path = route.path
  const fromRoute = () => typeof route.query.q === 'string' ? route.query.q : ''
  const query = ref(fromRoute())
  let written = query.value
  let timer: ReturnType<typeof setTimeout> | undefined
  watch(query, value => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      if (route.path !== path || value === fromRoute()) return
      written = value
      void router.replace({ path, query: { ...route.query, q: value || undefined } })
    }, 250)
  })
  watch(fromRoute, value => {
    if (route.path === path && value !== written) { written = value; query.value = value }
  })
  // 刚打完就点开单词：来不及等上面的定时，离开前先写进这一页的地址。返回键离开时地址已经变了，不能写。
  onBeforeRouteLeave((_to, from) => {
    clearTimeout(timer)
    if (query.value === fromRoute() || !location.href.endsWith(router.resolve(from.fullPath).href.replace(/^[^#]*/u, ''))) return
    const target = router.resolve({ path, query: { ...from.query, q: query.value || undefined } })
    history.replaceState({ ...history.state, current: target.fullPath }, '', target.href)
  })
  onUnmounted(() => clearTimeout(timer))
  return query
}
