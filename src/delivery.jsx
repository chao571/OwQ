import React, { useState, useEffect, useRef } from 'react'
import { GitPullRequest, RefreshCw, Link2, ThumbsUp, ThumbsDown } from 'lucide-react'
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
        <b className="end">{pr.state}</b>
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
import { AI, Resources } from './credits'
import { Markdown } from './text'
import { Picture } from './files'
import { useScreenshots } from './links'
import { Report } from './community'
import { freshKey } from './session'

function Votes({ target, user, act, closed }) {
  const { home, t, run, auth } = useApp(),
    v = target.votes
  return (
    <div className="wrap ratings">
      {[1, -1].map((d) => (
        <button
          key={d}
          className="rating"
          aria-pressed={v.mine === d}
          disabled={closed || !!v.mine || home.me?.id === user}
          onClick={() =>
            auth() && run(() => act('vote', { id: target.kind ? target.id : 0, direction: d }))
          }
        >
          {d === 1 ? <ThumbsUp size={14} /> : <ThumbsDown size={14} />}
          {d === 1 ? v.up : v.down}{' '}
          <small>
            {t('有效 ', 'Valid ')}
            {d === 1 ? v.validUp : v.validDown}
          </small>
        </button>
      ))}
    </div>
  )
}
function draftFromLink(raw) {
  try {
    if (!raw && !location.hash.startsWith('#draft=')) return {}
    const d = JSON.parse(raw || decodeURIComponent(location.hash.slice(7)))
    if (
      !d ||
      typeof d.body !== 'string' ||
      (d.method != null && typeof d.method !== 'string') ||
      (d.parent != null && !Number.isSafeInteger(d.parent))
    )
      throw Error()
    const links = d.links || []
    if (
      !Array.isArray(links) ||
      links.length > 8 ||
      !links.every(
        (x) =>
          x &&
          typeof x.url === 'string' &&
          ['note', 'access_code'].every((k) => x[k] == null || typeof x[k] === 'string'),
      )
    )
      throw Error()
    return { body: d.body, method: d.method || '', parent: d.parent || null, links }
  } catch {
    return { error: true }
  }
}

