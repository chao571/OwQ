import { pullSnapshot, summaries } from './store.js'
import { z } from 'zod'
import { search, sourcesFor } from './discovery.js'
import { readFile } from 'node:fs/promises'
import sharp from 'sharp'
import { one, all, person, visible } from './store.js'
import { env, check, hash } from './common.js'
import { resources } from './resources.js'
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const origin = (env.PUBLIC_URL || env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)).replace(
  /\/$/,
  '',
)
check(/^https?:\/\//.test(origin) && new URL(origin).origin === origin, 'Set an absolute public origin')
const works = `select (select id from files where event=e.id and (thumb is not null or (mime='image/webp' or (id>cast((select value from meta where key='images-original-v1') as integer) and mime in ('image/png','image/jpeg','image/gif') and digest is not null)))) preview,(select value from meta where key='art-'||e.id) art,e.id,e.post,e.user,e.body,e.method,e.knowledge,e.stage,e.created,e.parent,p.title,r.at recognized from events e join posts p on p.id=e.post left join recognition r on e.id=r.event where p.hidden=0 and p.private=0 and e.kind='submit' and e.redacted=0`
function content(kind, id, en) {
  if (kind === 'post') {
    const p = one('select * from posts where hidden=0 and id=? and private=0', id)
    if (p)
      return {
        title: p.title,
        body: p.body,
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
        title: person(e.user).name + ' · ' + e.title,
        body: [e.body, ...Object.values(JSON.parse(e.knowledge) || {}).flat()].join('\n'),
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
        body: en ? 'Public work and requests' : '公开成果与需求',
        type: 'ProfilePage',
        links,
      }
    }
  }
}
const publicUsers = `select owner id from posts where private=0 and hidden=0 union select e.user from events e join posts p on p.id=e.post where p.private=0 and p.hidden=0 and e.redacted=0 and e.kind='submit'`
const hasPublicActivity = (id) =>
  one('select 1 from posts where owner=? and private=0 and hidden=0 limit 1', id) ||
  one(
    "select 1 from events e join posts p on p.id=e.post where e.user=? and p.private=0 and p.hidden=0 and e.redacted=0 and e.kind='submit' limit 1",
    id,
  )
