import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { once } from 'node:events'
import test from 'node:test'
import { createSyncServer } from '../services/repository-sync.mjs'

const ui = 'https://linzi126.github.io/KotobaOS/'
const origin = new URL(ui).origin
const hash = value => createHash('sha256').update(value).digest('base64url')
const proof = 'p'.repeat(43)
const sha = 'a'.repeat(40)
const dataPath = '/repos/linzi126/KotobaOS/contents/kotoba-sync.json'

test('只有项目所有者能登录，写入固定文件，过期授权续期后可撤销', async () => {
  let actor = 'visitor'
  let time = 1_800_000_000_000
  let refreshCount = 0
  let challenge
  let writes = 0
  const reply = (body, status = 200) => Response.json(body, { status })
  const server = createSyncServer({
    frontend: ui, publicUrl: 'http://localhost:8787', clientId: 'app', clientSecret: 'fake-client-secret',
    encryptionKey: 'ff'.repeat(32), now: () => time,
    async requestGitHub(address, request) {
      const url = new URL(address)
      if (url.pathname === '/login/oauth/access_token') {
        assert.equal(url.hostname, 'github.com')
        assert.equal(request.body.get('client_secret'), 'fake-client-secret')
        if (request.body.get('grant_type') === 'refresh_token') {
          assert.equal(request.body.get('refresh_token'), 'fake-refresh')
          refreshCount++
          await new Promise(resolve => setTimeout(resolve, 10))
        } else assert.equal(hash(request.body.get('code_verifier')), challenge)
        return reply({ access_token: 'fake-github', expires_in: 3600, refresh_token: 'fake-refresh', refresh_token_expires_in: 86400 })
      }
      assert.equal(url.hostname, 'api.github.com')
      assert.equal(request.headers.Authorization, 'Bearer fake-github')
      if (url.pathname === '/user') return reply({ login: actor })
      if (url.pathname === '/repos/linzi126/KotobaOS') {
        return reply({ full_name: 'linzi126/KotobaOS', permissions: { push: true }, default_branch: 'KotobaApp' })
      }
      assert.equal(url.pathname, dataPath)
      if (request.method === 'PUT') {
        assert.deepEqual(JSON.parse(request.body), { sha, content: 'e30=', message: '同步ことば帖词库', branch: 'KotobaApp' })
        writes++
        return writes === 1 ? reply({}, 409) : reply({ content: { sha } }, 201)
      }
      assert.equal(url.searchParams.get('ref'), 'KotobaApp')
      if (request.headers.Accept === 'application/vnd.github.raw+json') return new Response('{}')
      return reply({ sha, encoding: 'base64', content: 'e30=' })
    },
  })
  server.listen(0, '127.0.0.1')
  await once(server, 'listening')
  const base = 'http://127.0.0.1:' + server.address().port
  const request = (path, { method = 'GET', body, token, from = origin } = {}) => fetch(base + path, {
    redirect: 'manual', method, body: body && JSON.stringify(body), headers: {
      Origin: from, ...(body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: 'Bearer ' + token } : {}),
    },
  })
  async function login() {
    const start = await request('/auth/start?challenge=' + hash(proof))
    assert.equal(start.status, 303)
    const url = new URL(start.headers.get('location'))
    assert.equal(url.origin, 'https://github.com')
    assert.equal(url.searchParams.get('code_challenge_method'), 'S256')
    challenge = url.searchParams.get('code_challenge')
    assert.equal((await request('/auth/callback?state=invalid')).status, 400)
    const path = '/auth/callback?state=' + url.searchParams.get('state') + '&code=github-code'
    const callback = await request(path)
    assert.equal(callback.status, 303)
    assert.equal((await request(path)).status, 400)
    assert.ok(callback.headers.get('location').startsWith(ui + '#/settings?'))
    return new URLSearchParams(new URL(callback.headers.get('location')).hash.split('?')[1])
  }
  try {
    const visitor = await login()
    assert.equal(visitor.get('github_error'), 'account')
    assert.equal(visitor.has('github_login'), false)
    actor = 'linzi126'
    const confirmation = await login()
    const code = confirmation.get('github_login')
    assert.equal(confirmation.toString().includes('fake-'), false)
    const exchange = { method: 'POST', body: { code, verifier: proof } }
    assert.equal((await request('/v1/exchange', { ...exchange, from: 'https://untrusted.example' })).status, 403)
    assert.equal((await request('/v1/exchange', { ...exchange, body: { code, verifier: 'z'.repeat(43) } })).status, 401)
    const session = await (await request('/v1/exchange', exchange)).json()
    assert.match(session.token, /^[\w-]{43}$/u)
    assert.deepEqual({ ...session, token: null }, { token: null, repo: 'linzi126/KotobaOS', branch: 'KotobaApp', path: 'kotoba-sync.json' })
    assert.equal((await request('/v1/exchange', exchange)).status, 401)
    const authorize = { token: session.token }
    time += 3_600_000
    const [metadata, raw] = await Promise.all([
      request('/v1/file', authorize), request('/v1/file/raw', authorize),
    ])
    assert.equal((await metadata.json()).sha, sha)
    assert.equal(await raw.text(), '{}')
    assert.equal(refreshCount, 1)
    const put = { ...authorize, method: 'PUT', body: { sha, content: 'e30=' } }
    assert.equal((await request('/v1/file', { ...put, body: { ...put.body, branch: 'unauthorized' } })).status, 400)
    assert.equal((await request('/v1/file', put)).status, 409)
    assert.equal((await request('/v1/file', put)).status, 201)
    assert.equal(writes, 2)
    assert.equal((await request('/v1/session', { ...authorize, method: 'DELETE' })).status, 204)
    assert.equal((await request('/v1/file', authorize)).status, 401)
  } finally {
    server.closeAllConnections()
    await new Promise(resolve => server.close(resolve))
  }
})
