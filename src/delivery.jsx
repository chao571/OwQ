import { Editor } from './editor'
import { Discussion } from './forum'
import { Fluid } from './fluid'
import { selectAdjacent } from './motion'
import { Reactions } from './reactions'
import { playCardExpand } from './transition'
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import { GitPullRequest, RefreshCw, Link2, Clock3, HandHelping } from 'lucide-react'
import { useApp, api, When } from './common'
import { CopyText } from './text'
export function Pull({ p, e, act }) {
  const { t, run, auth } = useApp()
  const pr = e.pr
  const url = 'https://github.com/' + p.repo + '/pull/' + pr.number
  return (
    <section className="pull flow compact">
      <div className="row">
        <GitPullRequest size={16} />
        <a target="_blank" rel="noreferrer" href={url}>
          #{pr.number} {pr.title}
        </a>
        <b className={'end pr-state ' + pr.state}>{pr.state}</b>
      </div>
      <div className="wrap">
        <code>
          {pr.head?.ref} · {pr.sha.slice(0, 7)}
        </code>
        {pr.changed_files != null && (
          <>
            <span>
              {pr.changed_files} {t('个文件', 'files')}
            </span>{' '}
            <b className="ok">+{pr.additions}</b> <b className="danger">−{pr.deletions}</b>
          </>
        )}
        <a className="link end" href={url + '/files'} target="_blank" rel="noreferrer">
          Files / Diff ↗
        </a>
      </div>
      <div className="wrap">
        <span className={'signal ' + pr.ci} /> {pr.check?.name || 'Checks'} · {pr.ci}
        <When at={pr.at} />
        {!p.project?.demo && (
          <button className="link end" onClick={() => auth() && run(() => act('sync', { id: e.id }))}>
            <RefreshCw size={14} />
            {t('同步', 'Sync')}
          </button>
        )}
        {p.project?.demo && <small>{t('演示快照', 'Demo snapshot')}</small>}
      </div>
      {e.versions?.length > 1 && (
        <details>
          <summary>{t('变更历史', 'History')}</summary>
          {e.versions.map((v) => (
            <p key={v.at}>
              {v.sha.slice(0, 7)} · {v.state} · {v.ci} · <When at={v.at} />
            </p>
          ))}
        </details>
      )}
    </section>
  )
}
import { Confirm, Person, MessageLink, Save, State, Reward } from './common'
import { LinkCard } from './link-card'
import { Translation } from './translation'
import { driveShare } from '../shared/share.js'
import { Markdown } from './text'
import { Picture } from './files'
import { useScreenshots } from './links'
import { Report, ModelTags } from './community'
import { freshKey } from './session'

