import { readFileSync } from 'node:fs'
import sharp from 'sharp'
import { one, all, person } from './store.js'
import { env, check, sandbox } from './common.js'

let latest,
  expires = 0
export function invalidateFunds() {
  expires = 0
}
async function ledger() {
  if (Date.now() < expires) return latest
  const orders = all(
    'select orderId,price,owner,e.user from posts p left join events e on e.id=p.accepted where p.private=0 and payMode=?',
    env.PAY_MODE,
  )
  const map = new Map()
  try {
    for (let i = 0; i < orders.length; i += 500) {
      const ids = orders.slice(i, i + 500).map((o) => o.orderId)
      const r = await fetch((env.PAY_URL || 'http://127.0.0.1:3901') + '/internal/statuses', {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + env.PAY_SECRET, 'Content-Type': 'application/json' },
        body: JSON.stringify({ ids }),
        signal: AbortSignal.timeout(3500),
        redirect: 'error',
      })
      if (!r.ok) throw Error()
      for (const o of await r.json()) map.set(o.id, o)
    }
    latest = orders.map((o) => ({ ...o, ...map.get(o.orderId) }))
    expires = Date.now() + 15000
    return latest
  } catch {
    return null
  }
}
export async function community(id) {
  const orders = await ledger()
  if (id) {
    const stat = one(
      `select count(distinct p.id) issued,count(distinct case when r.event is not null then p.id end) adopted,
 count(distinct case when p.accepted is not null then p.id end) assigned
 from posts p left join events e on e.post=p.id and e.redacted=0 left join recognition r on e.id=r.event where p.private=0 and p.owner=?`,
      id,
    )
    const work = one(
      `select count(distinct case when r.event is not null and f.reason is null then p.owner end) peers,
 count(distinct case when json_extract(e.pr,'$.state')='merged' then p.repo||'#'||json_extract(e.pr,'$.number') end) merged
 from events e join posts p on p.id=e.post left join recognition r on r.event=e.id left join flags f on f.event=e.id
 where p.private=0 and e.user=? and e.kind='submit' and e.redacted=0`,
      id,
    )
    return {
      ...stat,
      ...work,
      sent: orders?.filter((o) => o.owner === id && o.state === 'paid').length,
      received: orders?.filter((o) => o.user === id && o.state === 'paid').length,
      resolved: orders?.filter((o) => o.owner === id && o.resolved).length,
    }
  }
  const stats = one(
    `select count(distinct p.id) posts,count(distinct e.user) people,count(distinct case when e.kind='submit' then e.id end) results,count(distinct r.event) accepted from posts p left join events e on e.post=p.id and e.redacted=0 left join recognition r on r.event=e.id where p.private=0`,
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
    if (['funded', 'held', 'sending', 'paid', 'refunded'].includes(o.state)) funds[o.state] += o.price
    if (o.disputed) funds.disputes++
    if (o.resolved) funds.resolved++
  }
  return {
    ...stats,
    funds,
    sandbox,
    decision: !!env.DECISION_KEY,
    ai: !!env.AI_KEY,
    limit: Number(env.AI_DAILY_LIMIT || 100),
    lowLimit: Number(env.DECISION_DAILY_LIMIT || 300),
    reviewed: one(
      'select count(*) n from reports t join posts p on t.post=p.id where private=0 and reviewed is not null',
    ).n,
  }
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => '&#' + c.charCodeAt(0) + ';')
const origin = env.PUBLIC_URL || env.ORIGIN || 'http://localhost:' + (env.PORT || 3000)
const works = `select (select id from files where event=e.id and thumb is not null) preview,(select value from meta where key='art-'||e.id) art,e.id,e.post,e.user,e.body,e.stage,e.created,e.parent,p.title,r.at recognized from events e join posts p on p.id=e.post left join recognition r on e.id=r.event where p.hidden=0 and p.private=0 and e.kind='submit' and e.redacted=0`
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
        body: e.body,
        author: person(e.user).name,
        at: e.created,
        type: 'CreativeWork',
        links: [
          ['post/' + e.post, e.title],
          ['user/' + e.user, person(e.user).name],
        ],
      }
  }
  if (kind === 'user') {
    const user = person(id)
    if (user) {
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
// Reuse only the static backdrop. Visibility checks and titles stay per request.
let cardBackdrop
async function shareBackdrop() {
  if (cardBackdrop) return cardBackdrop
  const [mark, dawn, lake] = await Promise.all([
    sharp('dist/mark.svg').resize(130).png().toBuffer(),
    sharp('dist/dawn.svg').resize(230).png().toBuffer(),
    sharp('dist/lake.webp').resize(1200, 415, { fit: 'fill' }).png().toBuffer(),
  ])
  const mist = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630">
    <linearGradient id="mist" x2="0" y2="1">
      <stop offset=".43" stop-color="#fbf9f6"/>
      <stop offset=".74" stop-color="#fbf9f6" stop-opacity="0"/>
    </linearGradient>
    <rect width="1200" height="630" fill="url(#mist)"/>
  </svg>`)
  cardBackdrop = await sharp({
    create: { width: 1200, height: 630, channels: 3, background: '#fbf9f6' },
  })
    .composite([
      { input: lake, left: 0, top: 215 },
      { input: mist },
      { input: mark, left: 68, top: 46 },
      { input: dawn, left: 909, top: 45 },
    ])
    .png()
    .toBuffer()
  return cardBackdrop
}

export function publicPages(app) {
  app.get('/api/transparency', async (req, res) => res.json(await community()))
  app.get('/api/preview/:id', (req, res) => {
    const f = one(
      'select thumb from files f join events e on f.event=e.id join posts p on p.id=f.post where f.id=? and e.redacted=0 and p.private=0 and p.hidden=0',
      req.params.id,
    )
    check(f?.thumb, 'Not found', 404)
    res.type('webp').end(f.thumb)
  })
  app.get('/api/gallery', (req, res) => {
    const offset = Math.max(0, parseInt(req.query.offset) || 0)
    const rows = all(
      works + ' order by (r.event is not null) desc,e.created desc limit 13 offset ?',
      offset,
    )
    res.json({
      items: rows.slice(0, 12).map((e) => ({ ...e, user: person(e.user) })),
      more: rows.length > 12,
    })
  })
  app.get('/api/work/:id', (req, res) => {
    const item = one(works + ' and e.id=?', req.params.id)
    check(item, 'Not found', 404)
    res.json(item)
  })
  app.get('/robots.txt', (req, res) =>
    res.type('txt').send('User-agent: *\nDisallow: /api/\nSitemap: ' + origin + '/sitemap.xml'),
  )
  app.get('/sitemap.xml', (req, res) => {
    const urls = all(
      `select 'post/'||id url from posts where hidden=0 and private=0 union all select 'work/'||e.id from events e join posts p on p.id=e.post where p.hidden=0 and p.private=0 and e.redacted=0 and e.kind='submit' union all select 'user/'||id from users where password is not null or id in (select user from events e join posts p on p.id=e.post where p.private=0 and e.redacted=0) limit 25000`,
    )
    res
      .type('xml')
      .send(
        '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">' +
          urls
            .flatMap((r) =>
              ['zh', 'en'].map(
                (lang) => '<url><loc>' + esc(origin + '/' + lang + '/' + r.url) + '</loc></url>',
              ),
            )
            .join('') +
          '</urlset>',
      )
  })
  app.get('/:lang/:kind/:id', async (req, res, next) => {
    const { lang, kind } = req.params
    if (!['en', 'zh'].includes(lang) || !['post', 'work', 'user'].includes(kind)) return next()
    const image = req.params.id.endsWith('.png')
    const raw = req.params.id.replace(/\.png$/, '')
    if (!/^[1-9]\d{0,14}$/.test(raw)) return res.sendStatus(404)
    const en = lang === 'en',
      page = content(kind, Number(raw), en)
    check(page, 'Not found', 404)
    const route = kind + '/' + raw,
      url = origin + '/' + lang + '/' + route
    const title = page.title + ' · OwQ',
      description = page.body.slice(0, 170)
    if (image) {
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
      const svg =
        '<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630"><g font-family="serif" fill="#24201b"><text x="70" y="182" font-family="sans-serif" font-size="28" fill="#a33a25">' +
        label[kind] +
        '  #' +
        raw +
        '</text>' +
        lines
          .map(
            (line, i) =>
              '<text x="72" y="' + (266 + i * 70) + '" font-size="51">' + esc(line) + '</text>',
          )
          .join('') +
        '</g></svg>'
      return res
        .type('png')
        .set('Cache-Control', 'public,max-age=600')
        .send(
          await sharp(await shareBackdrop())
            .composite([{ input: Buffer.from(svg) }])
            .png()
            .toBuffer(),
        )
    }
    const structured = {
      '@context': 'https://schema.org',
      '@type': page.type,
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
 <meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(description)}"><meta property="og:url" content="${esc(url)}"><meta property="og:image" content="${esc(url)}.png"><meta name="twitter:card" content="summary_large_image">
 <script type="application/ld+json">${JSON.stringify(structured).replaceAll('<', '\\u003c')}</script>`
    const html = readFileSync('dist/index.html', 'utf8')
      .replace('lang="zh-CN"', 'lang="' + lang + '"')
      .replace(/<title>.*?<\/title>/, () => meta)
      .replace(
        '<div id="root"></div>',
        () =>
          `<div id="root"><main><h1>${esc(page.title)}</h1><p>${esc(page.body)}</p>${page.links.map(([path, text]) => `<p><a href="/${lang}/${path}">${esc(text)}</a></p>`).join('')}</main></div>`,
      )
    res.send(html)
  })
}
