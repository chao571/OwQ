import test, { before, after } from 'node:test'
import assert from 'node:assert/strict'
import { start, client } from './helpers.js'
const creds = (name) => ({ name, password: 'test-password-only' })
let site
before(async () => {
  site = await start(4259)
})
after(() => site.stop())
test('recovery codes rotate, are consumed once and revoke existing sessions', async () => {
  const old = client(site),
    other = client(site)
  await old('auth/register', creds('Recovery'))
  const orig = await old('security/recovery', creds('Recovery'))
  const { code } = await old('security/recovery', creds('Recovery'))
  const reset = { name: 'Recovery', code, next: 'new-test-password' }
  await other('auth/recover', { ...reset, ...orig }, 401)
  await other('auth/recover', reset)
  await other('auth/recover', reset, 401)
  assert.equal((await old('home')).me, null)
  await old('auth/login', creds('Recovery'), 401)
  await old('auth/login', { name: 'Recovery', password: reset.next })
})
test('authentication, CSRF and invalid URL', async () => {
  const app = site,
    alice = client(app),
    bob = client(app),
    guest = client(app),
    post = { title: 'hello', body: 'World', bounty: 10 }
  await alice('auth/register', creds('Alice'))
  await bob('auth/register', creds('Bob'))
  await bob('auth/logout', {})
  await bob('auth/login', { ...creds('Bob'), password: 'wrong-password' }, 401)
  await bob('auth/login', creds('Bob'))
  await guest('posts', post, 401)
  assert.equal((await fetch(app.url + '/api/auth/demo', { method: 'POST', body: '{}' })).status, 403)
  await alice('posts', { ...post, link: 'javascript:alert(1)' }, 400)
})
