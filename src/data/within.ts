/** 最多等 limit 毫秒；超时或失败都用 fallback，late 用来得知是超时。 */
export function within<T, F>(work: Promise<T>, limit: number, fallback: F, late?: () => void): Promise<T | F> {
  return new Promise(resolve => {
    const timer = setTimeout(() => { late?.(); resolve(fallback) }, limit)
    work.then(resolve, () => resolve(fallback)).finally(() => clearTimeout(timer))
  })
}
