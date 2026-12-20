import { Editor } from './editor'
import { useThreadLayout } from './thread-layout'
import { Discussion } from './forum'
import { Fluid } from './fluid'
import { selectAdjacent } from './motion'
import { Reactions } from './reactions'
import { playCardExpand } from './transition'
import React, { useState, useEffect, useLayoutEffect, useRef } from 'react'
import {
  Layers,
  MessagesSquare,
  SlidersHorizontal,
  Pencil,
  GitPullRequest,
  RefreshCw,
  Clock3,
  UsersRound,
  Bot,
  HandHelping,
  LockKeyhole,
  MoreHorizontal,
  Trash2,
} from 'lucide-react'
import { useApp, api, When, UploadProgress, Tip } from './common'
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
import { Translation, TranslatedTitle } from './translation'
import { driveShare } from '../shared/share.js'
import { Markdown, InlineImages, attachmentNames, imageKey } from './text'
import { Picture } from './files'
import { Files, useFiles, attachmentMarkup } from './files'
import { ModelTags } from './community'
import { AiButton } from './ai-fan'
import { freshKey } from './session'

function ModelPicker({ models, setModels }) {
  const { home, t } = useApp()
  const [family, open] = useState('')
  const variants = home.modelVariants?.[family] || []
  function toggle(name) {
    setModels((prev) => {
      if (prev.includes(name)) return prev.filter((m) => m !== name)
      const rest = prev.filter((m) => (name === family ? !variants.includes(m) : m !== family))
      return [...rest, name]
    })
  }
  return (
    <>
      <div className="model-tags model-families">
        {home.modelChoices?.map((name) => {
          const selected = models.some((m) => m === name || home.modelVariants?.[name]?.includes(m))
          return (
            <button
              type="button"
              key={name}
              aria-expanded={family === name}
              data-selected={selected}
              onClick={() => open(family === name ? '' : name)}
            >
              {name}
            </button>
          )
        })}
      </div>
      {family && (
        <div className="model-versions" role="group" aria-label={family}>
          <div className="row">
            <strong>{family}</strong>
            <button type="button" className="link end" onClick={() => open('')}>
              {t('收起', 'Collapse')}
            </button>
          </div>
          <div className="model-tags">
            {[family, ...variants].map((name) => (
              <button
                type="button"
                key={name}
                aria-pressed={models.includes(name)}
                onClick={() => toggle(name)}
              >
                {name === family ? t('仅标注系列', 'Family only') : name}
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}

function useInlineImages(setText, text, existing = []) {
  const [files, setFiles] = useState([])
  const insert = useRef(null)
  const placed = attachmentNames(text)
  const add = useFiles(
    files,
    setFiles,
    (added) => {
      if (!insert.current?.(added))
        setText((text) => [text, ...added.map(attachmentMarkup)].filter(Boolean).join('\n\n'))
    },
    existing,
    (file) => placed.has(imageKey(file.name)),
  )
  const handle = (e) => {
    const list = (e.dataTransfer || e.clipboardData).files
    if (!list.length) return
    e.preventDefault()
    e.stopPropagation()
    add(list)
  }
  const active = files.filter((f) => placed.has(imageKey(f.name)))
  return {
    files: active,
    clear: () => setFiles([]),
    props: { files, existing, insert, addImages: add },
    handlers: { onPasteCapture: handle, onDragOver: (e) => e.preventDefault(), onDropCapture: handle },
    list: (
      <Files
        files={active}
        setFiles={setFiles}
        onRemove={(file) => setText((text) => text.replaceAll(attachmentMarkup(file), ''))}
      />
    ),
  }
}
function participants(p, me) {
  return [
    ...new Set(
      [p.owner, ...p.events.map((e) => e.user)]
        .filter((u) => u && u.id !== me && /^[\p{L}\p{N}_-]{2,30}$/u.test(u.name))
        .map((u) => u.name),
    ),
  ]
}

function Compose({ onSent, p, act, sub, target, select, active, selected }) {
  const { run, auth, t, home, go } = useApp(),
    [text, set] = useState(''),
    [models, setModels] = useState([]),
    // Work is a description with optional links to any public site; nothing is uploaded with it.
    [links, update] = useState(() => (sub ? [{ url: '' }] : [])),
    [pr, number] = useState('')

  const quote = !sub && p.events.find((e) => e.id === target && !e.redacted)
  const separator = /\n\n## (?:做法与思路|Approach)\n/
  const match = sub && text.match(separator)
  const body = match ? text.slice(0, match.index) : text
  const method = match ? text.slice(match.index + match[0].length).trimStart() : ''
  const shots = useInlineImages(set, text),
    [prs, list] = useState([])
  // One round is open at a time; building on a result only records what the work builds on.
  const b = p.pools.find((b) => b.state === 'open')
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
            }
          : { replyTo: target }
        const result = await act(
          kind,
          { body, links: links.filter((l) => l.url?.trim()), ...info },
          shots.files,
          freshKey(),
        )
        set('')
        onSent(result.id)
        update(sub ? [{ url: '' }] : [])
        setModels([])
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
      {...shots.handlers}
    >
      {target && (
        <button type="button" className="link" onClick={() => select(null)}>
          {sub
            ? t('接着完善', 'Improve')
            : t('回复', 'Reply') + (quote ? ' ' + quote.user.name + ' · ' + quote.body.slice(0, 90) : '')}{' '}
          ×
        </button>
      )}
      {active && (
        <Editor
          expandable
          local={!!p.private}
          {...shots.props}
          showcase
          mentions={sub ? undefined : participants(p, home.me?.id)}
          value={text}
          change={set}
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
          <ModelPicker models={models} setModels={setModels} />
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
                type={j ? 'text' : 'url'}
                placeholder={['https://…', t('说明', 'Note'), t('提取码（选填）', 'Code (optional)')][j]}
                maxLength={[2048, 160, 80][j]}
                value={row[field] || ''}
                onChange={(e) =>
                  update(links.map((x, k) => (k === i ? { ...x, [field]: e.target.value } : x)))
                }
              />
            ))}
            {sub && i === 0 ? (
              <Tip
                className="end"
                text={t(
                  '这一行用来附上 GitHub 或网盘里的文件，选填。',
                  'Use this row to attach files on GitHub or a cloud drive. Optional.',
                )}
              />
            ) : (
              <button
                type="button"
                aria-label={t('移除外链', 'Remove link')}
                onClick={() => update(links.filter((_, k) => k !== i))}
              >
                ×
              </button>
            )}
          </div>
        </div>
      ))}
      {shots.list}
      <UploadProgress
        onRetry={() => document.querySelector('#' + kind + ' .primary:not(:disabled)')?.click()}
      />
      {(body.length > 12000 || method.length > 4000) && (
        <small>{t('正文限 12000 字，思路限 4000 字', 'Body limit 12000, method limit 4000')}</small>
      )}
      <div className="wrap note-tools">
        {sub && (
          <>
            <small className="bounty-note">
              {b ? b.amount + t(' 分', ' credits') : t('这一回合已结束', 'This round has ended')}
              {target ? ' · ' + t('接着 #', 'Builds on #') + target : ''}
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
// A small trash button that asks once before deleting.
function DeleteButton({ question, onConfirm }) {
  const { t } = useApp()
  return (
    <Confirm className="ico delete-action" question={question} onConfirm={onConfirm}>
      <Trash2 size={16} aria-label={t('删除', 'Delete')} />
    </Confirm>
  )
}
function Relay({ e, act }) {
  const { home, run, t } = useApp(),
    [amount, set] = useState(home.rules.minimum),
    key = useRef(freshKey())
  return (
    <details className="relay-round">
      <summary>{t('在这份成果上开新一回合', 'Open a new round on this result')}</summary>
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
        {home.me.balance} ·{' '}
        {t(
          '新回合 7 天，谁都能交，被采纳的人拿全部新悬赏。',
          'A new round runs 7 days; anyone can submit, and the accepted result gets the whole bounty.',
        )}
      </small>
    </details>
  )
}
// Edit a posted request (title and body) or one of your own replies, in place.
function EditBox({
  mentions,
  local,
  existing,
  title: initialTitle,
  body: initialBody,
  limit,
  onSave,
  onClose,
}) {
  const { t, run, busy } = useApp()
  const originalFiles = useRef(existing || []).current
  const [title, setTitle] = useState(initialTitle ?? null),
    [body, setBody] = useState(() => {
      // Older posts stored photos separately, without inline Markdown.
      const placed = attachmentNames(initialBody)
      const missing = originalFiles.filter((file) => !placed.has(imageKey(file.name)))
      return [initialBody, ...missing.map(attachmentMarkup)].filter(Boolean).join('\n\n')
    })
  const images = useInlineImages(setBody, body, existing)
  const save = () =>
    run(
      async () => {
        const after = attachmentNames(body)
        const removed = originalFiles.filter((f) => !after.has(imageKey(f.name))).map((f) => f.id)
        await onSave({ ...(title === null ? {} : { title }), body, removed }, images.files)
        onClose()
      },
      t('已保存修改', 'Saved'),
    )
  return (
    <div className="edit-box flow" {...(existing ? images.handlers : {})}>
      {title !== null && (
        <input
          className="edit-title"
          value={title}
          maxLength={120}
          aria-label={t('标题', 'Title')}
          onChange={(e) => setTitle(e.target.value)}
        />
      )}
      <Editor
        expandable
        local={local}
        mentions={mentions}
        {...(existing ? images.props : {})}
        showcase
        value={body}
        change={setBody}
        limit={limit}
        send={save}
        placeholder=""
      />
      {images.list}
      <div className="wrap">
        <button
          type="button"
          className="primary small"
          disabled={busy || !body.trim() || (title !== null && !title.trim())}
          onClick={save}
        >
          {t('保存修改', 'Save')}
        </button>
        <button type="button" className="edit-cancel small" disabled={busy} onClick={onClose}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    </div>
  )
}
// Pictures written into the text as ![name](attachment:name) show there instead of in the list below.
function Body({ p, e, children }) {
  const files = (e || p).files.filter((f) => e || !f.event)
  const images = Object.fromEntries(files.map((f) => [imageKey(f.name), f]))
  return <InlineImages.Provider value={images}>{children}</InlineImages.Provider>
}
function Attachments({ p, e, editing }) {
  const placed = attachmentNames((e || p).body)
  return (
    <>
      {(e || p).links.map((item) => (
        <LinkCard key={item.url} item={item} local={!!p.private} embed />
      ))}
      {(e || p).files
        .filter((f) => !editing && (e || !f.event) && !placed.has(imageKey(f.name)))
        .map((f) => (
          <div key={f.id}>
            <Picture file={f} original={e && p.files.find((f) => !f.event)} />
          </div>
        ))}
    </>
  )
}
function HelpAction({ claims, owner, act, post }) {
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
  const clock = Math.floor(minutes / 60) + ':' + String(minutes % 60).padStart(2, '0')
  const remaining = mine ? t('剩余 ', 'Remaining ') + minutes + t(' 分钟', ' min') : ''
  const hint = t(
    '认领有效期 {0} 小时，其他人仍可提交成果。',
    'Claim lasts {0} hours. Others can still contribute.',
  ).replace('{0}', home.rules.claim / 3600000)
  return (
    <div className="help-action">
      {!!(mine || count || claims.ai) && (
        <div className="help-status">
          {mine ? (
            <small className="claim-time" title={new Date(mine).toLocaleString(t.locale)} aria-label={remaining}>
              <Clock3 size={14} />
              {claims.ai ? clock : (
                <>
                  <span className="help-description">{remaining}</span>
                  <span className="help-total" aria-hidden="true">{clock}</span>
                </>
              )}
            </small>
          ) : count > 0 ? (
            <small>
              <span className="help-description">{count + t(' 人正在帮忙', ' helping')}</span>
              <span className="help-total" aria-hidden="true"><UsersRound size={15} />{count}</span>
            </small>
          ) : null}
          {!!claims.ai && (
            <small>
              <span className="help-description">AI × {claims.ai}</span>
              <span className="help-total" aria-hidden="true"><Bot size={16} />{claims.ai}</span>
            </small>
          )}
        </div>
      )}
      {!owner && (
        <div className="help-buttons">
          <button
            type="button"
            className={mine ? 'leave-claim' : 'join-claim'}
            disabled={busy}
            title={mine ? undefined : hint}
            onClick={() =>
              auth() &&
              run(() => act(mine ? 'release' : 'claim'), mine ? t('已取消认领', 'Claim cancelled') : null)
            }
          >
            {!mine && <HandHelping size={17} />}
            {mine ? t('取消认领', 'Cancel claim') : t('我来帮忙', 'I can help')}
          </button>
          {post && !post.restricted && post.state === 'open' && <AiButton post={post} />}
        </div>
      )}
    </div>
  )
}

// A short, friendly deadline: "7 天后截止", with the exact time in the title.
// The newest round's state, shown beside the asker's name.
function RoundState({ p }) {
  const { t } = useApp()
  if (p.state === 'cancelled' || !p.pools.length) return null
  const x = p.pools.reduce((a, b) => (b.id > a.id ? b : a))
  const names = { open: '开放', notice: '采纳公示', settled: '已结算', returned: '已退回' }
  if (!names[x.state]) return null
  const label =
    x.closed && x.state === 'settled' && !x.winner
      ? t('到期平分', 'Split at deadline')
      : t(names[x.state], x.state)
  return (
    <small className="round-state" data-state={x.state}>
      {label}
    </small>
  )
}
function dueIn(due, t) {
  const left = due - Date.now()
  if (left <= 0) return t('已到期', 'Ended')
  const days = Math.floor(left / 86400000)
  if (days >= 1) return t('{0} 天后截止', 'Ends in {0} days').replace('{0}', days)
  const hours = Math.max(1, Math.floor(left / 3600000))
  return t('{0} 小时后截止', 'Ends in {0} h').replace('{0}', hours)
}
export function Thread({ p, selected, derived }) {
  const { home, run, t, refresh, paused, prepared, go } = useApp(),
    me = home.me?.id,
    owner = me === p.owner.id
  const [parent, base] = useState(null),
    [reply, to] = useState(null),
    [fork, setFork] = useState(''),
    [invite, url] = useState(''),
    // Results the asker ticks as "also helpful" before accepting one.
    [helpful, mark] = useState(() => new Set())
  const act = (a, b = {}, files, key) => api('posts/' + p.id + '/' + a, b, files, key)
  const scroll = (id) => document.getElementById(id)?.scrollIntoView({ block: 'center' })
  const params = new URLSearchParams(location.search)

  const eventId = Number(params.get('event'))
  const [discussion, change] = useState(
    () => params.has('discussion') || p.events.some((e) => e.id === eventId && e.kind === 'comment'),
  )
  const threadRef = useRef(null)
  const side = useThreadLayout(threadRef, selected, discussion, p.id)
  const split = !!side
  const showDiscussion = !split && discussion
  const origin = useRef(null)
  const [writing, write] = useState(params.has('submit'))
  const [editing, edit] = useState(null)
  const canSubmit = !p.example && !p.paused && !owner && !!p.bounty
  function finish(id) {
    origin.current = null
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
  function switchTab(next) {
    if (next === discussion) return
    const panel = threadRef.current.querySelector(':scope > .thread-responses')
    change(next)
    if (panel.getBoundingClientRect().top < 0)
      requestAnimationFrame(() =>
        threadRef.current
          ?.querySelector(next ? '#thread-tabs' : '.works-panel')
          ?.scrollIntoView({ block: 'start' }),
      )
  }
  function minimize() {
    write(false)
    const from = origin.current
    origin.current = null
    if (!from) return
    change(from.discussion)
    requestAnimationFrame(() => {
      const node = from.button.isConnected ? from.button : document.getElementById(from.id)
      const target = node || document.getElementById('thread-tabs')
      target?.scrollIntoView({ block: 'center' })
      target?.focus({ preventScroll: true })
    })
  }
  function focusCard(comment, button) {
    origin.current = {
      button,
      id: button.closest('article')?.id,
      discussion: split ? !!button.closest('.discussion-panel') : discussion,
    }

    change(comment)
    write(true)
    requestAnimationFrame(() => {
      const form = document.querySelector(comment ? '#comment' : '#submit')
      form?.closest('.writing-area')?.scrollIntoView({ block: 'start' })
      form?.querySelector('.rich-body,textarea')?.focus({ preventScroll: true })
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
  const [filters, toggleFilters] = useState(false)
  const tools = comments.length > 1 && (
    <button
      className="ico forum-toggle"
      type="button"
      aria-expanded={filters}
      title={t('搜索讨论', 'Search discussion')}
      aria-label={t('搜索讨论', 'Search discussion')}
      onClick={() => {
        if (filters) resetFilters((n) => n + 1)
        toggleFilters(!filters)
      }}
    >
      <SlidersHorizontal size={16} />
    </button>
  )
  const floors = new Map(comments.map((e, i) => [e.id, i + 1]))
  const picks = p.events.filter((x) => !x.redacted && helpful.has(x.id))
  function render(e) {
    const sub = e.kind === 'submit',
      b = p.pools.find((x) => x.id === e.pool),
      extras = picks.filter((x) => x.pool === e.pool && x.user.id !== e.user.id),
      bonus = b
        ? Math.min(home.rules.helpfulMax, Math.round((b.amount * home.rules.helpfulPercent) / 100))
        : 0,
      relay = p.pools.find((x) => x.parent === e.id && x.state === 'open')
    // After adopting, the asker can still mark other results of the round as helpful until its deadline.
    const adopted = b?.state === 'settled' && b.winner && p.events.find((x) => x.id === b.winner)
    const marked = p.events.filter((x) => x.pool === e.pool && x.helpful)
    const lateHelpful =
      sub &&
      owner &&
      !p.example &&
      !p.paused &&
      adopted &&
      adopted.id !== e.id &&
      bonus > 0 &&
      (!b.due || Date.now() < b.due) &&
      !e.helpful &&
      e.user.id !== adopted.user.id &&
      e.user.id !== p.owner.id &&
      !marked.some((x) => x.user.id === e.user.id) &&
      marked.reduce((n, x) => n + x.helpful, 0) + bonus <= b.amount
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
          {!!e.updated && <small>{t('已修改', 'Edited')}</small>}
          {!sub && !e.redacted && (
            <CopyText compact text={location.origin + '/post/' + p.id + '?event=' + e.id}>
              {t('复制链接', 'Copy link')}
            </CopyText>
          )}
          {sub && !selected && !p.private && (
            <a className="link end" href={'/work/' + e.id}>
              {t('成果', 'Work')} ↗
            </a>
          )}{' '}
        </div>
        {e.redacted ? (
          <small>
            {e.redacted === 2 ? t('用户自行删除', 'Deleted by the author') : t('内容已折叠', 'Hidden')}
          </small>
        ) : (
          <>
            {e.parent && (
              <a className="link" href={'/post/' + p.id + '?event=' + e.parent}>
                {t('接力自', 'Based on')} {p.events.find((x) => x.id === e.parent)?.user?.name ?? t('成果', 'Work')}
              </a>
            )}
            {e.reply && (
              <button className="forum-quote" onClick={() => jump(e.reply.id)}>
                ↳ {e.reply.name}
                {floors.has(e.reply.id) ? '' : ' ' + t('成果', 'Work')} · {e.reply.body}
              </button>
            )}
            {editing === e.id ? (
              <EditBox
                local={!!p.private}
                mentions={sub ? undefined : participants(p, me)}
                body={e.body}
                limit={12000}
                existing={e.kind === 'comment' ? e.files : undefined}
                onSave={(b, files) => act('edit', { id: e.id, ...b }, files, freshKey())}
                onClose={() => edit(null)}
              />
            ) : (
              <div className="Post-body">
                <Body p={p} e={e}>
                  <Translation body={e.body} target={(sub ? 'work:' : 'comment:') + e.id}>
                    {(body) => <Markdown local={!!p.private} body={body} />}
                  </Translation>
                </Body>
              </div>
            )}
            {e.acceptedCopy && (
              <details className="accepted-copy">
                <summary>{t('查看采纳时的原文', 'View accepted version')}</summary>
                <p>{e.acceptedCopy.body}</p>
              </details>
            )}
            {e.method && (
              <p>
                {t('做法与思路', 'Approach')} · {e.method}
              </p>
            )}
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
            <Attachments p={p} e={e} editing={editing === e.id && !sub} />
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
                  ) : e.helpful ? (
                    <strong className="ok helpful-mark">
                      {t('也有帮助', 'Also helpful')} +{e.helpful}
                    </strong>
                  ) : e.split ? (
                    <strong className="ok helpful-mark">
                      {t('到期平分', 'Split at deadline')} +{e.split}
                    </strong>
                  ) : e.disputed ? (
                    <b>
                      {b?.state === 'open'
                        ? t('暂不采纳', 'Declined for now')
                        : t('未采纳', 'Not accepted')}
                    </b>
                  ) : null}
                  <div className="wrap work-feedback">
                    {!p.example && <Reactions post={p} work={e} />}
                    <ModelTags linked models={e.knowledge?.models} />
                    {!p.example && editing !== e.id && (
                      <Fluid
                        className="link work-reply"
                        onClick={(event) => {
                          to(e.id)
                          focusCard(true, event.currentTarget)
                        }}
                      >
                        {t('回复', 'Reply')}
                      </Fluid>
                    )}
                    {!p.example && !p.paused && e.user.id === me && editing !== e.id && (
                      <button
                        type="button"
                        className="ico edit-action"
                        title={t('修改', 'Edit')}
                        aria-label={t('修改', 'Edit')}
                        onClick={() => edit(e.id)}
                      >
                        <Pencil size={16} />
                      </button>
                    )}
                    {!p.example &&
                      e.user.id === me &&
                      editing !== e.id &&
                      !e.recognized &&
                      !e.helpful &&
                      !e.split &&
                      b?.winner !== e.id && (
                        <DeleteButton
                          question={t('删除这份成果？', 'Delete this result?')}
                          onConfirm={() => run(() => act('delete', { id: e.id }))}
                        />
                      )}
                  </div>
                  {owner && !p.example && !p.demo && !p.paused && b?.state === 'open' && (
                    <div className="work-decide">
                      <Fluid
                        className="primary small"
                        onClick={() =>
                          run(() =>
                            act('accept', {
                              id: e.id,
                              helpful: extras.map((x) => x.id),
                            }),
                          )
                        }
                      >
                        {t('采纳', 'Accept')} · {b.amount}
                      </Fluid>
                      <label className="helpful-pick">
                        <input
                          type="checkbox"
                          checked={helpful.has(e.id)}
                          disabled={!helpful.has(e.id) && (extras.length + 1) * bonus > b.amount}
                          onChange={(x) =>
                            mark((old) => {
                              const next = new Set(old)
                              for (const work of picks)
                                if (work.user.id === e.user.id) next.delete(work.id)
                              x.target.checked ? next.add(e.id) : next.delete(e.id)
                              return next
                            })
                          }
                        />
                        <span>
                          {t('也有帮助', 'Also helpful')} +{bonus}
                        </span>
                      </label>
                      <details className="work-more">
                        <summary title={t('更多', 'More')} aria-label={t('更多', 'More')}>
                          <MoreHorizontal size={18} />
                        </summary>
                        <div className="work-menu">
                          <button
                            type="button"
                            onClick={(ev) => {
                              ev.currentTarget.closest('details').open = false
                              run(() => act('reject', { id: e.id }))
                            }}
                          >
                            {e.disputed
                              ? t('撤销暂不采纳', 'Undo decline')
                              : t('暂不采纳', 'Decline for now')}
                          </button>
                          <details className="review-request">
                            <summary>{t('发起争议', 'Request review')}</summary>
                            <form
                              onSubmit={(ev) => {
                                ev.preventDefault()
                                const reason = ev.currentTarget.elements.reason.value.trim()
                                run(() => act('dispute', { id: e.id, reason }))
                              }}
                            >
                              <textarea
                                name="reason"
                                required
                                minLength={5}
                                maxLength={300}
                                aria-label={t('原因', 'Reason')}
                                placeholder={t('原因', 'Reason')}
                              />
                              <button type="submit">{t('提交复核', 'Submit for review')}</button>
                            </form>
                          </details>
                        </div>
                      </details>
                    </div>
                  )}
                  {lateHelpful && (
                    <div className="work-decide">
                      <button
                        type="button"
                        className="helpful-late"
                        onClick={() => run(() => act('helpful', { id: e.id }))}
                      >
                        {t('也有帮助', 'Also helpful')} +{bonus}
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
                    !p.example &&
                    !p.demo &&
                    !p.paused &&
                    e.user.id !== me &&
                    !p.pools.some((x) => ['notice', 'open'].includes(x.state)) && (
                      <Relay e={e} act={act} />
                    )}
                  {!owner &&
                    !p.example &&
                    !p.paused &&
                    e.user.id !== me &&
                    p.pools.some((x) => x.state === 'open') && (
                      <Fluid
                        className="link"
                        onClick={(event) => {
                          base(e.id)
                          focusCard(false, event.currentTarget)
                        }}
                      >
                        {t('接着完善', 'Improve')}
                      </Fluid>
                    )}
                </>
              )}
              {!sub && !p.example && editing !== e.id && (
                <Fluid
                  className="link"
                  onClick={(event) => {
                    to(e.id)
                    focusCard(true, event.currentTarget)
                  }}
                >
                  {t('回复', 'Reply')}
                </Fluid>
              )}
              {!sub && !p.example && !p.paused && e.user.id === me && editing !== e.id && (
                <button
                  type="button"
                  className="ico edit-action"
                  title={t('修改', 'Edit')}
                  aria-label={t('修改', 'Edit')}
                  onClick={() => edit(e.id)}
                >
                  <Pencil size={16} />
                </button>
              )}
              {!sub && !p.example && (e.user.id === me || home.me?.admin) && editing !== e.id && (
                <DeleteButton
                  question={t('删除这条回复？', 'Delete this reply?')}
                  onConfirm={() => run(() => act('delete', { id: e.id }))}
                />
              )}
            </div>
          </>
        )}
      </Fluid>
    )
  }
  const tabs = (
    <Fluid as="div" effect="tabs" className="switcher row" onKeyDown={selectAdjacent}>
      <button
        data-state={!discussion ? 'active' : 'inactive'}
        aria-pressed={!discussion}
        onClick={() => switchTab(false)}
      >
        {selected ? t('成果', 'Work') : t('成果', 'Works')}
      </button>
      <button
        data-state={discussion ? 'active' : 'inactive'}
        aria-pressed={discussion}
        onClick={() => switchTab(true)}
      >
        {t('讨论', 'Discussion')}
      </button>
    </Fluid>
  )
  useLayoutEffect(() => {
    const thread = threadRef.current
    let cleanup
    let cancelled = false
    queueMicrotask(() => {
      if (!cancelled && thread?.isConnected)
        cleanup = playCardExpand(thread, !!selected, paused, prepared?.origin)
    })
    return () => {
      cancelled = true
      cleanup?.()
    }
  }, [p.id, !!selected])
  // End the sticky columns at the last card, above either composer.
  const cards = (
    <div
      ref={threadRef}
      data-discussion-side={split ? side : undefined}
      className={'flow thread-grid' + (selected ? '' : ' request-layout')}
    >
      {selected ? (
        <Fluid as="a" effect="card" className="brief" href={'/post/' + p.id}>
          <h2>
            <TranslatedTitle post={p.id} title={p.title} /> ↗
          </h2>
        </Fluid>
      ) : (
        <Fluid
          as="section"
          effect="card"
          className={'brief' + (prepared?.tone ? ' update-card ' + prepared.tone : '')}
        >
          <div className="wrap Post-header">
            <Person user={p.owner} />
            {!!p.updated && <small>{t('已修改', 'Edited')}</small>}
            <RoundState p={p} />
            {(p.example || p.demo > 0) && <small className="demo-tag">Demo</small>}
            {p.state === 'cancelled' || !p.pools.length ? (
              <State p={p} />
            ) : (
              !!p.private && <LockKeyhole size={15} />
            )}
            <Reward p={p} iconOnly />
            <Save p={p} />
            {owner && p.state === 'open' && !works.length && editing !== 'post' && (
              <button
                type="button"
                className="ico edit-action"
                title={t('修改', 'Edit')}
                aria-label={t('修改', 'Edit')}
                onClick={() => edit('post')}
              >
                <Pencil size={16} />
              </button>
            )}
            {owner && !p.example && !works.length && editing !== 'post' && (
              <DeleteButton
                question={t('删除这个求助？悬赏会退回。', 'Delete this request? The bounty is refunded.')}
                onConfirm={() =>
                  run(async () => {
                    await api('posts/' + p.id + '/delete', {})
                    go('')
                  })
                }
              />
            )}
          </div>
          {editing === 'post' ? (
            <EditBox
              local={!!p.private}
              title={p.title}
              body={p.body}
              limit={8000}
              existing={p.files.filter((f) => !f.event)}
              onSave={(b, files) => act('edit', b, files, freshKey())}
              onClose={() => edit(null)}
            />
          ) : (
            <>
              <h2>
                <TranslatedTitle post={p.id} title={p.title} />
              </h2>
              <div className="Post-body">
                <Body p={p}>
                  <Translation body={p.body} target={'post:' + p.id}>
                    {(body) => <Markdown local={!!p.private} body={body} />}
                  </Translation>
                </Body>
              </div>
            </>
          )}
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
          <Attachments p={p} editing={editing === 'post'} />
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
          {p.restricted && (
            <small className="private-contact">
              {p.contact
                ? t('联系方式：', 'Contact: ') + p.contact
                : t(
                    '正文公开，联系方式仅声誉 {0} 以上可见，限人工协作。',
                    'Public post. Contact requires {0}+ reputation. People only.',
                  ).replace('{0}', home.rules.reputation)}
            </small>
          )}
          {p.pools
            .filter(
              (x) =>
                (x.state === 'open' && x.due) ||
                x.cancellable ||
                (x.state === 'notice' && x.chosen === 'votes'),
            )
            .map((x) => (
              <div key={x.id} className="round-line">
                {x.state === 'open' && x.due && (
                  <span className="round-chips">
                    <span title={new Date(x.due).toLocaleString(t.locale)}>{dueIn(x.due, t)}</span>
                  </span>
                )}
                {x.cancellable && (
                  <Confirm
                    className="round-cancel"
                    question={t('取消并退回 ', 'Cancel and refund ') + x.amount + '?'}
                    onConfirm={() => run(() => act('cancel', { pool: x.id }, [], freshKey()))}
                  >
                    {t('取消并退款', 'Cancel and refund')}
                  </Confirm>
                )}
                {x.state === 'notice' && x.chosen === 'votes' && (
                  <small className="round-note">
                    {t(
                      '社区投票选出，公示期内求助者可举报该成果暂停结算',
                      'Chosen by community votes. The asker can report it to pause payout during the window.',
                    )}
                  </small>
                )}
              </div>
            ))}
          {!p.pools.length && (
            <small>{t('历史求助，无冻结信用分', 'Legacy request without frozen credits')}</small>
          )}
          <div className="wrap interactions">
            {!p.example && <Reactions post={p} />}
            {!p.example && !p.paused && !!p.bounty && (
              <HelpAction claims={p.claims} owner={owner} act={act} post={p} />
            )}
          </div>
        </Fluid>
      )}
      {!showDiscussion && (
        <div className="flow thread-responses works-panel">
          <div className="thread-controls row" id={split ? undefined : 'thread-tabs'}>
            {split ? (
              <strong>
                <Layers size={18} />
                {t('成果', 'Works')}
              </strong>
            ) : (
              tabs
            )}
            {canSubmit && (
              <button
                type="button"
                className="primary small end"
                onClick={(event) => focusCard(false, event.currentTarget)}
              >
                {t('提交成果', 'Submit work')}
              </button>
            )}
          </div>
          {!works.length && (
            <p className="empty response-empty">
              <Layers aria-hidden="true" size={26} strokeWidth={1.5} />
              {t('暂时还没有成果', 'No contributions yet')}
            </p>
          )}
          {works.filter((e) => !selected || e.id === selected).map(render)}
          {derived?.map((e) => (
            <a key={e.id} href={'/work/' + e.id}>
              ↳ {e.user?.name ?? t('成果', 'Work')}
            </a>
          ))}
        </div>
      )}
      {(split || discussion) && (
        <section className={'flow thread-responses' + (split ? ' discussion-panel' : '')}>
          <div className="thread-controls row" id="thread-tabs">
            {split ? (
              <strong>
                <MessagesSquare size={18} />
                {t('讨论', 'Discussion')}
              </strong>
            ) : (
              tabs
            )}
            {tools}
            {!p.example && (
              <button
                type="button"
                className="primary small end"
                onClick={(event) => focusCard(true, event.currentTarget)}
              >
                {t('写回复', 'Reply')}
              </button>
            )}
          </div>
          <Discussion
            expanded={filters}
            key={me + '-' + reset}
            p={p}
            comments={comments}
            render={render}
            jump={jump}
          />
        </section>
      )}
    </div>
  )
  return (
    <div className="flow credit-thread">
      {cards}
      <div className="writing-area" hidden={!writing || (!discussion && !canSubmit)}>
        <div className="row writing-heading">
          <b>{discussion ? t('写回复', 'Write a reply') : t('提交成果', 'Submit work')}</b>
          <button className="link end" onClick={minimize}>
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
