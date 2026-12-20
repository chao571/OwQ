import { hasTaskCode } from '../shared/task-privacy.js'
import { parseHTML } from 'linkpeek'
import { z } from 'zod'
import { describe } from './resources.js'
import { env, check } from './common.js'
import { one, run } from './store.js'
import { publicReader } from './public-fetch.js'
import { drive } from '../shared/share.js'
const clean = (s, max = 200) =>
  typeof s === 'string' ? s.replace(/\s+/g, ' ').trim().slice(0, max) : ''
function asset(url) {
  if (!url || url.length > 2048) return ''
  try {
    return describe(url).url
  } catch {
    return ''
  }
}
const inflight = new Map()
async function resolve(input) {
  const read = publicReader()
  let url = input,
    card
  for (let hop = 0; hop <= 3; hop++) {
    const u = new URL(url),
      host = u.hostname.replace(/^www\./, ''),
      path = u.pathname
    const cloud = drive(host)
    const provider =
      cloud ||
      {
        'github.com': 'GitHub',
        'gitee.com': 'Gitee',
        'bilibili.com': '哔哩哔哩',
        'm.bilibili.com': '哔哩哔哩',
        'x.com': 'X',
        'twitter.com': 'X',
        'mobile.twitter.com': 'X',
        'youtube.com': 'YouTube',
        'youtu.be': 'YouTube',
        'figma.com': 'Figma',
      }[host] ||
      host
    card = {
      url,
      provider,
      kind: 'web',
      title: clean(path.slice(1)) || provider,
      desc: '',
      image: '',
      icon: '',
      meta: {},
    }
    if (cloud || describe(url).kind === 'drive') return { ...card, kind: 'drive', title: provider }
    const tweet = provider === 'X' && path.match(/\/status\/(\d{1,22})(?:\/|$)/)
    if (tweet) return { ...card, kind: 'tweet', meta: { id: tweet[1] } }
    try {
      if (provider === 'GitHub' || provider === 'Gitee') {
        const repo = path.match(/^\/([\w.-]+\/[\w.-]+)(?:\/(issues|pull|pulls)\/([\w-]+))?\/?$/)
        if (repo) {
          const [, slug, type, no] = repo,
            gh = provider === 'GitHub'
          const kind = !type ? 'repo' : type === 'issues' ? 'issue' : 'pr'
          const target =
            (gh ? 'https://api.github.com/repos/' : 'https://gitee.com/api/v5/repos/') +
            slug +
            (type ? '/' + (kind === 'pr' ? 'pulls' : 'issues') + '/' + no : '')
          Object.assign(card, {
            kind,
            title: slug + (no ? ' #' + no : ''),
            meta: { repo: slug, number: no },
          })
          const auth = gh && env.GITHUB_TOKEN ? { Authorization: 'Bearer ' + env.GITHUB_TOKEN } : {}
          if (auth.Authorization && type) {
            const parent = JSON.parse((await read('https://api.github.com/repos/' + slug, auth)).text)
            if (parent.private !== false || (parent.visibility && parent.visibility !== 'public'))
              return { ...card, meta: { ...card.meta, unavailable: true } }
          }
          const result = await read(target, auth)
          if (!result.text) return { ...card, meta: { ...card.meta, unavailable: true } }
          const d = JSON.parse(result.text)
          if (
            d.private ||
            (d.visibility && d.visibility !== 'public') ||
            (auth.Authorization && !type && d.private !== false) ||
            !(d.full_name || d.title)
          )
            return { ...card, meta: { ...card.meta, unavailable: true } }
          if (d.pull_request) card.kind = 'pr'
          return {
            ...card,
            title: clean(d.title || d.full_name) || card.title,
            desc: clean(d.description || d.body),
            image: asset(d.owner?.avatar_url || d.user?.avatar_url),
            meta: {
              ...card.meta,
              state: clean(d.state),
              stars: d.stargazers_count,
              language: clean(d.language),
              forks: d.forks_count,
              issues: d.open_issues_count,
              license: clean(d.license?.spdx_id),
              topics: Array.isArray(d.topics) ? d.topics.slice(0, 4).map((v) => clean(v, 30)) : [],
            },
          }
        }
      }
      const yt =
        provider === 'YouTube' &&
        (host === 'youtu.be'
          ? path.slice(1).split('/')[0]
          : u.searchParams.get('v') || path.match(/^\/(?:shorts|embed|live)\/([\w-]{11})/)?.[1])
      if (yt && /^[\w-]{11}$/.test(yt)) {
        Object.assign(card, { kind: 'video', title: 'YouTube', meta: { yt } })
        // oEmbed is YouTube's public metadata endpoint; the page itself often needs consent.
        const res = await read(
          'https://www.youtube.com/oembed?format=json&url=' +
            encodeURIComponent('https://www.youtube.com/watch?v=' + yt),
        )
        const d = JSON.parse(res.text)
        return {
          ...card,
          title: clean(d.title) || card.title,
          image: asset(d.thumbnail_url),
          meta: { yt, author: clean(d.author_name) },
        }
      }
      const bv = provider === '哔哩哔哩' && path.match(/\/(BV[a-zA-Z0-9]{10})(?:\/|$)/)?.[1]
      if (bv) {
        Object.assign(card, { kind: 'video', title: bv, meta: { bv } })
        // Bilibili's API refuses requests without a browser-like agent and its own referrer.
        const res = await read('https://api.bilibili.com/x/web-interface/view?bvid=' + bv, {
          'User-Agent':
            'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36',
          Referer: 'https://www.bilibili.com/',
        })
        const d = JSON.parse(res.text).data
        return {
          ...card,
          title: clean(d.title) || bv,
          desc: clean(d.desc),
          image: asset(d.pic?.replace(/^http:/, 'https:')),
          meta: { bv, author: clean(d.owner?.name), views: d.stat?.view, duration: d.duration },
        }
      }
      const result = await read(url)
      if (result.redirect) {
        check(hop < 3, 'Too many redirects')
        url = result.redirect
        continue
      }
      if (!result.text) return { ...card, meta: { ...card.meta, unavailable: true } }
      const d = parseHTML(result.text, url)
      return {
        ...card,
        title: clean(d.title) || card.title,
        desc: clean(d.description),
        image: asset(d.image),
        icon: asset(d.favicon || u.origin + '/favicon.ico'),
        meta: { ...card.meta, frame: result.framable },
      }
    } catch (err) {
      if (err.codeHTTP) throw err
      return { ...card, meta: { ...card.meta, unavailable: true } }
    }
  }
}
export function cards(app, limit) {
  app.get('/api/unfurl', limit(60), async (req, res) => {
    check(!hasTaskCode(req.query.url), '私密任务链接不能预览')
    const url = describe(z.string().max(2048).parse(req.query.url)).url
    const cached = one(
      'select data,updated from link_cards where url=? and updated>?',
      url,
      Date.now() - 7 * 86400000,
    )
    if (cached) {
      const hit = JSON.parse(cached.data)
      if (hit.meta.unavailable) {
        if (cached.updated > Date.now() - 30 * 60000) return res.json(hit)
      } else if (
        !(hit.kind === 'video' && !hit.meta.author && !hit.meta.yt) &&
        !(hit.kind === 'repo' && !hit.meta.topics)
      )
        return res.json(hit)
    }
    if (!inflight.has(url)) {
      check(inflight.size < 24, 'Busy', 429)
      inflight.set(
        url,
        resolve(url)
          .then((card) => {
            if (card.kind !== 'drive')
              run(
                'insert or replace into link_cards values(?,?,?,?,?)',
                url,
                card.kind,
                card.provider,
                JSON.stringify(card),
                Date.now(),
              )
            return card
          })
          .finally(() => inflight.delete(url)),
      )
    }
    res.json(await inflight.get(url))
  })
}
