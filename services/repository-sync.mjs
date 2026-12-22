import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto'
import { createServer } from 'node:http'
import { DatabaseSync } from 'node:sqlite'
import { pathToFileURL } from 'node:url'
import { z } from 'zod'

const owner = 'linzi126'
const repo = 'linzi126/KotobaOS'
const file = 'kotoba-sync.json'
const lifetime = 6 * 30 * 24 * 3600_000
const noncePattern = /^[A-Za-z0-9_-]{43}$/u
const nonce = () => randomBytes(32).toString('base64url')
const hash = value => createHash('sha256').update(value).digest('base64url')
const relay = '/repos/' + repo
const maxUpload = 20 * 1024 * 1024
const grant = z.object({
  access_token: z.string().min(1), expires_in: z.number().positive(),
  refresh_token: z.string().min(1), refresh_token_expires_in: z.number().positive(),
})
const upload = z.strictObject({
  sha: z.string().regex(/^[a-f0-9]{40}$/u).optional(),
  content: z.string().min(1).max(maxUpload).regex(/^[A-Za-z0-9+/]+={0,2}$/u),
})

class Failure extends Error {
  constructor(status, message) { super(message); this.status = status }
}

function checkedUrl(value) {
  const url = new URL(value)
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname)
  if (url.username || url.password || url.search || url.hash || (url.protocol !== 'https:' && !(local && url.protocol === 'http:'))) {
    throw new Error('登录服务与网页地址必须使用 HTTPS（本机除外）。')
  }
  return url
}

async function payload(request, schema) {
  const limit = schema === upload ? maxUpload + 1024 : 2048
  if (Number(request.headers['content-length']) > limit) throw new Failure(413, '同步文件太大。')
  if (!request.headers['content-type']?.startsWith('application/json')) throw new Failure(415, '需要 JSON 请求。')
  const parts = []
  let total = 0
  for await (const part of request) {
    total += part.length
    if (total > limit) throw new Failure(413, '同步文件太大。')
    parts.push(part)
  }
  try { return schema.parse(JSON.parse(Buffer.concat(parts).toString('utf8'))) }
  catch { throw new Failure(400, '同步请求格式无效。') }
}