const catalog = `select 'post/'||id url,created at from posts where hidden=0 and private=0 union all select 'work/'||e.id,e.created from events e join posts p on p.id=e.post where p.hidden=0 and p.private=0 and e.redacted=0 and e.kind='submit' union all select 'user/'||id,null from (${publicUsers})`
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
  title: 'OwQ · 开放协作社区',
  description:
    'OwQ 是开放的 AI 协作社区：发布需求并悬赏信用分，大家提交成果、评审投票，采纳后自动结算。',
}
const landing = {
  '': { ...site, list: 'posts' },
  explore: {
    title: '探索协作需求 · OwQ',
    description: '浏览 OwQ 上公开的协作需求，按最新、悬赏和互动排序，找到可以认领和完成的任务。',
    list: 'posts',
  },
  gallery: {
    title: '成果展厅 · OwQ',
    description: '社区成员为公开需求提交的成果、作品和解决方案，附原始需求与来源。',
    list: 'works',
  },
  recent: {
    title: '许愿 · OwQ',
    description: '大家正在悬赏的愿望和想要的工具，按悬赏高低排列，欢迎认领实现。',
    list: 'wishes',
  },
  help: {
    title: '协作与信用规则 · OwQ',
    description: '信用分如何发放、冻结和结算，评审投票、背书、认领、取消、举报与申诉的规则。',
  },
}
const aliases = { about: 'help', transparency: 'help' }
const cache = 'public,max-age=0,must-revalidate'
const cards = new Map()
let assets
const offsetSchema = z.coerce.number().int().nonnegative().default(0)
export function publicPages(app) {
  app.get('/api/gallery', (req, res) => {
    const offset = z.coerce.number().int().min(0).max(100000).default(0).parse(req.query.offset)
    const filters = [],
      args = []
    if (req.query.model) {
      filters.push(
        "exists(select 1 from json_each(e.knowledge,'$.models') m where fold(m.value)=fold(?))",
      )
      args.push(z.string().trim().min(1).max(40).parse(req.query.model))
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
    const pages = Math.ceil(one('select count(*) n from (' + catalog + ')').n / size)
    res.type('xml').set('Cache-Control', cache)
    if (pages > 1 && req.query.page === undefined)
      return res.send(
        '<sitemapindex xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          Array.from(
            { length: pages },
            (_, i) =>
              '<sitemap><loc>' + esc(origin + '/sitemap.xml?page=' + (i + 1)) + '</loc></sitemap>',
          ).join('') +
          '</sitemapindex>',
      )
    const page = z.coerce.number().int().positive().default(1).parse(req.query.page)
    check(page <= Math.max(1, pages), 'Not found', 404)
    const urls = all(catalog + ' order by url limit ? offset ?', size, (page - 1) * size)
    const langs = ['zh', 'en']
    const lastmod = (at) =>
      at ? '<lastmod>' + new Date(at).toISOString().slice(0, 10) + '</lastmod>' : ''
    res.send(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
        (page === 1
          ? Object.keys(landing)
              .map((path) => '<url><loc>' + esc(origin + '/' + path) + '</loc></url>')
              .join('')
          : '') +
        urls
          .flatMap((r) =>
            langs.map((lang) => {
              const link = (l) => esc(origin + '/' + l + '/' + r.url)
              return (
                '<url><loc>' +
                link(lang) +
                '</loc>' +
                lastmod(r.at) +
                langs
                  .map(
                    (l) => '<xhtml:link rel="alternate" hreflang="' + l + '" href="' + link(l) + '"/>',
                  )
                  .join('') +
                '</url>'
              )
            }),
          )
          .join('') +
        '</urlset>',
    )
  })
  app.get('/og.png', async (req, res) => {
    siteCard ??= drawCard(['OwQ'], '开放协作社区', '发布需求 · 提交成果 · 评审结算')
    res
      .type('png')
      .set('Cache-Control', 'public,max-age=86400')
      .send(await siteCard)
  })
  app.get(/^\/(explore|gallery|recent|help|about|transparency)?\/?$/, async (req, res, next) => {
    const path = req.params[0] || ''
    const key = aliases[path] ?? path
    const page = landing[key]
    if (!page) return next()
    const url = origin + '/' + key
    const items =
      page.list === 'posts'
        ? all('select id,title from posts where hidden=0 and private=0 order by id desc limit 30').map(
            (p) => ['post/' + p.id, p.title],
          )
        : page.list === 'works'
          ? all(works + ' order by e.id desc limit 30').map((e) => [
              'work/' + e.id,
              e.title + ' · ' + plain(e.body, 60),
            ])
          : page.list === 'wishes'
            ? all(
                `select p.id,p.title from posts p join pools b on b.post=p.id where p.private=0 and p.hidden=0 and p.state='open' and b.state='open' and b.amount>0 group by p.id order by max(b.amount) desc,p.id desc limit 30`,
              ).map((p) => ['post/' + p.id, p.title])
            : []
    const structured = key
      ? {
          '@context': 'https://schema.org',
          '@type': page.list ? 'CollectionPage' : 'WebPage',
          name: page.title,
          description: page.description,
          url,
          inLanguage: 'zh-CN',
          isPartOf: { '@type': 'WebSite', name: 'OwQ', url: origin + '/' },
        }
      : {
          '@context': 'https://schema.org',
          '@graph': [
            {
              '@type': 'WebSite',
              name: 'OwQ',
              alternateName: '开放协作社区',
              url: origin + '/',
              inLanguage: 'zh-CN',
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
    const meta = head({
      title: page.title,
      description: page.description,
      url: key ? url : origin + '/',
      image: origin + '/og.png',
      type: 'website',
      locale: 'zh_CN',
      structured,
    })
    const body = `<div id="root"><main><h1>${esc(page.title.replace(/ · OwQ$/, ''))}</h1><p>${esc(page.description)}</p>${items.map(([path, text]) => `<p><a href="/zh/${path}">${esc(text)}</a></p>`).join('')}</main></div>`
    const html = (await shell())
      .replace(defaults, () => meta)
      .replace('<div id="root"></div>', () => body)
    res.set({ 'Cache-Control': cache, 'Content-Language': 'zh' }).send(html)
  })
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
        : { post: '协作需求', work: '社区成果', user: '创作者' }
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
          `<div id="root"><main><h1>${esc(page.title)}</h1><p>${esc(page.body)}</p>${page.links.map(([path, text]) => `<p><a href="/${lang}/${path}">${esc(text)}</a></p>`).join('')}</main></div>`,
      )
    res.set({ 'Cache-Control': cache, 'Content-Language': lang }).send(html)
  })
}
// The built index.html carries default tags between these markers; server pages replace them.
const defaults = /<!--seo-->[\s\S]*?<!--\/seo-->|<title>.*?<\/title>/
const shell = () => readFile('dist/index.html', 'utf8')
let siteCard
function head({ title, description, url, image, type, locale, structured }) {
  return `<title>${esc(title)}</title><meta name="description" content="${esc(description)}"><link rel="canonical" href="${esc(url)}">
 <meta property="og:type" content="${type}"><meta property="og:site_name" content="OwQ"><meta property="og:locale" content="${locale}"><meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(image)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
 <meta name="twitter:card" content="summary_large_image"><meta name="twitter:title" content="${esc(title)}"><meta name="twitter:description" content="${esc(description)}"><meta name="twitter:image" content="${esc(image)}">
 <script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>`
}
async function drawCard(lines, label, footer) {
  const heading = lines
    .map(
      (line, i) =>
        `<text x="68" y="${(lines.length === 1 ? 332 : 297) + i * 72}" font-size="51" font-weight="bold">${esc(line)}</text>`,
    )
    .join('')
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <rect width="1200" height="630" fill="#fafaf9"/>
    <g font-family="sans-serif" fill="#1c1c1e">
      <text x="1130" y="94" font-size="28" text-anchor="end" fill="#646467">${esc(label)}</text>
      ${heading}
      <path stroke="#dededc" d="M70 496H1130"/>
      <text x="70" y="563" font-size="27" fill="#646467">${esc(footer)}</text>
    </g>
  </svg>`
  assets ??= sharp('dist/mark.svg').resize(165).png().toBuffer()
  return sharp(Buffer.from(svg))
    .composite([{ input: await assets, left: 66, top: 48 }])
    .png()
    .toBuffer()
}
