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
  {
    family: 4,
    address:
      host === 'mixed.example.org' ||
      host === 'hooks.example.org' ||
      (process.env.MOCK_CARDS && host !== 'blocked.example.org')
        ? '93.184.216.34'
        : '127.0.0.1',
  },
  ...(host === 'mixed.example.org' ? [{ family: 6, address: '::1' }] : []),
]
https.request = (url, opts, done) => ({
  on(name, cb) {
    if (name === 'error') this.fail = cb
  },
  end(payload) {
    if (opts.method !== 'POST') {
      const { hostname: h, pathname: path } = url
      opts.lookup(h, {}, (_, address) =>
        record({ address, card: url.href, token: !!opts.headers.Authorization }),
      )
      if (path === '/slow') {
        opts.signal.addEventListener('abort', () => this.fail(opts.signal.reason))
        return
      }
      const location =
        path === '/three'
          ? 'https://xhslink.com/a'
          : path === '/loop'
            ? '/loop'
            : path === '/bad'
              ? 'https://blocked.example.org/'
              : path === '/local'
                ? 'https://127.0.0.1/a'
                : path === '/plain'
                  ? 'http://example.org'
                  : path === '/drive'
                    ? 'https://pan.baidu.com/s/a'
                    : h === 'b23.tv'
                      ? 'https://www.bilibili.com/video/BV1234567890'
                      : h === 'xhslink.com'
                        ? 'https://t.cn/abc'
                        : h === 't.cn'
                          ? 'https://example.org/page'
                          : null
      const html =
        path === '/huge'
          ? 'x'.repeat(1048577)
          : h === 'www.youtube.com' && path === '/oembed'
            ? JSON.stringify({
                title: '油管视频',
                author_name: '频道',
                thumbnail_url: 'https://i.ytimg.com/vi/abcdefghijk/hqdefault.jpg',
              })
            : h === 'api.bilibili.com'
              ? JSON.stringify({
                  data: {
                    title: '影片',
                    duration: 145,
                    pic: 'http://example.org/video.png',
                    owner: { name: '作者' },
                    stat: { view: 10 },
                  },
                })
              : h === 'api.github.com' || h === 'gitee.com'
                ? JSON.stringify({
                    private: path.includes('/private/'),
                    title: path.includes('/issues/') ? 'Issue' : undefined,
                    full_name: 'owq/test',
                    state: path.includes('/issues/') ? 'open' : undefined,
                    stargazers_count: 5,
                    forks_count: 3,
                    open_issues_count: 2,
                    language: 'TypeScript',
                    description: '示例仓库说明',
                    topics: ['design', 'web'],
                  })
                : '<meta property="og:title" content="示例"><meta name="twitter:description" content="介绍"><meta property="og:image" content="/cover.jpg"><link rel="icon" href="/favicon.png">'
      done({
        headers: { location },
        statusCode: location ? 302 : 200,
        async *[Symbol.asyncIterator]() {
          yield Buffer.from(html)
        },
        destroy() {},
      })
      return
    }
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
  if (url.hostname === 'translation.googleapis.com') {
    const { q, target } = JSON.parse(opts.body)
    record({ q, target })
    return Response.json({
      data: {
        translations: q.map((text) => ({
          translatedText:
            target === 'en'
              ? text.replace('请补充说明', 'More details')
              : text.replaceAll('Hello', '你好'),
        })),
      },
    })
  }
  if (url.hostname === 'oauth2.googleapis.com' || url.pathname === '/oauth2/token') {
    if (
      !opts.body.get('code_verifier') ||
      (url.hostname === 'connect.linux.do' && !opts.headers.Authorization.startsWith('Basic '))
    )
      throw Error('Missing credentials')
    return Response.json({ access_token: opts.body.get('code') })
  }
  if (url.hostname === 'openidconnect.googleapis.com')
    return Response.json({
      sub: '101',
      email: 'user@example.org',
      email_verified: opts.headers.Authorization !== 'Bearer unverified',
      name: '同名用户',
      picture: 'https://example.org/google.jpg',
    })
  if (url.hostname === 'connect.linux.do')
    return Response.json({
      id: 101,
      username: 'linux',
      avatar_template: 'https://example.org/{size}.jpg',
      trust_level: 3,
    })
  if (url.origin === 'https://storage.example.org' || url.hostname === 'test.r2.cloudflarestorage.com') {
    if (
      url.hostname.includes('r2.') &&
      (!url.pathname.startsWith('/shots/owq/') ||
        !input.headers.get('authorization')?.includes('/auto/s3/aws4_request'))
    )
      throw Error('Invalid R2 signature')
    if (input.method === 'DELETE') {
      record({ deleted: url.pathname })
      objects.delete(url.pathname)
      return new Response(null, { status: 204 })
    }
    if (input.method === 'PUT') {
      objects.set(url.pathname, await input.arrayBuffer())
      return new Response(null)
    }
    return new Response(objects.get(url.pathname) || null, {
      status: objects.has(url.pathname) ? 200 : 404,
    })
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
    if (url.pathname === '/user')
      return Response.json({
        id: 23,
        login: 'octo',
        avatar_url: 'https://avatars.githubusercontent.com/u/23',
      })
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
