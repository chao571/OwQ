import { test } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
test('三方登录、绑定、解绑与身份隔离', async (t) => {
  const app = await start(4832, {
    GITHUB_CLIENT_ID: 'g',
    GITHUB_CLIENT_SECRET: 's',
    GOOGLE_CLIENT_ID: 'o',
    GOOGLE_CLIENT_SECRET: 'g',
    LINUXDO_CLIENT_ID: 'l',
    LINUXDO_CLIENT_SECRET: 'd',
  })
  t.after(app.stop)
  const paths = ['github', 'google', 'linuxdo']
  const guest = client(app)
  assert.deepEqual((await guest('home')).oauthProviders, paths)
  const challenged = new Set()
  async function authorize(user, k, code = 'ok') {
    const { url, completion } = await user('oauth/' + k, { returnTo: '/account' })
    const params = new URL(url).searchParams
    assert.equal(params.get('code_challenge_method'), 'S256')
    assert.equal(params.get('code_challenge').length, 43)
    const path =
      new URL(params.get('redirect_uri')).pathname.slice(5) +
      '?state=' +
      params.get('state') +
      '&code=' +
      code
    if (!challenged.has(k)) {
      await client(app)(path, undefined, 403)
      challenged.add(k)
    }
    const r = await user.request(path)
    assert.equal(r.status, 302)
    assert.equal(
      r.headers.get('location'),
      '/account#' + k + '-' + (code === 'ok' ? 'ok' : 'error') + '=' + completion,
    )
    await user(path, undefined, 403)
  }
  for (const k of paths) {
    await guest('oauth/' + k, { returnTo: '//evil.org' }, 400)
    await guest((k === 'github' ? 'github' : 'oauth/' + k) + '/callback?state=invalid', undefined, 403)
  }
  await authorize(guest, 'google', 'unverified')
  assert.equal((await guest('home')).me, null)
  await authorize(guest, 'google')
  const id = (await guest('home')).me.id
  assert.equal((await guest('home')).me.needsName, true)
  const publicUser = await client(app)('users/' + id)
  assert.match(publicUser.photo, /^https:/)
  assert.equal(publicUser.accounts, undefined)
  await guest('profile/name', { name: '?' }, 400)
  await guest('profile/name', { name: '新名字' })
  assert.equal((await guest('home')).me.needsName, false)
  await guest('oauth/google/unlink', {}, 409)
  await authorize(guest, 'linuxdo')
  await authorize(guest, 'github')
  const { me } = await guest('home')
  assert.equal(me.accounts.length, 3)
  assert.equal(me.accounts.find((a) => a.provider === 'linuxdo').trust_level, 3)
  for (const k of paths) {
    const user = client(app)
    await authorize(user, k)
    const current = (await user('home')).me
    assert.equal(current.id, id)
    assert.equal(current.name, '新名字')
    assert.equal(current.accounts[0].provider, k)
    assert.ok(current.accounts[0].avatar)
    await guest('oauth/' + k + '/unlink', {})
    if (k !== 'github') await authorize(guest, k)
  }
  await guest('oauth/google/unlink', {})
  await guest('oauth/linuxdo/unlink', {}, 409)
  await guest('security/set-password', { next: 'new-account-password' })
  await guest('oauth/linuxdo/unlink', {})
  for (const k of paths) {
    const u = client(app)
    await authorize(u, k)
    const uid = (await u('home')).me.id
    assert.notEqual(uid, id)
    await u('profile/name', { name: '新名字' }, 409)
    const again = client(app)
    await authorize(again, k)
    assert.equal((await again('home')).me.id, uid)
  }
})