function Compose({ onSent, p, act, sub, target, select, active, selected }) {
  const { run, auth, t, home, go } = useApp(),
    [text, set] = useState(''),
    [models, setModels] = useState([]),
    [links, update] = useState([]),
    [pr, number] = useState(''),
    [stage, phase] = useState('solution')

  const quote = !sub && p.events.find((e) => e.id === target && !e.redacted)
  const separator = /\n\n## (?:做法与思路|Approach)\n/
  const match = sub && text.match(separator)
  const body = match ? text.slice(0, match.index) : text
  const method = match ? text.slice(match.index + match[0].length).trimStart() : ''
  const shots = useScreenshots(),
    [prs, list] = useState([])
  const b =
    p.pools.find((b) => b.state === 'open' && b.parent === target) ||
    p.pools.find((b) => b.state === 'open' && !b.parent)
  const kind = sub ? 'submit' : 'comment'
  function submit(event) {
    event.preventDefault()
    if (!auth()) return
    run(
      async () => {
        const info = sub
          ? {
              knowledge: models.length ? { models } : undefined,
              method,
              parent: target,
              pr: pr ? +pr : undefined,
              stage,
            }
          : { replyTo: target }
        const result = await act(kind, { body, links, ...info }, shots.files, freshKey())
        set('')
        onSent(result.id)
        update([])
        setModels([])
        phase('solution')
        number('')
        shots.clear()
        select(null)
        if (sub && selected) go('post/' + p.id + '?event=' + result.id)
      },
      sub ? t('已提交成果', 'Submitted') : t('已发送', 'Sent'),
    )
  }
  return (
    <Fluid
      as="form"
      effect="static"
      hidden={!active}
      onSubmit={submit}
      className="panel note-card"
      id={kind}
      onPasteCapture={(e) => {
        shots.handlers.onPaste(e)
        if (e.defaultPrevented) e.stopPropagation()
      }}
      onDragOver={shots.handlers.onDragOver}
      onDropCapture={(e) => {
        if (e.dataTransfer.files.length) {
          e.stopPropagation()
          shots.handlers.onDrop(e)
        }
      }}
    >
      {target && (
        <button type="button" className="link" onClick={() => select(null)}>
          {sub
            ? t('接着完善', 'Improve') + ' #' + target
            : t('回复', 'Reply') +
              ' ' +
              (quote ? quote.user.name + ' · ' + quote.body.slice(0, 90) : '#' + target)}{' '}
          ×
        </button>
      )}
      {active && (
        <Editor
          local={!!p.private}
          files={shots.files}
          links={links}
          models={models}
          onShare={links.length < 8 ? (_, item) => update([...links, item]) : undefined}
          value={text}
          change={set}
          reply={!sub}
          limit={sub ? 16020 : 12000}
          send={() => document.querySelector('#' + kind + ' .primary:not(:disabled)')?.click()}
          placeholder={
            sub ? t('写下做法和结果…', 'Describe your work…') : t('提问、追问或回复', 'Ask or reply')
          }
        />
      )}
      {sub && (
        <details className="model-picker">
          <summary>
            {t('使用的 AI 模型', 'AI models used')}{' '}
            <small>
              {models.length ? models.join(' · ') : t('选填，可多选', 'Optional, select multiple')}
            </small>
          </summary>
          <div className="model-tags">
            {home.modelChoices?.map((model) => (
              <button
                key={model}
                type="button"
                aria-pressed={models.includes(model)}
                onClick={() =>
                  setModels((prev) =>
                    prev.includes(model) ? prev.filter((m) => m !== model) : [...prev, model],
                  )
                }
              >
                {model}
              </button>
            ))}
          </div>
        </details>
      )}
      {sub && p.repo && !p.project?.demo && home.me?.login && (
        <div className="wrap">
          <button
            type="button"
            className="link"
            onClick={() => run(async () => list((await api('posts/' + p.id + '/my-prs')).items))}
          >
            {t('我的 PR', 'My PRs')}
          </button>
          {prs.map((x) => (
            <button key={x.number} type="button" onClick={() => number(x.number)}>
              #{x.number} {x.title}
            </button>
          ))}
          <input
            type="number"
            min="1"
            placeholder="PR #"
            value={pr}
            onChange={(e) => number(e.target.value)}
          />
        </div>
      )}

      {links.map((row, i) => (
        <div key={i}>
          {row.url && <LinkCard item={row} local />}
          <div className="link-line">
            {['url', 'note', 'access_code'].map((field, j) => (
              <input
                key={field}
                onPaste={(e) => {
                  const item = !j && driveShare(e.clipboardData.getData('text/plain'))
                  if (item) {
                    e.preventDefault()
                    update(links.map((x, k) => (i === k ? item : x)))
                  }
                }}
                required={!j}
                type={j ? 'text' : 'url'}
                placeholder={
                  ['https://…', t('说明', 'Note'), t('提取码（公开给读者）', 'Code visible to readers')][
                    j
                  ]
                }
                maxLength={[2048, 160, 80][j]}
                value={row[field] || ''}
                onChange={(e) =>
                  update(links.map((x, k) => (k === i ? { ...x, [field]: e.target.value } : x)))
                }
              />
            ))}
            <button
              type="button"
              aria-label={t('移除外链', 'Remove link')}
              onClick={() => update(links.filter((_, k) => k !== i))}
            >
              ×
            </button>
          </div>
        </div>
      ))}
      {shots.list}
      {(body.length > 12000 || method.length > 4000) && (
        <small>{t('正文限 12000 字，思路限 4000 字', 'Body limit 12000, method limit 4000')}</small>
      )}
      <div className="wrap note-tools">
        {shots.picker}
        <button
          type="button"
          title={t('添加外链', 'Add link')}
          disabled={links.length >= 8}
          onClick={() => update([...links, { url: '' }])}
        >
          <Link2 size={18} />
        </button>
        {sub && (
          <>
            <select
              aria-label={t('成果类型', 'Type')}
              value={stage}
              onChange={(e) => phase(e.target.value)}
            >
              <option value="solution">{t('完整方案', 'Solution')}</option>
              <option value="step">{t('阶段成果', 'Step')}</option>
            </select>
            <small className="bounty-note">
              {b ? b.amount + t(' 分', ' credits') : t('请选择接力成果', 'Choose a funded parent')}
              {target ? ' · ' + t('原作者分成 ', 'Source share ') + home.rules.parentShare + '%' : ''}
            </small>
          </>
        )}
        <Fluid
          className="primary end small"
          disabled={!body.trim() || body.length > 12000 || method.length > 4000 || (sub && !b)}
        >
          {sub ? t('确认提交', 'Submit') : t('发送', 'Send')}
        </Fluid>
      </div>
    </Fluid>
  )
}
function Relay({ e, act }) {
  const { home, run, t } = useApp(),
    [amount, set] = useState(home.rules.minimum),
    key = useRef(freshKey())
  return (
    <details>
      <summary>{t('接着完善（追加信用分）', 'Add relay credits')}</summary>
      <div className="wrap">
        <input
          type="number"
          aria-label={t('追加信用分', 'Add credits')}
          min={home.rules.minimum}
          value={amount}
          onChange={(x) => {
            set(x.target.value)
            key.current = freshKey()
          }}
        />
        <button
          className="outline"
          disabled={home.me.balance < +amount || +amount < home.rules.minimum}
          onClick={() =>
            run(async () => {
              await act('relay', { parent: e.id, bounty: +amount }, [], key.current)
              key.current = freshKey()
            })
          }
        >
          {t('确认冻结 ', 'Freeze ')}
          {amount}
        </button>
      </div>
      <small>
        {t('可用 ', 'Available ')}
        {home.me.balance} · {t('原作者分成 ', 'Source share ')}
        {home.rules.parentShare}%
      </small>
    </details>
  )
}
function Attachments({ p, e }) {
  return (
    <>
      {(e || p).links.map((item) => (
        <LinkCard key={item.url} item={item} local={!!p.private} />
      ))}
      {(e || p).files
        .filter((f) => e || !f.event)
        .map((f) => (
          <div key={f.id}>
            <Picture file={f} original={e && p.files.find((f) => !f.event)} />
            <a className="link" href={'/api/files/' + f.id}>
              {f.name}
            </a>
          </div>
        ))}
    </>
  )
}
function HelpAction({ claims, owner, act }) {
  const { t, auth, run, home, busy } = useApp()
  const { mine, count } = claims
  const [now, time] = useState(Date.now)
  useEffect(() => {
    if (!mine) return
    time(Date.now())
    const timer = setInterval(() => time(Date.now()), 15000)
    return () => clearInterval(timer)
  }, [mine])
  const minutes = Math.max(1, Math.ceil((mine - now) / 60000))
  const hint = t(
    '认领有效期 {0} 小时，其他人仍可提交成果。',
    'Claim lasts {0} hours. Others can still contribute.',
  ).replace('{0}', home.rules.claim / 3600000)
  return (
    <div className="help-action">
      {mine ? (
        <small className="claim-time" title={new Date(mine).toLocaleString(t.locale)}>
          <Clock3 size={14} />
          {t('剩余 ', 'Remaining ') + minutes + t(' 分钟', ' min')}
        </small>
      ) : count > 0 ? (
        <small>{count + t(' 人正在帮忙', ' helping')}</small>
      ) : null}
      {!owner && (
        <button
          type="button"
          className={mine ? 'leave-claim' : 'join-claim'}
          disabled={busy}
          title={mine ? undefined : hint}
          onClick={() =>
            auth() &&
            run(() => act(mine ? 'release' : 'claim'), mine ? t('已取消认领', 'Claim cancelled') : hint)
          }
        >
          {!mine && <HandHelping size={17} />}
          {mine ? t('取消认领', 'Cancel claim') : t('我来帮忙', 'I can help')}
        </button>
      )}
    </div>
  )
}

