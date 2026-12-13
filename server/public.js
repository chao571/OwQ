import { z } from 'zod'
import { sourcesFor } from './discovery.js'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { one, all, person } from './store.js'
import { env, check } from './common.js'

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const origin = (env.PUBLIC_URL || env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)).replace(
  /\/$/,
  '',
)
check(/^https?:\/\//.test(origin) && new URL(origin).origin === origin, 'Set an absolute public origin')
const works = `select e.id,e.post,e.user,e.body,e.knowledge,e.created,p.title from events e join posts p on p.id=e.post where p.hidden=0 and p.private=0 and e.kind='submit' and e.redacted=0`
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
const catalog = `select 'post/'||id url from posts where hidden=0 and private=0 union all select 'work/'||e.id from events e join posts p on p.id=e.post where p.hidden=0 and p.private=0 and e.redacted=0 and e.kind='submit' union all select 'user/'||id from (${publicUsers})`
const cache = 'public,max-age=0,must-revalidate'
const cards = new Map()
let template, assets
export function publicPages(app) {
  app.get('/robots.txt', (req, res) =>
    res.type('txt').send('User-agent: *\nDisallow: /api/\nSitemap: ' + origin + '/sitemap.xml'),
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
    res.send(
      '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:xhtml="http://www.w3.org/1999/xhtml">' +
        urls
          .flatMap((r) =>
            langs.map((lang) => {
              const link = (l) => esc(origin + '/' + l + '/' + r.url)
              return (
                '<url><loc>' +
                link(lang) +
                '</loc>' +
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
      description = page.body.slice(0, 170)
    if (image) {
      const key = url + '|' + page.title
      const etag = 'W/"' + Buffer.from(key).toString('base64url') + '"'
      res.type('png').set({ 'Cache-Control': cache, ETag: etag })
      if (req.get('if-none-match') === etag) return res.status(304).end()
      if (cards.has(key)) return res.send(cards.get(key))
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
      const heading = lines
        .map(
          (line, i) =>
            `<text x="68" y="${(lines.length === 1 ? 332 : 297) + i * 72}" font-size="51" font-weight="bold">${esc(line)}</text>`,
        )
        .join('')
      const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
        <rect width="1200" height="630" fill="#fafaf9"/>
        <g font-family="sans-serif" fill="#1c1c1e">
          <text x="1130" y="94" font-size="28" text-anchor="end" fill="#646467">${label[kind]} · #${raw}</text>
          ${heading}
          <path stroke="#dededc" d="M70 496H1130"/>
          <text x="70" y="563" font-size="27" fill="#646467">${en ? 'Open collaboration with AI' : '开放 AI 协作社区'}</text>
        </g>
      </svg>`
      assets ??= sharp('dist/mark.svg').resize(165).png().toBuffer()
      const png = await sharp(Buffer.from(svg))
        .composite([{ input: await assets, left: 66, top: 48 }])
        .png()
        .toBuffer()
      check(content(kind, Number(raw), en)?.title === page.title, 'Not found', 404)
      if (cards.size >= 64) cards.delete(cards.keys().next().value)
      cards.set(key, png)
      return res.send(png)
    }
    const sample = page.title + ' ' + page.body
    const sourceLang = /[\u4e00-\u9fff]/u.test(sample)
      ? 'zh'
      : /^[\x00-\x7F]+$/.test(sample)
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
    const html = (template ??= readFileSync('dist/index.html', 'utf8'))
      .replace('lang="zh-CN"', 'lang="' + lang + '"')
      .replace(/<title>.*?<\/title>/, () => meta)
      .replace(
        '<div id="root"></div>',
        () =>
          `<div id="root"><main><h1>${esc(page.title)}</h1><p>${esc(page.body)}</p>${page.links.map(([path, text]) => `<p><a href="/${lang}/${path}">${esc(text)}</a></p>`).join('')}</main></div>`,
      )
    res.set({ 'Cache-Control': cache, 'Content-Language': lang }).send(html)
  })
}
