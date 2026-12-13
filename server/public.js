import { linksOf, pullSnapshot, summaries } from './store.js'
import { z } from 'zod'
import { usage } from './models.js'
import { search, sourcesFor } from './discovery.js'
import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { one, all, person, visible } from './store.js'
import { env, check, sandbox, payEnabled, hash } from './common.js'

let version = 0,
  loading,
  latest,
  expires = 0
export function invalidateFunds() {
  expires = 0
  version++
  loading = null
}
async function ledger() {
  if (!payEnabled) return null
  if (Date.now() < expires) return latest
  if (!loading) {
    const current = version
    loading = fetchLedger(current).finally(() => {
      if (current === version) loading = null
    })
  }
  return loading
}
async function fetchLedger(current) {
  const orders = all(
    'select orderId from posts p where p.hidden=0 and p.private=0 and payMode=?',
    env.PAY_MODE,
  )
  const map = new Map()
  try {
    for (let i = 0; i < orders.length; i += 500) {
      const ids = orders.slice(i, i + 500).map((o) => o.orderId)
      const r = await fetch((env.PAY_URL || 'http://127.0.0.1:3901') + '/internal/statuses', {
        method: 'POST',
        headers: {
          'X-OwQ-Mode': env.PAY_MODE,
          Authorization: 'Bearer ' + env.PAY_SECRET,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ ids }),
        signal: AbortSignal.timeout(3500),
        redirect: 'error',
      })
      if (!r.ok) throw Error()
      for (const o of await r.json()) map.set(o.id, o)
    }
    if (current !== version) return null
    expires = Date.now() + 15000
    latest = { map, asOf: Date.now() }
    return latest
  } catch {
    return null
  }
}
export async function community(id) {
  const snapshot = await ledger()
  const rows =
    snapshot &&
    all(
      'select id,orderId,price,owner from posts where hidden=0 and private=0 and payMode=?',
      env.PAY_MODE,
    )
  const orders = rows?.some(
    (o) => snapshot.map.has(o.orderId) && snapshot.map.get(o.orderId).cents !== o.price * 100,
  )
    ? null
    : (rows?.map((o) => ({ ...o, ...snapshot.map.get(o.orderId) })) ?? null)
  if (id) {
    const received = new Set(
      all(
        'select distinct p.orderId from awards a join posts p on p.id=a.post join events e on e.id=a.event where p.private=0 and p.hidden=0 and e.redacted=0 and e.user=?',
        id,
      ).map((r) => r.orderId),
    )
    const stat = one(
      `select count(distinct p.id) issued,count(distinct case when r.event is not null then p.id end) adopted,
 count(distinct case when p.accepted is not null then p.id end) assigned,
 count(distinct case when r.event is not null and not exists(select 1 from flags where event=e.id) then e.user end) collaborators
 from posts p left join events e on e.post=p.id and e.redacted=0 left join recognition r on e.id=r.event where p.private=0 and p.hidden=0 and p.owner=?`,
      id,
    )
    const work = one(
      `select count(distinct case when r.event is not null and f.reason is null then p.owner end) peers,
 count(distinct case when json_extract(e.pr,'$.state')='merged' and f.reason is null then json_extract(p.project,'$.id')||'#'||json_extract(e.pr,'$.number') end) merged
 from events e join posts p on p.id=e.post left join recognition r on r.event=e.id left join flags f on f.event=e.id
 where p.private=0 and p.hidden=0 and e.user=? and e.kind='submit' and e.redacted=0`,
      id,
    )
    return {
      ...stat,
      ...work,
      sent: orders?.filter((o) => o.owner === id && o.state === 'paid').length,
      received: orders?.filter((o) => received.has(o.orderId) && o.state === 'paid').length,
      resolved: orders?.filter((o) => o.owner === id && o.resolved).length,
    }
  }
  const stats = one(
    `select count(distinct p.id) posts,count(distinct e.user) people,count(distinct case when e.kind='submit' then e.id end) results,count(distinct r.event) accepted from posts p left join events e on e.post=p.id and e.redacted=0 left join recognition r on r.event=e.id where p.private=0 and p.hidden=0`,
  )
  const funds = orders && {
    funded: 0,
    held: 0,
    sending: 0,
    paid: 0,
    refunded: 0,
    disputes: 0,
    resolved: 0,
  }
  for (const o of orders || []) {
    if (o.state === 'paid') {
      funds.paid += o.cents - o.returned
      funds.refunded += o.returned
    } else if (['funded', 'held', 'sending', 'refunded'].includes(o.state)) funds[o.state] += o.cents
    if (o.disputed) funds.disputes++
    if (o.resolved) funds.resolved++
  }
  if (funds) for (const k of ['funded', 'held', 'sending', 'paid', 'refunded']) funds[k] /= 100
  return {
    ...stats,
    demo: env.DEMO === '1',
    fundsAsOf: funds ? snapshot.asOf : null,
    usage: usage(),
    funds,
    sandbox,
    decision: !!env.DECISION_KEY,
    ai: !!env.AI_KEY,
    limit: Number(env.AI_DAILY_LIMIT || 100),
    lowLimit: Number(env.DECISION_DAILY_LIMIT || 300),
    reviewed: one(
      'select count(*) n from reports t join posts p on t.post=p.id where private=0 and p.hidden=0 and reviewed is not null',
    ).n,
  }
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const origin = (env.PUBLIC_URL || env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)).replace(
  /\/$/,
  '',
)
check(/^https?:\/\//.test(origin) && new URL(origin).origin === origin, 'Set an absolute public origin')
const works = `select (select id from files where event=e.id and (thumb is not null or mime='image/webp')) preview,(select value from meta where key='art-'||e.id) art,e.id,e.post,e.user,e.body,e.knowledge,e.stage,e.created,e.parent,p.title,r.at recognized from events e join posts p on p.id=e.post left join recognition r on e.id=r.event where p.hidden=0 and p.private=0 and e.kind='submit' and e.redacted=0`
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
const offsetSchema = z.coerce.number().int().nonnegative().default(0)
export function publicPages(app) {
  app.get('/api/transparency', async (req, res) => res.json(await community()))
  app.get('/api/transparency/orders', async (req, res) => {
    const after = offsetSchema.parse(req.query.after)
    const snapshot = await ledger()
    check(snapshot, 'Ledger unavailable', 503)
    const rows = all(
      'select id,orderId,price from posts where hidden=0 and private=0 and payMode=? and id>? order by id limit 101',
      env.PAY_MODE,
      after,
    )
    const items = rows.slice(0, 100).map(({ id, orderId, price }) => {
      const item = snapshot.map.get(orderId)
      check(!item || item.cents === price * 100, 'Ledger mismatch', 503)
      return {
        post: id,
        cents: price * 100,
        state: item?.state ?? null,
        returnedCents:
          item?.state === 'refunded' ? item.cents : item?.state === 'paid' ? item.returned : 0,
        disputed: !!item?.disputed,
        resolved: !!item?.resolved,
      }
    })
    res.json({ sandbox, asOf: snapshot.asOf, items, next: rows.length > 100 ? items.at(-1).post : null })
  })
  app.get('/api/gallery', (req, res) => {
    const offset = z.coerce.number().int().min(0).max(100000).default(0).parse(req.query.offset)
    const filters = [],
      args = []
    if (req.query.tag) {
      filters.push("instr(','||fold(p.tags)||',',','||fold(?)||',')>0")
      args.push(
        z
          .string()
          .max(40)
          .regex(/^[^,，\x00]+$/)
          .parse(req.query.tag),
      )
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
      'select e.link,e.links,e.pr,p.owner,p.orderId,r.thanked,r.received,u.contact,u.links as profileLinks from events e join posts p on p.id=e.post join users u on u.id=e.user left join recognition r on r.event=e.id where e.id=?',
      item.id,
    )
    const share = item.recognized && !info.orderId
    res.json({
      request: summaries([visible(item.post, 0)], req.uid)[0],
      versions: info.pr
        ? all('select sha,state,ci,at from pr_history where event=? order by at desc limit 50', item.id)
        : [],
      ...item,
      links: linksOf(info),
      link: info.link,
      pr: pullSnapshot(info.pr),
      thanked: info.thanked,
      received: info.received,
      ...(share
        ? {
            tipLinks: JSON.parse(info.profileLinks),
            ...([info.owner, item.user].includes(req.uid) ? { contact: info.contact } : {}),
          }
        : {}),
      knowledge: JSON.parse(item.knowledge),
      sources: sourcesFor(item.id),
      derived: all(
        `select e.id,e.post,e.user,e.stage from sources s join events e on e.id=s.event join posts p on p.id=e.post where s.source=? and e.redacted=0 and p.private=0 and p.hidden=0 order by e.id desc limit 50`,
        item.id,
      ),
      files: all('select id,name,digest,bytes,mime from files where dm is null and event=?', item.id),
    })
  })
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
