import { z } from 'zod'

const url = import.meta.env.VITE_GITHUB_SYNC_URL?.trim()
export const projectSyncUrl = url?.replace(/\/+$/u, '') ?? ''
const verifierKey = 'kotoba-project-sync-verifier'
const target = z.object({
  token: z.string().regex(/^[A-Za-z0-9_-]{43}$/u),
  repo: z.literal('linzi126/KotobaOS'),
  path: z.literal('kotoba-sync.json'),
  branch: z.string().min(1),
})

function base64url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes)).replace(/\+/gu, '-').replace(/\//gu, '_').replace(/=+$/u, '')
}

export async function loginForProjectSync() {
  const verifier = base64url(crypto.getRandomValues(new Uint8Array(32)))
  sessionStorage.setItem(verifierKey, verifier)
  const proof = new TextEncoder().encode(verifier)
  const challenge = base64url(new Uint8Array(await crypto.subtle.digest('SHA-256', proof)))
  location.assign(projectSyncUrl + '/auth/start?challenge=' + challenge)
}

export async function finishProjectLogin(code: string) {
  const verifier = sessionStorage.getItem(verifierKey)
  sessionStorage.removeItem(verifierKey)
  if (!verifier) throw new Error('请在同一个设备和页面重新发起 GitHub 登录。')
  const response = await fetch(projectSyncUrl + '/v1/exchange', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, cache: 'no-store',
    body: JSON.stringify({ code, verifier }), redirect: 'error', credentials: 'omit',
  })
  if (!response.ok) throw new Error('登录确认失败，请重新登录 GitHub。')
  const config = target.parse(await response.json())
  return { ...config, auto: true, auth: 'project' as const }
}

export async function disconnectProjectSync(token: string) {
  const response = await fetch(projectSyncUrl + '/v1/session', {
    method: 'DELETE', headers: { Authorization: 'Bearer ' + token }, cache: 'no-store', redirect: 'error',
  })
  if (!response.ok && response.status !== 401) throw new Error('授权服务暂不可用。')
}