const draftText = (d) => (d.body || '') + (d.method ? '\n\n## 做法与思路\n' + d.method : '')
function Compose({ p, act, sub, target, select, initial, active, selected }) {
  const { run, auth, t, home, go } = useApp(),
    [text, set] = useState(() => draftText(initial)),
    [links, update] = useState(initial.links || []),
    [pr, number] = useState(''),
    [stage, phase] = useState('solution')

  const [problem, fail] = useState(initial.error)
  const [hasMethod, splitMethod] = useState(!!initial.method)
  const separator = /\n\n## (?:做法与思路|Approach)\n/
  const match = sub && hasMethod && text.match(separator)
  const body = match ? text.slice(0, match.index) : text
  const method = match ? text.slice(match.index + match[0].length) : ''
  function paste(e) {
    if (!sub || text.trim() || links.length || e.clipboardData.files.length) return
    const raw = e.clipboardData.getData('text/plain').trim()
    if (!raw.startsWith('{')) return
    const d = draftFromLink(raw)
    if (d.error) return
    e.preventDefault()
    set(draftText(d))
    splitMethod(!!d.method)
    select(d.parent ?? target)
    update(d.links)
    fail(false)
  }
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
          ? { method, parent: target, pr: pr ? +pr : undefined, stage }
          : { replyTo: target }
        const result = await act(kind, { body, links, ...info }, shots.files, freshKey())
        set('')
        update([])
        splitMethod(false)
        phase('solution')
        number('')
        shots.clear()
        select(null)
        if (sub && selected) go('post/' + p.id + '?event=' + result.id)
        else if (sub && location.hash.startsWith('#draft='))
          history.replaceState(null, '', location.pathname)
      },
      sub ? t('已提交成果', 'Submitted') : t('已发送', 'Sent'),
    )
  }
  return (
    <form hidden={!active} onSubmit={submit} className="panel note-card" id={kind} {...shots.handlers}>
      {problem && <small>预填格式无效，请检查链接。</small>}
      {target && (
        <button type="button" className="link" onClick={() => select(null)}>
          {sub ? t('接着完善', 'Improve') : t('回复', 'Reply')} #{target} ×
        </button>
      )}
      <textarea
        onPaste={paste}
        required
        maxLength={sub ? 16020 : 12000}
        rows={2}
        name="body"
        placeholder={
          sub
            ? t('写下做法和结果，或粘贴 AI 回复…', 'Describe your work or paste an AI reply…')
            : t('提问、追问或回复', 'Ask or reply')
        }
        value={text}
        onChange={(e) => set(e.target.value)}
      />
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
        <div className="link-line" key={i}>
          {['url', 'note', 'access_code'].map((field, j) => (
            <input
              key={field}
              required={!j}
              type={j ? 'text' : 'url'}
              placeholder={
                ['https://…', t('说明', 'Note'), t('提取码（公开给读者）', 'Code visible to readers')][j]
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
            <small>
              {b ? b.amount + t(' 分', ' credits') : t('请选择接力成果', 'Choose a funded parent')}
              {target ? ' · ' + t('原作者分成 ', 'Source share ') + home.rules.parentShare + '%' : ''}
            </small>
          </>
        )}
        <button
          className="primary end small"
          disabled={!body.trim() || body.length > 12000 || method.length > 4000 || (sub && !b)}
        >
          {sub ? t('确认提交', 'Submit') : t('发送', 'Send')}
        </button>
      </div>
    </form>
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
          aria-label="追加信用分"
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
      <Resources items={(e || p).links} />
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
export function Thread({ p, selected, derived }) {
  const { home, run, auth, t, refresh, tagClick } = useApp(),
    me = home.me?.id,
    owner = me === p.owner.id
  const [initial] = useState(() => draftFromLink()),
    [parent, base] = useState(initial.parent || null),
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
  function focusCard(comment) {
    change(comment)
    requestAnimationFrame(() =>
      document.querySelector(comment ? '#comment textarea' : '#submit textarea')?.focus(),
    )
  }
  useEffect(() => {
    const target = params.get('event')
    scroll(
      target
        ? 'event-' + target
        : params.has('ai')
          ? 'connect-ai'
          : params.has('discussion')
            ? 'comment'
            : params.has('submit') || initial.body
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
  function render(e) {
    const sub = e.kind === 'submit',
      b = p.pools.find((x) => x.id === e.pool),
      relay = p.pools.find((x) => x.parent === e.id && x.state === 'open')
    return (
      <article
        id={'event-' + e.id}
        className={sub ? 'panel flow compact solution-card' : 'reply-card flow compact'}
        key={e.id}
      >
        <div className="wrap">
          <Person user={e.user} />
          <When at={e.created} />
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
            {e.replyTo && (
              <button
                className="link"
                onClick={() => {
                  if (document.getElementById('event-' + e.replyTo)) scroll('event-' + e.replyTo)
                  else location.assign('/post/' + p.id + '?event=' + e.replyTo)
                }}
              >
                {t('回复', 'Reply to')} #{e.replyTo}
              </button>
            )}
            <Markdown body={e.body} />
            {e.method && (
              <p>
                {t('做法与思路', 'Approach')} · {e.method}
              </p>
            )}
            {e.knowledge &&
              Object.entries(e.knowledge).map(([key, value]) => (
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
                      {new Date(b.due).toLocaleString()}
                    </b>
                  ) : e.disputed ? (
                    <b>{t('拒收争议，等待有效净赞', 'Disputed')}</b>
                  ) : null}
                  <Votes
                    target={e}
                    user={e.user.id}
                    act={act}
                    closed={p.paused || (b?.state === 'settled' && b.winner === e.id)}
                  />
                  {owner && !p.paused && b?.state === 'open' && !e.disputed && (
                    <div className="wrap">
                      <button
                        className="primary small"
                        onClick={() => run(() => act('accept', { id: e.id }))}
                      >
                        {t('采纳', 'Accept')} · {b.amount}
                      </button>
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
                      <button
                        className="link"
                        onClick={() => {
                          base(e.id)
                          focusCard(false)
                        }}
                      >
                        {t('接着完善', 'Improve')} #{e.id}
                      </button>
                    )}
                </>
              )}
              <button
                className="link"
                onClick={() => {
                  to(e.id)
                  focusCard(true)
                }}
              >
                {t('回复', 'Reply')}
              </button>
              <Report id={e.id} act={act} />
            </div>
          </>
        )}
      </article>
    )
  }
  return (
    <div className="flow credit-thread">
      {selected ? (
        <a className="brief" href={'/post/' + p.id}>
          <h2>{p.title} ↗</h2>
        </a>
      ) : (
        <section className="brief">
          <div className="wrap">
            <Person user={p.owner} />
            <MessageLink user={p.owner} post={p.id} />
            <State p={p} />
            <Reward p={p} />
            <Save p={p} />
            <Report act={act} />
          </div>
          <h2>{p.title}</h2>
          <Markdown body={p.body} />
          <div className="wrap">
            <small className="wrap">
              {p.tags.map((tag) => (
                <button key={tag} onClick={() => tagClick(tag)}>
                  #{tag}
                </button>
              ))}
            </small>

            {p.repo && (
              <div className="wrap">
                <a
                  className="link"
                  target="_blank"
                  rel="noreferrer"
                  href={'https://github.com/' + p.repo}
                >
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
          </div>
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
                {x.parent ? '接着完善 #' + x.parent : '原悬赏'} · {x.amount} 分 ·{' '}
                {{ open: '开放', notice: '采纳公示', settled: '已结算', returned: '已退回' }[x.state]}{' '}
                {x.winner ? '#' + x.winner : ''}
                {owner &&
                  !p.paused &&
                  x.state === 'open' &&
                  !p.claims.count &&
                  !works.some((e) => e.pool === x.id) && (
                    <Confirm
                      question={t('取消并退回 ', 'Cancel and refund ') + x.amount + '?'}
                      onConfirm={() => run(() => act('cancel', { pool: x.id }, [], freshKey()))}
                    >
                      {t('取消并退款', 'Cancel and refund')}
                    </Confirm>
                  )}{' '}
                {x.closed && x.state === 'settled'
                  ? ' · 帮助者 ' +
                    (x.amount - x.fee - x.share) +
                    ' · 溯源 ' +
                    x.share +
                    ' · 销毁 ' +
                    x.fee
                  : ''}
              </small>
            ))}
          {!p.pools.length && <small>历史求助，无冻结信用分</small>}
          <div className="wrap interactions">
            <Votes target={p} user={p.owner.id} act={act} closed={p.paused || p.state === 'cancelled'} />
            {!p.paused && !!p.bounty && (
              <div className="wrap">
                <small>
                  {p.claims.count} {t('人进行中', 'working')}
                </small>
                {!owner && (
                  <button
                    className="outline small"
                    onClick={() => auth() && run(() => act(p.claims.mine ? 'release' : 'claim'))}
                  >
                    {p.claims.mine
                      ? t('释放认领', 'Release') + ' · ' + new Date(p.claims.mine).toLocaleString()
                      : t('软认领', 'Claim')}
                  </button>
                )}
              </div>
            )}
            {!p.paused && !p.private && !!p.bounty && (
              <details open={params.has('ai')}>
                <summary>{t('接入我的 AI 帮忙', 'Connect my AI')}</summary>
                <AI post={p.id} />
              </details>
            )}
          </div>
        </section>
      )}
      <div className="switcher row">
        <button aria-pressed={!discussion} onClick={() => change(false)}>
          {selected ? t('成果', 'Work') : t('成果', 'Works') + ' ' + works.length}
        </button>
        <button aria-pressed={discussion} onClick={() => change(true)}>
          {t('讨论', 'Discussion')} {comments.length}
        </button>
      </div>
      {discussion
        ? comments.map(render)
        : works.filter((e) => !selected || e.id === selected).map(render)}
      {!discussion &&
        derived?.map((e) => (
          <a key={e.id} href={'/work/' + e.id}>
            ↳ #{e.id}
          </a>
        ))}
      {!p.paused && !owner && !!p.bounty && (
        <Compose
          selected={selected}
          active={!discussion}
          p={p}
          sub
          act={act}
          initial={initial}
          target={parent}
          select={base}
        />
      )}
      <Compose active={discussion} p={p} act={act} initial={{}} target={reply} select={to} />
    </div>
  )
}
