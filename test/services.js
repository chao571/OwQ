// Loaded only in the integration test's child process. No outbound connections.
import { appendFileSync } from 'node:fs'
import nodemailer from 'nodemailer'
import dns from 'node:dns/promises'
import https from 'node:https'
import { syncBuiltinESMExports } from 'node:module'
function record(data) {
  appendFileSync(process.env.DATA_DIR + '/deliveries', JSON.stringify(data) + '\n')
}
nodemailer.createTransport = () => ({ sendMail: async (data) => record({ mail: data }) })
dns.lookup = async (host) => [
  { family: 4, address: host === 'hooks.example.org' ? '93.184.216.34' : '127.0.0.1' },
]
https.request = (url, opts, done) => ({
  on() {},
  end(payload) {
    opts.lookup(url.hostname, {}, (_, address) => record({ address, hook: JSON.parse(payload) }))
    done({ statusCode: 204, destroy() {} })
  },
})
syncBuiltinESMExports()
const objects = new Map()
let pulls = 0
const local = globalThis.fetch
globalThis.fetch = async (input, opts) => {
  const url = new URL(input.url || input)
  if (url.hostname === '127.0.0.1') return local(input, opts)
  if (url.origin === 'https://storage.example.org' || url.hostname === 'test.r2.cloudflarestorage.com') {
    if (
      url.hostname.includes('r2.') &&
      (!url.pathname.startsWith('/shots/owq/') ||
        !input.headers.get('authorization')?.includes('/auto/s3/aws4_request'))
    )
      throw Error('Invalid R2 signature')
    if (input.method === 'PUT') {
      objects.set(url.pathname, await input.arrayBuffer())
      return new Response(null)
    }
    return new Response(objects.get(url.pathname) || null, {
      status: objects.has(url.pathname) ? 200 : 404,
    })
  }
  if (url.origin === 'https://model.example.org' && url.pathname === '/v1/chat/completions') {
    const [instruction, user] = JSON.parse(opts.body).messages
    user.content = JSON.parse(user.content).body
    record({ model: user.content })
    const content = instruction.content.startsWith('Return')
      ? '计时,计时,工具,设计,多余'
      : 'response ' + user.content
    return Response.json({ choices: [{ message: { content } }] })
  }
  if (url.href === 'https://github.com/login/oauth/access_token')
    return Response.json({ access_token: opts.body.get('code') === 'second' ? 'other-key' : 'test-key' })
  if (
    url.origin === 'https://api.github.com' &&
    opts.headers.Authorization === 'Bearer other-key' &&
    url.pathname === '/user'
  )
    return Response.json({ id: 24, login: 'maintainer' })
  if (
    url.origin === 'https://api.github.com' &&
    /^Bearer (test|other)-key$/.test(opts.headers.Authorization)
  ) {
    const repo = { id: 19, full_name: 'owq/test', private: false }
    if (url.pathname === '/user') return Response.json({ id: 23, login: 'octo' })
    if (url.pathname === '/user/repos') return Response.json([repo])
    if (url.pathname === '/repos/owq/test/issues/12')
      return Response.json({ number: 12, title: 'Sync title', body: 'Repro steps' })
    if (url.pathname === '/search/issues')
      return Response.json({
        items: [
          {
            number: 7,
            pull_request: {},
            state: 'open',
            repository_url: 'https://api.github.com/repos/owq/test',
            title: 'Fix bug',
            user: { id: 23 },
          },
        ],
      })
    if (url.pathname === '/repos/owq/test/forks' && opts.method === 'POST')
      return Response.json({ html_url: 'https://github.com/octo/test' })
    if (url.pathname === '/repos/owq/private')
      return Response.json({ ...repo, id: 28, full_name: 'owq/private', private: true })
    if (url.pathname === '/repos/owq/test') return Response.json(repo)
    if (url.pathname.endsWith('/pulls/7'))
      return Response.json({
        user: { id: 23 },
        title: 'Fix bug',
        changed_files: 4,
        additions: 12,
        deletions: 3,
        merged: pulls >= 2,
        head: { ref: 'feature', sha: (pulls++ ? 'b' : 'a').repeat(40) },
        base: { repo },
        state: 'open',
      })
    if (url.pathname.endsWith('/check-runs'))
      return Response.json({
        check_runs: [{ status: 'completed', conclusion: 'success' }],
        total_count: 1,
      })
  }
  throw Error('Unexpected service request')
}