export function Thread({ p, selected, derived }) {
  const { home, run, t, refresh, paused } = useApp(),
    me = home.me?.id,
    owner = me === p.owner.id
  const [parent, base] = useState(null),
    [reply, to] = useState(null),
    [fork, setFork] = useState(''),
    [invite, url] = useState('')
  const act = (a, b = {}, files, key) => api('posts/' + p.id + '/' + a, b, files, key)
  const scroll = (id) => document.getElementById(id)?.scrollIntoView({ block: 'center' })
  const params = new URLSearchParams(location.search)

  const eventId = Number(params.get('event'))
  const [discussion, change] = useState(
    () => params.has('discussion') || p.events.some((e) => e.id === eventId && e.kind === 'comment'),
  )
  const [writing, write] = useState(params.has('submit'))
  const canSubmit = !p.paused && !owner && !!p.bounty
  function finish(id) {
    write(false)
    resetFilters((n) => n + 1)
    locate(id)
  }
  const [reset, resetFilters] = useState(0)
  const [pending, locate] = useState(null)
  function jump(id) {
    const target = p.events.find((e) => e.id === id)
    if (!target || (selected && target.kind === 'submit' && target.id !== selected))
      return location.assign('/post/' + p.id + '?event=' + id)
    change(target.kind === 'comment')
    resetFilters((n) => n + 1)
    locate(id)
  }
  useEffect(() => {
    if (!pending) return
    const node = document.getElementById('event-' + pending)
    if (node) {
      node.scrollIntoView({ block: 'center' })
      node.focus({ preventScroll: true })
      locate(null)
    }
  }, [pending, p.events, reset])
  function focusCard(comment) {
    change(comment)
    write(true)
    requestAnimationFrame(() => {
      const form = document.querySelector(comment ? '#comment' : '#submit')
      form?.scrollIntoView({ block: 'center' })
      form?.querySelector('.vditor-sv,textarea')?.focus({ preventScroll: true })
    })
  }
  useEffect(() => {
    const target = params.get('event')
    if (eventId && p.events.some((e) => e.id === eventId)) return jump(eventId)
    scroll(
      target
        ? 'event-' + target
        : params.has('discussion')
          ? 'thread-tabs'
          : params.has('submit')
            ? 'submit'
            : '',
    )
  }, [selected, p.id, location.search])
  useEffect(() => {
    const expiry = p.claims.expires
    if (!expiry) return
    const timer = setTimeout(refresh, Math.max(100, expiry - Date.now() + 100))
    return () => clearTimeout(timer)
  }, [p.claims.expires])
  const works = p.events.filter((e) => e.kind === 'submit'),
    comments = p.events.filter((e) => e.kind === 'comment')
  const floors = new Map(comments.map((e, i) => [e.id, i + 1]))
  function render(e) {
    const sub = e.kind === 'submit',
      b = p.pools.find((x) => x.id === e.pool),
      relay = p.pools.find((x) => x.parent === e.id && x.state === 'open')
    return (
      <Fluid
        as="article"
        effect="card"
        tabIndex={-1}
        id={'event-' + e.id}
        className={sub ? 'Post panel flow compact solution-card' : 'Post reply-card flow compact'}
        key={e.id}
      >
        <div className="Post-header wrap">
          <Person user={e.user} />
          <When at={e.created} />
          {!sub && <b className="forum-floor">#{floors.get(e.id)}</b>}
          {!e.redacted && (
            <CopyText text={location.origin + '/post/' + p.id + '?event=' + e.id}>
              {t('复制链接', 'Copy link')}
            </CopyText>
          )}
          {sub && !selected && !p.private && (
            <a className="link end" href={'/work/' + e.id}>
              {t('成果', 'Work')} #{e.id} ↗
            </a>
          )}{' '}
          <MessageLink user={e.user} post={p.id} />
        </div>
        {e.redacted ? (
          <small>{t('内容已折叠', 'Hidden')}</small>
        ) : (
          <>
            {e.parent && (
              <a className="link" href={'/post/' + p.id + '?event=' + e.parent}>
                {t('接力自', 'Based on')} #{e.parent}
              </a>
            )}
            {e.reply && (
              <button className="forum-quote" onClick={() => jump(e.reply.id)}>
                ↳ {e.reply.name}{' '}
                {floors.has(e.reply.id) ? '#' + floors.get(e.reply.id) : t('成果', 'Work')} ·{' '}
                {e.reply.body}
              </button>
            )}
            <div className="Post-body">
              {sub ? (
                <Translation body={e.body} target={'work:' + e.id}>
                  {(body) => <Markdown local={!!p.private} body={body} />}
                </Translation>
              ) : (
                <Markdown local={!!p.private} body={e.body} />
              )}
            </div>
            {e.method && (
              <p>
                {t('做法与思路', 'Approach')} · {e.method}
              </p>
            )}
            {e.kind === 'submit' && <ModelTags linked models={e.knowledge?.models} />}
            {e.knowledge &&
              Object.entries(e.knowledge)
                .filter(([key]) => key !== 'models')
                .map(([key, value]) => (
                  <p key={key}>
                    <b>
                      {
                        {
                          method: t('做法', 'Method'),
                          tools: t('工具', 'Tools'),
                          lessons: t('经验', 'Lessons'),
                          prompt: t('提示词', 'Prompt'),
                        }[key]
                      }
                    </b>{' '}
                    · {Array.isArray(value) ? value.join(' · ') : value}
                  </p>
                ))}
            <Attachments p={p} e={e} />
            {e.pr && <Pull p={p} e={e} act={act} />}
            <div className="wrap interactions">
              {sub && (
                <>
                  {e.recognized ? (
                    <strong className="ok">
                      {t('已采纳', 'Accepted')} {e.contact}
                    </strong>
                  ) : b?.winner === e.id ? (
                    <b>
                      {t('公示中，截止 ', 'Pending until ')}
                      {new Date(b.due).toLocaleString(t.locale)}
                    </b>
                  ) : e.disputed ? (
                    <b>{t('争议处理中', 'Disputed')}</b>
                  ) : null}
                  <Reactions post={p} work={e} />
                  {owner && !p.paused && b?.state === 'open' && !e.disputed && (
                    <div className="wrap">
                      <Fluid
                        className="primary small"
                        onClick={() => run(() => act('accept', { id: e.id }))}
                      >
                        {t('采纳', 'Accept')} · {b.amount}
                      </Fluid>
                      <button className="danger" onClick={() => run(() => act('reject', { id: e.id }))}>
                        {t('拒收并进入争议', 'Dispute')}
                      </button>
                    </div>
                  )}
                  {relay && (
                    <b>
                      {t('接力追加 ', 'Relay ')}
                      {relay.amount} {t('信用分', 'credits')}
                    </b>
                  )}
                  {owner &&
                    !p.paused &&
                    e.user.id !== me &&
                    !p.pools.some((x) => x.parent === e.id && ['notice', 'open'].includes(x.state)) && (
                      <Relay e={e} act={act} />
                    )}
                  {!owner &&
                    !p.paused &&
                    e.user.id !== me &&
                    (relay || p.pools.some((x) => !x.parent && x.state === 'open')) && (
                      <Fluid
                        className="link"
                        onClick={() => {
                          base(e.id)
                          focusCard(false)
                        }}
                      >
                        {t('接着完善', 'Improve')} #{e.id}
                      </Fluid>
                    )}
                </>
              )}
              <Fluid
                className="link"
                onClick={() => {
                  to(e.id)
                  focusCard(true)
                }}
              >
                {t('回复', 'Reply')}
              </Fluid>
              <Report id={e.id} act={act} />
            </div>
          </>
        )}
      </Fluid>
    )
  }
  const threadRef = useRef(null)
  useLayoutEffect(() => {
    playCardExpand(threadRef.current, !!selected, paused)
  }, [p.id, selected])
  return (
    <div ref={threadRef} className={'flow credit-thread' + (selected ? '' : ' request-layout')}>
      {selected ? (
        <Fluid as="a" effect="card" className="brief" href={'/post/' + p.id}>
          <h2>{p.title} ↗</h2>
        </Fluid>
      ) : (
        <Fluid as="section" effect="card" className="brief">
          <div className="wrap Post-header">
            <Person user={p.owner} />
            <MessageLink user={p.owner} post={p.id} />
            <State p={p} />
            <Reward p={p} iconOnly />
            <Save p={p} />
            <Report act={act} />
          </div>
          <h2>{p.title}</h2>
          <div className="Post-body">
            <Translation body={p.body} target={'post:' + p.id}>
              {(body) => <Markdown local={!!p.private} body={body} />}
            </Translation>
          </div>
          {p.repo && (
            <div className="wrap">
              <a className="link" target="_blank" rel="noreferrer" href={'https://github.com/' + p.repo}>
                {p.repo}
              </a>
              {!p.project?.demo && home.me?.login && (
                <button onClick={() => run(async () => setFork((await act('fork')).url))}>Fork</button>
              )}
              {fork && (
                <a href={fork} target="_blank" rel="noreferrer">
                  {fork}
                </a>
              )}
            </div>
          )}
          <Attachments p={p} />
          {owner && !!p.private && p.state === 'open' && (
            <div className="wrap">
              <button
                className="link"
                onClick={() => run(async () => url(location.origin + (await act('invite-link')).path))}
              >
                {t('生成新邀请链接', 'Rotate invite')}
              </button>
              {invite && <CopyText text={invite}>{t('复制邀请链接', 'Copy invite')}</CopyText>}
              {p.members.map((m) => (
                <button key={m.id} onClick={() => run(() => act('remove', { id: m.id }))}>
                  {m.name} ×
                </button>
              ))}
            </div>
          )}
          {p.paused && (
            <strong>
              {t('人工复核中，暂缓提交与结算', 'Under review. Submissions and settlement paused.')}
            </strong>
          )}
          {p.pools
            .filter((x) => owner || x.state !== 'open')
            .map((x) => (
              <small key={x.id}>
                {x.parent ? t('接着完善 #', 'Improve #') + x.parent : t('原悬赏', 'Original reward')} ·{' '}
                {x.amount} {t('分', 'credits')} ·{' '}
                {t(
                  { open: '开放', notice: '采纳公示', settled: '已结算', returned: '已退回' }[x.state],
                  x.state,
                )}{' '}
                {x.winner ? '#' + x.winner : ''}
                {x.state === 'notice' && x.chosen === 'votes' && (
                  <>
                    {' · '}
                    {t(
                      '社区投票选出，公示期内求助者可举报该成果暂停结算',
                      'Chosen by community votes. The asker can report it to pause payout during the window.',
                    )}
                  </>
                )}
                {x.cancellable && (
                  <Confirm
                    question={t('取消并退回 ', 'Cancel and refund ') + x.amount + '?'}
                    onConfirm={() => run(() => act('cancel', { pool: x.id }, [], freshKey()))}
                  >
                    {t('取消并退款', 'Cancel and refund')}
                  </Confirm>
                )}{' '}
                {x.closed && x.state === 'settled'
                  ? t(' · 帮助者 ', ' · Contributor ') +
                    (x.amount - x.fee - x.share) +
                    t(' · 溯源 ', ' · Source ') +
                    x.share +
                    t(' · 销毁 ', ' · Burned ') +
                    x.fee
                  : ''}
              </small>
            ))}
          {!p.pools.length && (
            <small>{t('历史求助，无冻结信用分', 'Legacy request without frozen credits')}</small>
          )}
          <div className="wrap interactions">
            <Reactions post={p} />
            {!p.paused && !!p.bounty && <HelpAction claims={p.claims} owner={owner} act={act} />}
          </div>
        </Fluid>
      )}
      <div className="flow thread-responses">
        <div className="thread-controls row" id="thread-tabs">
          <Fluid as="div" effect="tabs" className="switcher row" onKeyDown={selectAdjacent}>
            <button
              data-state={!discussion ? 'active' : 'inactive'}
              aria-pressed={!discussion}
              onClick={() => change(false)}
            >
              {selected ? t('成果', 'Work') : t('成果', 'Works') + ' ' + works.length}
            </button>
            <button
              data-state={discussion ? 'active' : 'inactive'}
              aria-pressed={discussion}
              onClick={() => change(true)}
            >
              {t('讨论', 'Discussion')} {comments.length}
            </button>
          </Fluid>
          {(discussion || canSubmit) && (
            <button type="button" className="primary small end" onClick={() => focusCard(discussion)}>
              {discussion ? t('写回复', 'Reply') : t('提交成果', 'Submit work')}
            </button>
          )}
        </div>
        {!discussion && !works.length && (
          <p className="empty">{t('暂时还没有成果', 'No contributions yet')}</p>
        )}
        {discussion ? (
          <Discussion key={me + '-' + reset} p={p} comments={comments} render={render} jump={jump} />
        ) : (
          works.filter((e) => !selected || e.id === selected).map(render)
        )}
        {!discussion &&
          derived?.map((e) => (
            <a key={e.id} href={'/work/' + e.id}>
              ↳ #{e.id}
            </a>
          ))}
      </div>
      <div className="writing-area" hidden={!writing || (!discussion && !canSubmit)}>
        <div className="row writing-heading">
          <b>{discussion ? t('写回复', 'Write a reply') : t('提交成果', 'Submit work')}</b>
          <button className="link end" onClick={() => write(false)}>
            {t('收起', 'Minimize')}
          </button>
        </div>
        {canSubmit && (
          <Compose
            selected={selected}
            active={writing && !discussion}
            onSent={finish}
            p={p}
            sub
            act={act}
            target={parent}
            select={base}
          />
        )}
        <Compose
          active={writing && discussion}
          p={p}
          act={act}
          target={reply}
          select={to}
          onSent={finish}
        />
      </div>
    </div>
  )
}
