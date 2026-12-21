import { demoCopy } from '../shared/demo-copy.js'
import { pullSnapshot, summaries } from './store.js'
import { z } from 'zod'
import { modelChoices, modelVariants, search, sourcesFor } from './discovery.js'
import { asset, platform } from './platform.js'
import { drawCard, siteCardText, esc } from './card.js'
import { one, all, person, visible } from './store.js'
import { env, check, hash } from './common.js'
import { resources } from './resources.js'
const origin = (env.PUBLIC_URL || env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)).replace(
  /\/$/,
  '',
)
check(/^https?:\/\//.test(origin) && new URL(origin).origin === origin, 'Set an absolute public origin')
const works = `select (select id from files where event=e.id and (thumb is not null or (mime='image/webp' or (id>cast((select value from meta where key='images-original-v1') as integer) and mime in ('image/png','image/jpeg','image/gif') and digest is not null)))) preview,(select value from meta where key='art-'||e.id) art,e.id,e.post,e.user,e.body,e.method,e.knowledge,e.stage,e.created,e.parent,p.demo,p.title,r.at recognized from events e join posts p on p.id=e.post left join recognition r on e.id=r.event where p.hidden=0 and p.private=0 and e.kind='submit' and e.redacted=0`
// The cached English translation of a title or body, if the site has one for this exact text.
function english(key, text, demo) {
  const local = demo && demoCopy(key.startsWith('title:') ? 'title' : 'body', text, 'en')
  if (local) return local
  try {
    return (
      one(
        "select translated from translations where target_key=? and lang='en' and text_hash=?",
        key,
        hash(text),
      )?.translated || text
    )
  } catch {
    return text
  }
}
function content(kind, id, en) {
  if (kind === 'post') {
    const p = one('select * from posts where hidden=0 and id=? and private=0', id)
    if (p)
      return {
        title: en ? english('title:' + id, p.title, p.demo) : p.title,
        body: en ? english('post:' + id, p.body, p.demo) : p.body,
        author: person(p.owner).name,
        at: p.created,
        type: 'DiscussionForumPosting',
        links: all(works + ' and p.id=? order by e.id desc limit 30', id).map((e) => [
          'work/' + e.id,
          e.body.slice(0, 90),
        ]),
      }
  }
  if (kind === 'work') {
    const e = one(works + ' and e.id=?', id)
    if (e)
      return {
        title: person(e.user).name + ' · ' + (en ? english('title:' + e.post, e.title, e.demo) : e.title),
        body: [
          en ? english('work:' + id, e.body) : e.body,
          ...Object.values(JSON.parse(e.knowledge) || {}).flat(),
        ].join('\n'),
        author: person(e.user).name,
        at: e.created,
        type: 'CreativeWork',
        links: [
          ['post/' + e.post, e.title],
          ...sourcesFor(e.id).map((r) => ['work/' + r.id, (en ? 'Source #' : '来源 #') + r.id]),
          ['user/' + e.user, person(e.user).name],
        ],
      }
  }
  if (kind === 'user') {
    const user = person(id)
    if (user && hasPublicActivity(id)) {
      const links = all(works + ' and e.user=? order by e.id desc limit 20', id).map((e) => [
        'work/' + e.id,
        e.title,
      ])
      links.push(
        ...all(
          'select id,title from posts where hidden=0 and private=0 and owner=? order by id desc limit 20',
          id,
        ).map((p) => ['post/' + p.id, p.title]),
      )
      return {
        title: user.name,
        body: en ? 'Public work and requests' : '公开成果与求助',
        type: 'ProfilePage',
        links,
      }
    }
  }
}
const hasPublicActivity = (id) =>
  one('select 1 from posts where owner=? and private=0 and hidden=0 limit 1', id) ||
  one(
    "select 1 from events e join posts p on p.id=e.post where e.user=? and p.private=0 and p.hidden=0 and e.redacted=0 and e.kind='submit' limit 1",
    id,
  )
// Share the same visibility rules across posts, works and their public authors.
// No reliable modification time is available for profiles or static pages.
const catalog = `with
  public_posts as (
    select id,owner,created,updated from posts where hidden=0 and private=0
  ),
  contributions as (
    select e.id,e.user,e.post,e.kind,max(e.created,coalesce(e.updated,0)) modified
    from events e join public_posts p on p.id=e.post
    where e.redacted=0 and e.kind in ('comment','submit')
  ),
  latest as (select post,max(modified) edited from contributions group by post),
  public_works as (
    select id,user,modified from contributions where kind='submit'
  ),
  authors as (select owner id from public_posts union select user from public_works),
  urls as (
    select 'post/'||id url,max(created,coalesce(updated,0),coalesce(edited,0)) modified
    from public_posts left join latest on latest.post=public_posts.id
    union all select 'work/'||id,modified from public_works
    union all select 'user/'||id,null from authors
  )
  select url,modified,count(*) over() total from urls order by url limit ? offset ?`

const xmlHeader = '<?xml version="1.0" encoding="UTF-8"?>'
const sitemapNS = 'http://www.sitemaps.org/schemas/sitemap/0.9'
function sitemapPair(zh, en, modified) {
  const links = Object.entries({ zh, en, 'x-default': zh }).map(
    ([lang, href]) => `    <xhtml:link rel="alternate" hreflang="${lang}" href="${esc(href)}"/>`,
  )
  return [zh, en].map((href) =>
    [
      '  <url>',
      `    <loc>${esc(href)}</loc>`,
      ...(modified ? [`    <lastmod>${new Date(modified).toISOString()}</lastmod>`] : []),
      ...links,
      '  </url>',
    ].join('\n'),
  )
}
// Meta descriptions are plain text: drop Markdown, links and extra whitespace, cut at a character.
export function plain(text, max = 160) {
  const flat = String(text || '')
    .replace(/```[\s\S]*?(```|$)/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]*\)/g, ' ')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/^\s{0,3}(#{1,6}|>|[-*+]|\d+\.)\s+/gm, '')
    .replace(/[*_~`|]+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
  const letters = Array.from(flat)
  return letters.length > max
    ? letters
        .slice(0, max - 1)
        .join('')
        .trimEnd() + '…'
    : flat
}
// Public landing pages a search engine may index. Private and personal views stay noindex.
const site = {
  en: {
    title: 'OwQ · Open collaboration with AI',
    description:
      'OwQ is an open AI collaboration community: post a request with a credit bounty, people hand in results and vote, and accepting one settles it automatically.',
  },
  title: 'OwQ · 开放协作社区',
  description:
    'OwQ 是开放的 AI 协作社区：发布求助并悬赏信用分，大家提交成果、评审投票，采纳后自动结算。',
}
const landing = {
  '': { ...site, list: 'posts' },
  explore: {
    en: {
      title: 'Explore requests · OwQ',
      description:
        'Browse public requests on OwQ by newest, bounty or activity, and find ones you can take on and finish.',
    },
    title: '探索协作求助 · OwQ',
    description: '浏览 OwQ 上公开的协作求助，按最新、悬赏和互动排序，找到可以认领和完成的任务。',
    list: 'posts',
  },
  gallery: {
    en: {
      title: 'Works · OwQ',
      description:
        'Results members handed in for public requests, with the original request and its sources.',
    },
    title: '成果展厅 · OwQ',
    description: '社区成员为公开求助提交的成果、作品和解决方案，附原始求助与来源。',
    list: 'works',
  },
  recent: {
    en: {
      title: 'Wishes · OwQ',
      description:
        'Requests people are offering bounties for, highest first. Pick one up and make it happen.',
    },
    title: '许愿 · OwQ',
    description: '大家正在悬赏的愿望和想要的工具，按悬赏高低排列，欢迎认领实现。',
    list: 'wishes',
  },
  help: {
    en: {
      title: 'Collaboration and credit rules · OwQ',
      description:
        "Credits, reputation, accepting, also helpful, rounds, deadline splits, spam penalties and non-public mode: OwQ's rules on one page.",
    },
    title: '协作与信用规则 · OwQ',
    description:
      '信用分、声誉、采纳、也有帮助、回合、到期平分、垃圾处罚和非公开模式：新人一页看懂 OwQ 的规则。',
  },
  transparency: {
    en: {
      title: 'Transparency center · OwQ',
      description:
        'Site-wide bounty, acceptance and spam numbers, the admin log, the reputation board, and content waiting for high-reputation review.',
    },
    title: '透明度中心 · OwQ',
    description: '全站悬赏、采纳与垃圾处理数据，管理记录，声誉榜，以及高声誉成员处理的待审内容。',
  },
}
const aliases = { about: 'help' }
const cache = 'public,max-age=0,must-revalidate'
const cards = new Map()
const offsetSchema = z.coerce.number().int().nonnegative().default(0)
export function publicPages(app) {
  app.get('/api/gallery', (req, res) => {
    const offset = z.coerce.number().int().min(0).max(100000).default(0).parse(req.query.offset)
    const filters = [],
      args = []
    if (req.query.model) {
      const query = z.string().trim().min(1).max(40).parse(req.query.model)
      const family = modelChoices.find((name) => name.toLowerCase() === query.toLowerCase())
      const names = family ? [family, ...modelVariants[family]] : [query]
      filters.push(
        `exists(select 1 from json_each(e.knowledge,'$.models') m where fold(m.value) in (${names.map(() => 'fold(?)').join(',')}))`,
      )
      args.push(...names)
    }
    for (const [key, sql] of [
      ['hasPR', 'e.pr is not null'],
      ['hasLinks', "(e.link!='' or json_array_length(e.links)>0)"],
    ])
      if (req.query[key] !== undefined)
        filters.push('(' + sql + ')=' + z.enum(['0', '1']).parse(req.query[key]))
    search(z.string().max(120).default('').parse(req.query.q), filters, args, true)
    if (req.query.stage) {
      filters.push('e.stage=?')
      args.push(z.enum(['step', 'solution']).parse(req.query.stage))
    }
    if (req.query.recognized === '1') filters.push('r.event is not null')
    if (req.query.knowledge === '1') filters.push('e.knowledge is not null')
    const rows = all(
      works +
        filters.map((f) => ' and ' + f).join('') +
        ' order by (r.event is not null) desc,e.created desc,e.id desc limit 13 offset ?',
      ...args,
      offset,
    )
    res.json({
      items: rows
        .slice(0, 12)
        .map((e) => ({ ...e, knowledge: JSON.parse(e.knowledge), user: person(e.user) })),
      more: rows.length > 12,
    })
  })
  app.get('/api/work/:id', (req, res) => {
    const item = one(works + ' and e.id=?', req.params.id)
    check(item, 'Not found', 404)
    const info = one(
      'select e.link,e.links,e.pr,p.owner from events e join posts p on p.id=e.post join users u on u.id=e.user left join recognition r on r.event=e.id where e.id=?',
      item.id,
    )

    res.json({
      request: summaries([visible(item.post, 0)], req.uid)[0],
      versions: info.pr
        ? all('select sha,state,ci,at from pr_history where event=? order by at desc limit 50', item.id)
        : [],
      ...item,
      links: resources(info),
      pr: pullSnapshot(info.pr),
      knowledge: JSON.parse(item.knowledge),
      sources: sourcesFor(item.id),
      derived: all(
        `select e.id,e.post,e.user,e.stage from sources s join events e on e.id=s.event join posts p on p.id=e.post where s.source=? and e.redacted=0 and p.private=0 and p.hidden=0 order by e.id desc limit 50`,
        item.id,
      ),
      files: all(
        "select id,name,digest,bytes,mime from files where dm is null and ((mime='image/webp' or (id>cast((select value from meta where key='images-original-v1') as integer) and mime in ('image/png','image/jpeg','image/gif') and digest is not null)) or thumb is not null) and event=?",
        item.id,
      ),
    })
  })
  app.get('/robots.txt', (req, res) =>
    res
      .type('txt')
      .send(
        'User-agent: *\nDisallow: /api/\nAllow: /api/preview/\nDisallow: /hooks/\nSitemap: ' +
          origin +
          '/sitemap.xml',
      ),
  )
  app.get('/sitemap.xml', (req, res) => {
    const size = 5000
    const page = z.coerce.number().int().min(1).max(50000).default(1).parse(req.query.page)
    // Keep each language pair together. The window count avoids a second catalog query.
    const urls = all(catalog, size, (page - 1) * size)
    check(page === 1 || urls.length, 'Not found', 404)
    const pages = Math.ceil((urls[0]?.total || 0) / size)
    res.type('xml').set('Cache-Control', cache)
    if (pages > 1 && req.query.page === undefined)
      return res.send(
        [
          xmlHeader,
          `<sitemapindex xmlns="${sitemapNS}">`,
          ...Array.from({ length: pages }, (_, i) =>
            `  <sitemap><loc>${esc(origin)}/sitemap.xml?page=${i + 1}</loc></sitemap>`,
          ),
          '</sitemapindex>',
        ].join('\n'),
      )
    const entries = [xmlHeader, `<urlset xmlns="${sitemapNS}" xmlns:xhtml="http://www.w3.org/1999/xhtml">`]
    if (page === 1)
      for (const path of Object.keys(landing))
        entries.push(...sitemapPair(origin + '/' + path, origin + '/en/' + path))
    for (const { url, modified } of urls)
      entries.push(...sitemapPair(origin + '/zh/' + url, origin + '/en/' + url, modified))
    res.send([...entries, '</urlset>'].join('\n'))
  })
  app.get('/og.png', async (req, res) => {
    // The Cloudflare build has no image library and ships this card as a prebuilt file.
    siteCard ??= platform ? asset('og.png', 'bytes') : drawCard(...siteCardText)
    res
      .type('png')
      .set('Cache-Control', 'public,max-age=86400')
      .send(await siteCard)
  })
  app.get(
    /^\/(?:(zh|en)(?:\/|$))?(explore|gallery|recent|help|about|transparency)?\/?$/,
    async (req, res, next) => {
      const lang = req.params[0] || 'zh'
      const en = lang === 'en'
      const path = req.params[1] || ''
      const key = aliases[path] ?? path
      const entry = landing[key]
      if (!entry) return next()
      const page = en ? { ...entry, ...entry.en } : entry
      // Chinese lives at the plain address; English under /en/.
      const at = (l) => origin + (l === 'en' ? '/en/' : '/') + key
      const url = at(lang)
      const items =
        page.list === 'posts'
          ? all('select id,title from posts where hidden=0 and private=0 order by id desc limit 30').map(
              (p) => ['post/' + p.id, en ? english('title:' + p.id, p.title) : p.title],
            )
          : page.list === 'works'
            ? all(works + ' order by e.id desc limit 30').map((e) => [
                'work/' + e.id,
                (en ? english('title:' + e.post, e.title, e.demo) : e.title) + ' · ' + plain(e.body, 60),
              ])
            : page.list === 'wishes'
              ? all(
                  `select p.id,p.title from posts p join pools b on b.post=p.id where p.private=0 and p.hidden=0 and p.state='open' and b.state='open' and b.amount>0 group by p.id order by max(b.amount) desc,p.id desc limit 30`,
                ).map((p) => ['post/' + p.id, en ? english('title:' + p.id, p.title) : p.title])
              : []
      const inLanguage = en ? 'en' : 'zh-CN'
      const structured = key
        ? {
            '@context': 'https://schema.org',
            '@type': page.list ? 'CollectionPage' : 'WebPage',
            name: page.title,
            description: page.description,
            url,
            inLanguage,
            isPartOf: { '@type': 'WebSite', name: 'OwQ', url: origin + '/' },
          }
        : {
            '@context': 'https://schema.org',
            '@graph': [
              {
                '@type': 'WebSite',
                name: 'OwQ',
                alternateName: en ? 'Open collaboration with AI' : '开放协作社区',
                url: origin + '/',
                inLanguage,
                description: page.description,
              },
              {
                '@type': 'Organization',
                name: 'OwQ',
                url: origin + '/',
                logo: origin + '/symbol.svg',
              },
            ],
          }
      const meta =
        head({
          title: page.title,
          description: page.description,
          url,
          image: origin + '/og.png',
          type: 'website',
          locale: en ? 'en_US' : 'zh_CN',
          structured,
        }) +
        `<link rel="alternate" hreflang="zh" href="${esc(at('zh'))}"><link rel="alternate" hreflang="en" href="${esc(at('en'))}"><link rel="alternate" hreflang="x-default" href="${esc(at('zh'))}">`
      const body = `<div id="root"><noscript><main><h1>${esc(page.title.replace(/ · OwQ$/, ''))}</h1><p>${esc(page.description)}</p>${items.map(([path, text]) => `<p><a href="/${lang}/${path}">${esc(text)}</a></p>`).join('')}</main></noscript></div>`
      const html = (await shell())
        .replace('lang="zh-CN"', 'lang="' + (en ? 'en' : 'zh-CN') + '"')
        .replace(defaults, () => meta)
        .replace('<div id="root"></div>', () => body)
      res.set({ 'Cache-Control': cache, 'Content-Language': lang }).send(html)
    },
  )
  app.get(['/:lang/:kind/:id', '/:kind/:id'], async (req, res, next) => {
    const { lang = 'zh', kind } = req.params
    if (!['en', 'zh'].includes(lang) || !['post', 'work', 'user'].includes(kind)) return next()
    const image = req.params.id.endsWith('.png')
    const raw = req.params.id.replace(/\.png$/, '')
    if (!/^[1-9]\d{0,14}$/.test(raw)) return res.sendStatus(404)
    const en = lang === 'en',
      page = content(kind, Number(raw), en)
    if (!page && !image && !req.params.lang) return next()
    check(page, 'Not found', 404)
    const route = kind + '/' + raw,
      url = origin + '/' + lang + '/' + route
    const title = page.title + ' · OwQ',
      description = plain(page.body) || site.description
    if (image && platform) return res.redirect(302, '/og.png')
    if (image) {
      const key = url + '|' + page.title
      res.type('png').set('Cache-Control', cache)
      const sendCard = (png) => {
        const tag = '"' + hash(png) + '"'
        res.set('ETag', tag)
        if (req.get('If-None-Match') === tag) return res.status(304).end()
        return res.send(png)
      }
      if (cards.has(key)) return sendCard(cards.get(key))
      // Keep short titles on one line and balance longer titles around a word break.
      const letters = Array.from(page.title)
      if (letters.length > 38) letters.splice(37, Infinity, '…')
      const middle = Math.ceil(letters.length / 2)
      const lines = [letters.join('')]
      if (letters.length > 19) {
        const spaces = letters
          .map((letter, i) => (letter === ' ' ? i : -1))
          .filter((i) => i >= letters.length - 19 && i <= 19 && Math.abs(i - middle) <= 4)
        const split = spaces.sort((a, b) => Math.abs(a - middle) - Math.abs(b - middle))[0] ?? middle
        lines[0] = letters.slice(0, split).join('').trim()
        lines.push(letters.slice(split).join('').trim())
      }
      const label = en
        ? { post: 'Request', work: 'Contribution', user: 'Member' }
        : { post: '协作求助', work: '社区成果', user: '创作者' }
      const png = await drawCard(
        lines,
        label[kind] + ' · #' + raw,
        en ? 'Open collaboration with AI' : '开放 AI 协作社区',
      )
      check(content(kind, Number(raw), en)?.title === page.title, 'Not found', 404)
      if (cards.size >= 64) cards.delete(cards.keys().next().value)
      cards.set(key, png)
      return sendCard(png)
    }
    const sourceLang = /[\u4e00-\u9fff]/u.test(page.body)
      ? 'zh'
      : /^[\x00-\x7F]+$/.test(page.body)
        ? 'en'
        : undefined
    const structured = {
      '@context': 'https://schema.org',
      '@type': page.type,
      inLanguage: sourceLang,
      image: url + '.png',
      mainEntityOfPage: url,
      name: page.title,
      headline: page.title,
      text: page.body,
      url,
      ...(page.at
        ? {
            datePublished: new Date(page.at).toISOString(),
            author: { '@type': 'Person', name: page.author },
          }
        : { mainEntity: { '@type': 'Person', name: page.title } }),
    }
    const meta = `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(url)}">
 ${['zh', 'en'].map((l) => `<link rel="alternate" hreflang="${l}" href="${esc(origin + '/' + l + '/' + route)}">`).join('')}
 <link rel="alternate" hreflang="x-default" href="${esc(origin + '/zh/' + route)}">
 <meta property="og:type" content="${kind === 'user' ? 'profile' : 'article'}"><meta property="og:site_name" content="OwQ"><meta property="og:locale" content="${en ? 'en_US' : 'zh_CN'}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${esc(title)}">
 <meta name="twitter:image" content="${esc(url)}.png"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}">
 <meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(url)}.png"><meta name="twitter:card" content="summary_large_image">
 <script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>`
    const html = (await shell())
      .replace('lang="zh-CN"', 'lang="' + lang + '"')
      .replace(defaults, () => meta)
      .replace(
        '<div id="root"></div>',
        () =>
          `<div id="root"><noscript><main><h1>${esc(page.title)}</h1><p>${esc(page.body)}</p>${page.links.map(([path, text]) => `<p><a href="/${lang}/${path}">${esc(text)}</a></p>`).join('')}</main></noscript></div>`,
      )
    res.set({ 'Cache-Control': cache, 'Content-Language': lang }).send(html)
  })
}
// The built index.html carries default tags between these markers; server pages replace them.
const defaults = /<!--seo-->[\s\S]*?<!--\/seo-->|<title>.*?<\/title>/
// Cache only immutable build markup, never rendered HTML or in-flight I/O.
let builtShell
async function shell() {
  const deploy = platform?.deploy
  if (deploy && builtShell?.deploy === deploy) return builtShell.html
  const html = await asset('index.html')
  if (deploy && html) builtShell = { deploy, html }
  return html
}
let siteCard
function head({ title, description, url, image, type, locale, structured }) {
  return `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(url)}">
 <meta property="og:type" content="${type}"><meta property="og:site_name" content="OwQ"><meta property="og:locale" content="${locale}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
 <meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}">
 <script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>`
}
