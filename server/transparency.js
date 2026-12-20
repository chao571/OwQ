// Transparency center: site-wide numbers and the admin log, the reputation board, and the
// review queue where high-reputation members vote on downvoted content in one place.
import { z } from 'zod'
import { one, all, person, votesFor } from './store.js'
import { check } from './common.js'
import { HIGH } from './credits.js'
import { isAdmin } from './admin.js'
import { directionFor } from './reactions.js'

// Only moderation of content and credit is public. Account security, private messages and
// reports about people stay in the admin panel.
const publicActions = [
  'takedown',
  'restore',
  'delete',
  'refund',
  'credits',
  'clear',
  'quality',
  'penalize',
  'dismiss',
  'redact',
  'uphold',
  'ban',
  'unban',
]
const reviewer = (u) =>
  !!u && (isAdmin(u) || (one('select reputation from users where id=?', u)?.reputation ?? 0) >= HIGH)

function excerpt(post, event) {
  const c = event
    ? one('select body,user from events where id=? and post=?', event, post)
    : one('select title,body,owner user from posts where id=?', post)
  const title = one('select title from posts where id=?', post)?.title || ''
  return {
    title,
    body: (c?.body || '').replace(/\s+/g, ' ').slice(0, 280),
    author: c?.user ? person(c.user) : null,
    mine: c?.user,
  }
}

export function transparencyRoutes(app) {
  app.get('/api/transparency', (req, res) => {
    const u = req.uid
    const { tab, offset } = z
      .object({
        tab: z.enum(['stats', 'board', 'review']).default('stats'),
        offset: z.coerce.number().int().min(0).max(100000).default(0),
      })
      .parse(req.query)
    const canReview = reviewer(u)
    if (tab === 'stats') {
      const stats = one(
        `with real_pools as (select b.* from pools b join posts p on p.id=b.post where p.example=0),
 real_awards as (select j.* from journal j join posts p on p.id=j.post where p.example=0 and j.reason in ('earned','split','helpful'))
 select (select coalesce(sum(amount),0) from real_pools) bounty,
 (select coalesce(sum(amount),0) from real_pools where state in ('open','notice')) open,
 (select coalesce(sum(delta),0) from real_awards) paid,
 (select count(*) from real_pools where state='settled' and winner is not null) accepted,
 (select count(*) from real_awards where reason='helpful') helpful,
 (select count(*) from real_pools where state='settled' and winner is null) split,
 (select count(*) from real_pools where state='returned') returned,
 (select count(*) from reports where status='malicious') spam,
 (select count(*) from reports where status in ('credit_review','proposed')) waiting,
 (select count(*) from users where is_example=0 and banned=0) users,
 (select count(*) from users where is_example=0 and banned=0 and reputation>=?) high,
 (select count(*) from posts where hidden=0 and example=0) posts,
 (select count(*) from events e join posts p on p.id=e.post where p.example=0 and e.kind='submit' and e.redacted=0) works`,
        HIGH,
      )
      const marks = publicActions.map(() => '?').join(',')
      const rows = all(
        `select l.id,l.action,l.target,l.created from admin_log l
 where l.action in (${marks}) order by l.id desc limit 7`,
        ...publicActions,
      )
      // Only the latest few actions are shown.
      const log = rows.map((l) => {
        let post = l.target.match(/^(\d+)(?:\/\d+)?$/)?.[1]
        const report = l.target.match(/^report (\d+)$/)?.[1]
        if (report) post = one('select post from reports where id=?', report)?.post
        const shown = post && one('select 1 from posts where id=? and hidden=0', post)
        return { id: l.id, action: l.action, created: l.created, post: shown ? +post : null }
      })
      return res.json({ tab, canReview, stats, log, more: false })
    }
    if (tab === 'board') {
      const rows = all(
        `select u.id,u.reputation,(select count(*) from pools b join events e on e.id=b.winner
 where b.state='settled' and e.user=u.id) accepted from users u
 where u.is_example=0 and u.banned=0 and u.admin=0 and u.reputation>=? order by u.reputation desc,u.id limit 21 offset ?`,
        HIGH,
        offset,
      )
      return res.json({
        tab,
        canReview,
        high: HIGH / 10,
        people: rows.slice(0, 20).map((r, i) => ({
          rank: offset + i + 1,
          user: person(r.id),
          reputation: r.reputation / 10,
          accepted: r.accepted,
        })),
        more: rows.length > 20,
      })
    }
    check(canReview, '声誉 ' + HIGH / 10 + ' 以上才能处理待审内容 / High reputation only', 403)
    const admin = isAdmin(u)
    // Downvoted by a high-reputation member but not yet enough to hide, and not under review.
    const voted = all(
      `select v.post,v.event,count(*) filter (where v.direction=-1 and v.valid) down,
 count(*) filter (where v.direction=1) up,max(v.created) at from votes v join posts p on p.id=v.post
 left join events e on e.id=v.event
 where p.hidden=0 and p.state<>'cancelled' and (v.event=0 or (e.redacted=0 and e.kind='submit'))
 and not exists(select 1 from reports r where r.post=v.post and r.event=v.event
  and r.status in ('credit_review','proposed','malicious','cleared','quality'))
 and not exists(select 1 from pools b where b.winner=v.event and v.event>0 and b.state='settled')
 group by v.post,v.event having down>0 order by at desc limit 50`,
    ).map((r) => {
      const c = excerpt(r.post, r.event)
      const votes = votesFor(r.post, r.event, u)
      return {
        post: r.post,
        event: r.event,
        title: c.title,
        body: c.body,
        author: c.author,
        own: c.mine === u,
        down: r.down,
        up: r.up,
        mine: votes.reaction ? directionFor(votes.reaction) : 0,
        // Reuse a symbol already on the item, since each direction allows only two kinds.
        keep: votes.counts.find((c) => directionFor(c.symbol) === 1)?.symbol || '👍',
        spam: votes.counts.find((c) => directionFor(c.symbol) === -1)?.symbol || '👎',
      }
    })
    const waiting = all(
      `select r.id,r.post,r.event,r.status,r.reason,r.created from reports r
 where r.status in ('credit_review','proposed') order by r.id limit 50`,
    ).map((r) => {
      const c = excerpt(r.post, r.event)
      const v = votesFor(r.post, r.event, 0)
      return {
        id: r.id,
        post: r.post,
        event: r.event,
        title: c.title,
        body: c.body,
        author: c.author,
        // Disputed content (liked and downvoted) stays up; the rest was hidden automatically.
        disputed: r.event
          ? !one('select redacted from events where id=?', r.event)?.redacted
          : !one('select hidden from posts where id=?', r.post)?.hidden,
        down: v.validDown,
        up: v.up,
        created: r.created,
      }
    })
    res.json({ tab, canReview, admin, voted, waiting })
  })
}