export function createSyncServer({ frontend, publicUrl, clientId, clientSecret, encryptionKey,
  database = ':memory:', requestGitHub = fetch, now = Date.now }) {
  const ui = checkedUrl(frontend)
  const origin = checkedUrl(publicUrl)
  if (origin.pathname !== '/' || !clientId || !clientSecret || !/^[a-f0-9]{64}$/iu.test(encryptionKey ?? '')) {
    throw new Error('请配置服务根地址、GitHub App 和 32 字节十六进制加密密钥。')
  }
  const callback = new URL('/auth/callback', origin).href
  const key = Buffer.from(encryptionKey, 'hex')
  const store = new DatabaseSync(database)
  store.exec(
    'CREATE TABLE IF NOT EXISTS login (id TEXT PRIMARY KEY, proof TEXT NOT NULL, verifier TEXT NOT NULL, expires INTEGER NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS handoff (id TEXT PRIMARY KEY, proof TEXT NOT NULL, secret TEXT NOT NULL, branch TEXT NOT NULL, expires INTEGER NOT NULL);' +
    'CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, secret TEXT NOT NULL, branch TEXT NOT NULL, expires INTEGER NOT NULL);'
  )
  const refreshing = new Map()

  function seal(value) {
    const iv = randomBytes(12)
    const cipher = createCipheriv('aes-256-gcm', key, iv)
    const sealed = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()])
    return Buffer.concat([iv, cipher.getAuthTag(), sealed]).toString('base64url')
  }
  function unseal(value) {
    const bytes = Buffer.from(value, 'base64url')
    const cipher = createDecipheriv('aes-256-gcm', key, bytes.subarray(0, 12))
    cipher.setAuthTag(bytes.subarray(12, 28))
    return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]).toString('utf8'))
  }
  const json = (response, status, value) => response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' }).end(JSON.stringify(value))
  function returnToApp(response, query) {
    const url = new URL(ui)
    url.hash = '/settings?' + new URLSearchParams(query)
    return response.writeHead(303, { Location: url.href }).end()
  }
  async function token(fields) {
    const response = await requestGitHub('https://github.com/login/oauth/access_token', {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(12_000),
      headers: { Accept: 'application/json' },
      body: new URLSearchParams({ client_id: clientId, client_secret: clientSecret, ...fields }),
    })
    if (!response.ok) throw new Failure(502, 'GitHub 授权服务暂时不可用。')
    const result = await response.json()
    if (result.error) throw new Failure(401, 'GitHub 授权已到期，请重新登录。')
    const parsed = grant.safeParse(result)
    if (!parsed.success) throw new Failure(502, 'GitHub App 需要启用可续期的用户授权。')
    const data = parsed.data
    return { access: data.access_token, expires: now() + data.expires_in * 1000,
      refresh: data.refresh_token, refreshExpires: now() + data.refresh_token_expires_in * 1000 }
  }
  function github(path, access, { body, accept = 'application/vnd.github+json' } = {}) {
    return requestGitHub('https://api.github.com' + path, {
      method: body ? 'PUT' : 'GET', redirect: 'error', signal: AbortSignal.timeout(20_000),
      headers: { Accept: accept, Authorization: 'Bearer ' + access, 'X-GitHub-Api-Version': '2022-11-28',
        ...(body ? { 'Content-Type': 'application/json' } : {}) },
      body: body && JSON.stringify(body),
    })
  }
  async function access(session) {
    if (refreshing.has(session.id)) return refreshing.get(session.id)
    const creds = unseal(session.secret)
    if (creds.expires - now() > 60_000) return creds.access
    if (creds.refreshExpires <= now()) throw new Failure(401, 'GitHub 登录已到期，请重新登录。')
    const pending = token({ grant_type: 'refresh_token', refresh_token: creds.refresh }).then(updated => {
      if (!store.prepare('UPDATE sessions SET secret = ? WHERE id = ?').run(seal(updated), session.id).changes) {
        throw new Failure(401, '已断开同步。')
      }
      return updated.access
    }).finally(() => refreshing.delete(session.id))
    refreshing.set(session.id, pending)
    return pending
  }
  async function handle(request, response) {
    const { pathname, searchParams } = new URL(request.url, origin)
    const method = request.method
    response.setHeader('Cache-Control', 'no-store')
    response.setHeader('Referrer-Policy', 'no-referrer')
    response.setHeader('X-Content-Type-Options', 'nosniff')
    if (method === 'GET' && pathname === '/healthz') return json(response, 200, { status: 'ok' })
    if (pathname.startsWith('/v1/')) {
      if (request.headers.origin !== ui.origin) throw new Failure(403, '请求来源未获授权。')
      response.setHeader('Access-Control-Allow-Origin', ui.origin)
      response.setHeader('Vary', 'Origin')
      if (method === 'OPTIONS') {
        response.setHeader('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS')
        response.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type')
        return response.writeHead(204).end()
      }
    }
    if (method === 'GET' && pathname === '/auth/start') {
      const proof = searchParams.get('challenge')
      if (!proof || !noncePattern.test(proof)) throw new Failure(400, '请从ことば帖发起登录。')
      const time = now()
      for (const table of ['login', 'handoff', 'sessions']) store.prepare('DELETE FROM ' + table + ' WHERE expires <= ?').run(time)
      const state = nonce()
      const verifier = nonce()
      store.prepare('INSERT INTO login VALUES (?, ?, ?, ?)').run(hash(state), proof, verifier, time + 600_000)
      const url = new URL('https://github.com/login/oauth/authorize')
      url.search = new URLSearchParams({ client_id: clientId, redirect_uri: callback, state,
        code_challenge: hash(verifier), code_challenge_method: 'S256' }).toString()
      return response.writeHead(303, { Location: url.href }).end()
    }
    if (method === 'GET' && pathname === '/auth/callback') {
      const state = searchParams.get('state') || ''
      const login = noncePattern.test(state) && store.prepare('DELETE FROM login WHERE id = ? RETURNING *').get(hash(state))
      if (!login || login.expires <= now()) throw new Failure(400, '登录请求已过期。')
      const code = searchParams.get('code')
      if (!code) return returnToApp(response, { github_error: 'cancelled' })
      try {
        const creds = await token({ code, redirect_uri: callback, code_verifier: login.verifier })
        const account = await github('/user', creds.access)
        if (!account.ok || (await account.json()).login?.toLowerCase() !== owner) {
          return returnToApp(response, { github_error: 'account' })
        }
        const destination = await github(relay, creds.access)
        if (!destination.ok) return returnToApp(response, { github_error: 'repo' })
        const target = await destination.json()
        if (target.full_name?.toLowerCase() !== repo.toLowerCase() || target.permissions?.push !== true ||
          target.archived || typeof target.default_branch !== 'string' || !target.default_branch) {
          return returnToApp(response, { github_error: 'repo' })
        }
        const id = nonce()
        store.prepare('INSERT INTO handoff VALUES (?, ?, ?, ?, ?)').run(hash(id), login.proof, seal(creds), target.default_branch, now() + 120_000)
        return returnToApp(response, { github_login: id })
      } catch { return returnToApp(response, { github_error: 'failed' }) }
    }
    if (method === 'POST' && pathname === '/v1/exchange') {
      const shape = z.string().regex(noncePattern)
      const input = await payload(request, z.strictObject({ code: shape, verifier: shape }))
      const id = hash(input.code)
      const confirmation = store.prepare('SELECT * FROM handoff WHERE id = ? AND expires > ?').get(id, now())
      if (!confirmation || !timingSafeEqual(Buffer.from(confirmation.proof), Buffer.from(hash(input.verifier)))) {
        throw new Failure(401, '登录确认已过期，或不属于当前页面。')
      }
      const session = nonce()
      store.exec('BEGIN')
      try {
        store.prepare('DELETE FROM handoff WHERE id = ?').run(id)
        store.prepare('INSERT INTO sessions VALUES (?, ?, ?, ?)').run(hash(session), confirmation.secret, confirmation.branch, now() + lifetime)
        store.exec('COMMIT')
      } catch (error) { store.exec('ROLLBACK'); throw error }
      return json(response, 200, { token: session, repo, branch: confirmation.branch, path: file })
    }
    if ((method === 'DELETE' && pathname === '/v1/session') || (method === 'PUT' && pathname === '/v1/file') ||
      (method === 'GET' && ['/v1/file', '/v1/file/raw'].includes(pathname))) {
      const bearer = request.headers.authorization?.match(/^Bearer ([A-Za-z0-9_-]{43})$/u)?.[1]
      const session = bearer && store.prepare('SELECT * FROM sessions WHERE id = ? AND expires > ?').get(hash(bearer), now())
      if (!session) throw new Failure(401, '请重新登录 GitHub。')
      if (method === 'DELETE') {
        store.prepare('DELETE FROM sessions WHERE id = ?').run(session.id)
        return response.writeHead(204).end()
      }
      const credentials = await access(session)
      const path = relay + '/contents/' + file
      const raw = pathname.endsWith('/raw')
      const result = method === 'PUT'
        ? await github(path, credentials, { body: { ...await payload(request, upload), message: '同步ことば帖词库', branch: session.branch } })
        : await github(path + '?ref=' + encodeURIComponent(session.branch), credentials, { accept: raw ? 'application/vnd.github.raw+json' : undefined })
      if (!result.ok) return json(response, result.status, { message: 'GitHub 请求失败。' })
      return response.writeHead(result.status, { 'Content-Type': raw ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8' })
        .end(await result.text())
    }
    throw new Failure(404, '找不到同步服务端点。')
  }
  const server = createServer((request, response) => {
    void handle(request, response).catch(error => {
      // 返回固定错误，不记录 GitHub 令牌、登录代码或同步数据。
      if (!response.headersSent) json(response, error instanceof Failure ? error.status : 502,
        { message: error instanceof Failure ? error.message : 'GitHub 同步服务暂时不可用。' })
      else response.destroy()
    })
  })
  server.once('close', () => store.close())
  return server
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.umask(0o077)
  createSyncServer({
    frontend: process.env.SYNC_FRONTEND_URL, publicUrl: process.env.SYNC_PUBLIC_URL,
    clientId: process.env.GITHUB_APP_CLIENT_ID, clientSecret: process.env.GITHUB_APP_CLIENT_SECRET,
    encryptionKey: process.env.SYNC_ENCRYPTION_KEY, database: process.env.SYNC_DATABASE ?? 'github-sync.sqlite',
  }).listen(Number(process.env.PORT ?? 8787), '0.0.0.0', () => console.log('ことば帖同步授权服务已启动。'))
}
