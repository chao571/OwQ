import { attachmentNames, imageKey } from './text'
import { Cushion } from './cushion'
import { Editor, warmEditor } from './editor'
import { Fluid } from './fluid'
import { enableTicks, tick } from './ticks'
import React, { useState, useRef, useEffect, useEffectEvent } from 'react'
import { ArrowLeft, ArrowUp, X, Globe, LockKeyhole } from 'lucide-react'
import { Files, useFiles, attachmentMarkup } from './files'
import { hasTaskCode } from '../shared/task-privacy.js'
import { api, useApp, Git, Confirm, UploadProgress } from './common'
import { FaceSwitch } from './face'
import { read, store, freshKey } from './session'

const issueURL = /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/\d+\/?(?:[?#].*)?$/i
import { driveShare, readShare } from '../shared/share.js'
import { LinkCard } from './link-card'
const empty = {
  body: '',
  title: '',
  link: '',
  repo: '',
  private: false,
  bounty: '',
  links: [],
}
export function Composer({ input, composing, mode }) {
  const { t, home, auth, run, go, notify, busy, resume, consume, menu, open } = useApp()
  useEffect(() => {
    if (navigator.connection?.saveData) return
    const preload = () => warmEditor().catch(() => {})
    if (window.requestIdleCallback) {
      const id = requestIdleCallback(preload, { timeout: 1800 })
      return () => cancelIdleCallback(id)
    }
    const id = setTimeout(preload, 500)
    return () => clearTimeout(id)
  }, [])
  const storage = 'owq:post:' + (home.me?.id || 'guest')
  const [draft, set] = useState(() => resume?.draft || read(storage) || empty)
  const [files, attach] = useState(() => resume?.files || [])
  const previousStorage = useRef(storage)
  useEffect(() => {
    if (previousStorage.current === storage) return
    if (previousStorage.current === 'owq:post:guest' && dirty) {
      // Do not replace an unrelated draft already saved by the account.
      if (!read(storage) && !draft.key) store(storage, draft)
      if (!draft.key) store('owq:post:guest', null)
    } else {
      set(read(storage) || empty)
      attach([])
      show('')
    }
    previousStorage.current = storage
  }, [storage])
  const [panel, show] = useState(''),
    [drag, hover] = useState(false),
    [shake, warn] = useState(false)
  const timer = useRef()
  const dirty =
    draft.references ||
    files.length ||
    draft.attached ||
    Object.keys(empty).some((k) =>
      k === 'links' ? draft.links?.length : (draft[k] ?? empty[k]) !== empty[k],
    )
  // Older drafts may still have a URL from the removed link field.
  const legacy = draft.link?.trim() && readShare(draft.link.trim())
  const resources = [...(draft.links || []), legacy].filter((item) => item?.url)
  function addLink(raw) {
    const item = readShare(raw)
    if (!item) return notify(t('请粘贴有效的 HTTPS 链接', 'Paste a valid HTTPS link'))
    const links = resources.filter((link) => link.url !== item.url)
    if (links.length >= 8) return notify(t('最多添加 8 个链接', 'Up to 8 links'))
    const existing = resources.find((link) => link.url === item.url)
    change({
      link: '',
      links: [
        ...links,
        { ...existing, ...item, access_code: item.access_code || existing?.access_code || '' },
      ],
    })
    show('')
  }
  function change(fields) {
    // Several changes can happen in one event (a file and its place in the text), so build on the latest draft.
    set((current) => {
      const next = {
        ...current,
        ...(typeof fields === 'function' ? fields(current) : fields),
        key: undefined,
      }
      store(storage, next)
      return next
    })
  }
  const placed = attachmentNames(draft.body)
  const activeFiles = files.filter((f) => placed.has(imageKey(f.name)))
  function setFiles(list) {
    attach(list)
    change({ attached: !!list.length })
  }
  const insert = useRef(null)
  // A new picture goes where the cursor is in the body, or at the end, so it can be moved like text.
  const add = useFiles(
    files,
    setFiles,
    (added) => {
      const text = added.map(attachmentMarkup).join('\n')
      if (insert.current?.(added)) return
      change((d) => ({ body: (d.body ? d.body.replace(/\n*$/, '\n\n') : '') + text + '\n' }))
    },
    [],
    (file) => placed.has(imageKey(file.name)),
  )
  function unplace(file) {
    const mark = attachmentMarkup(file).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
    change((d) => ({ body: (d.body || '').replace(new RegExp('\\n?' + mark + '\\n?'), '\n') }))
  }
  function enter() {
    mode(true)
    if (window.scrollY > 20) window.scrollTo(0, 0)
  }
  function focus() {
    enter()
    ;(input.current.parentElement.querySelector('.rich-body, .writing textarea') ?? input.current).focus(
      {
        preventScroll: true,
      },
    )
  }
  function leave() {
    if (busy) return
    input.current.blur()
    show('')
    open('')
    hover(false)
    mode(false)
  }
  function invalid(text) {
    notify(text)
    focus()
    clearTimeout(timer.current)
    warn(true)
    timer.current = setTimeout(() => warn(false), 450)
  }
  const onPage = useEffectEvent((e) => {
    if (
      busy ||
      document.querySelector('dialog[open]') ||
      e.target.closest?.('.owq-helper,.ai-fan,.ai-note') ||
      (e.key === 'Escape' && document.querySelector('.ai-fan'))
    )
      return
    if (e.type === 'keydown') {
      if (e.key === 'Escape' && !e.isComposing && !dirty && !menu && composing) leave()
    } else if (e.type === 'pointerdown') {
      if (!dirty && composing && !e.target.closest('a,button,dialog,.composer,.dropdown,footer')) leave()
    } else if (e.type === 'dragleave' || e.type === 'dragend') {
      if (!e.relatedTarget) hover(false)
    } else if (e.dataTransfer?.types.includes('Files')) {
      e.preventDefault()
      enter()
      if (e.type === 'drop') {
        hover(false)
        add(e.dataTransfer.files)
        focus()
      } else hover(true)
    }
  })
  useEffect(() => {
    const events = ['keydown', 'pointerdown', 'dragenter', 'dragover', 'dragleave', 'drop', 'dragend']
    events.forEach((k) => document.addEventListener(k, onPage))
    return () => {
      clearTimeout(timer.current)
      events.forEach((k) => document.removeEventListener(k, onPage))
    }
  }, [])
  useEffect(() => {
    const screen = window.visualViewport
    if (!composing || !screen) return
    const fit = () => input.current?.style.setProperty('--visible', screen.height + 'px')
    fit()
    screen.addEventListener('resize', fit)
    return () => screen.removeEventListener('resize', fit)
  }, [composing])
  function importIssue(url) {
    run(async () => {
      const issue = await api('github/issue', { url })
      // Every request is public now, so private repositories stay out.
      if (issue.private)
        throw Error(
          t('私有仓库的 issue 不能发成求助', 'Issues from private repositories cannot be posted'),
        )
      const next = [draft.body, issue.body].filter(Boolean).join('\n\n')
      if (next.length > 8000 || issue.title.length > 120)
        throw Error(t('内容过长，请精简后再粘贴', 'Issue too long. Shorten it before pasting.'))
      change({
        ...issue,
        privateSource: draft.privateSource || issue.private,
        body: next,
        private: draft.private || issue.private,
      })
      show('')
      focus()
    })
  }
  function paste(e) {
    if (e.clipboardData.files.length) {
      e.preventDefault()
      add(e.clipboardData.files)
      return
    }
    const text = e.clipboardData.getData('text/plain').trim()
    if (
      (e.target === input.current && driveShare(text)) ||
      (e.target.closest('.rich-body') && /^https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/?$/i.test(text))
    ) {
      e.preventDefault()
      addLink(text)
      return
    }
    if (
      (e.target === input.current || e.target.closest('.rich-body')) &&
      home.me?.login &&
      issueURL.test(text)
    ) {
      e.preventDefault()
      importIssue(text)
    }
  }
  function publish(signed = false) {
    if (!draft.title.trim()) {
      notify(t('请填写需求标题', 'Enter a title'))
      document.querySelector('.ComposerBody-header input')?.focus()
      return
    }
    if (draft.body.length > 8000) return invalid(t('正文最多 8000 字', 'Body exceeds 8000 characters'))
    const body = draft.body.trim()
    if (body.length < 2) return invalid(t('请至少写两个字', 'Write at least two characters'))
    if (draft.attached && !files.length)
      return invalid(t('请重选附件或移除附件提示', 'Reattach files or dismiss the reminder'))
    if (hasTaskCode(JSON.stringify(draft)))
      return invalid(t('请移除私密 AI 任务链接', 'Remove the private AI task link'))
    const amount = Number(draft.bounty || home.rules.minimum)
    if (!Number.isInteger(amount) || amount < home.rules.minimum || amount > 1000000) {
      show('reward')
      return invalid(t('请填写有效的整数信用分', 'Enter whole credits'))
    }
    if (home.me && home.me.balance < amount) return invalid(t('信用分不足', 'Insufficient credits'))
    const key = draft.key || freshKey()
    const saved = { ...draft, key }
    set(saved)
    store(storage, saved)
    const send = () =>
      run(async () => {
        const { id } = await api(
          'posts',
          {
            body,
            title: draft.title.trim(),
            links: [
              ...resources,
              ...(draft.references || '')
                .split('\n')
                .filter(Boolean)
                .map((url) => ({ url })),
            ],
            bounty: amount,
            repo: draft.repo,
            private: draft.private,
            contact: draft.private ? (draft.contact || '').trim() : undefined,
          },
          activeFiles,
          key,
        )
        if (read(storage)?.key === key) store(storage, null)
        if (read('owq:post:guest')?.key === key) store('owq:post:guest', null)
        go('post/' + id)
      })
    if (signed || auth(send, { draft: saved, files, publish: true })) send()
  }
  useEffect(() => {
    if (!resume?.draft) return
    consume()
    if (!resume.cancelled && resume.publish && home.me) publish(true)
  }, [])
  const field = (name) => ({
    name,
    value: draft[name] ?? '',
    onChange: (e) => change({ [name]: e.target.value }),
  })
  const toggle = (k) => show(panel === k ? '' : k)
  const cost = Number(draft.bounty || home.rules.minimum)
  const shortage = home.me ? Math.max(0, cost - home.me.balance) : 0
  const state = !composing
    ? 'idle'
    : shake
      ? 'shake'
      : busy
        ? 'thinking'
        : draft.private
          ? 'private'
          : drag
            ? 'attentive'
            : 'listening'
  return (
    <>
      <button className="back-community" inert={!composing} disabled={busy} onClick={leave}>
        <ArrowLeft size={15} />
        {t('返回社区', 'Back to community')} {!dirty && <kbd>Esc</kbd>}
      </button>
      <section className="studio" data-private={composing && draft.private}>
        <div className="intro">
          <FaceSwitch expression={state} composing={composing} disabled={busy} />
          <div className="headline" inert={composing}>
            <div>
              <h1>{t('今天想一起做什么？', 'What can we do together?')}</h1>
            </div>
          </div>
        </div>
        <Fluid
          as="div"
          effect="static"
          className={'composer' + (composing ? ' Composer' : '') + (drag ? ' dragging' : '')}
          onClick={(e) => {
            if (e.target === e.currentTarget) focus()
          }}
          onPasteCapture={(e) => {
            if (busy) e.preventDefault()
            else paste(e)
            if (e.defaultPrevented) e.stopPropagation()
          }}
          onDropCapture={(e) => {
            if (e.dataTransfer.files.length) {
              e.stopPropagation()
              e.preventDefault()
              hover(false)
              if (!busy) add(e.dataTransfer.files)
            }
          }}
        >
          {drag && <div className="drop-target">{t('松开添加图片', 'Drop to attach')}</div>}
          <textarea
            hidden={composing}
            {...field('body')}
            value={composing ? draft.body : draft.private ? '' : draft.body.split('\n')[0]}
            ref={input}
            rows={1}
            readOnly={busy}
            maxLength={8000}
            aria-label={t('需求描述', 'Your request')}
            placeholder={
              !composing && draft.private
                ? t('继续编辑私有需求…', 'Resume private request…')
                : t('写下你需要的帮助…', 'Describe what you need help with…')
            }
            onFocus={enter}
            onClick={enter}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.nativeEvent.isComposing &&
                e.keyCode !== 229 &&
                (e.ctrlKey || e.metaKey)
              ) {
                e.preventDefault()
                if (!busy) publish()
              }
            }}
          />
          {composing && (
            <header className="ComposerBody-header">
              <h3>
                <input
                  {...field('title')}
                  required
                  maxLength={120}
                  autoFocus
                  aria-label={t('需求标题', 'Request title')}
                  placeholder={t('给你的需求起个标题', 'Give your request a title')}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault()
                      focus()
                    }
                  }}
                />
              </h3>
            </header>
          )}
          {composing && (
            <Editor
              local={!!(draft.private || draft.privateSource)}
              addImages={add}
              files={files}
              onShare={(raw) => addLink(raw)}
              value={draft.body}
              insert={insert}
              change={(body) => change({ body, attached: attachmentNames(body).size > 0 })}
              disabled={busy}
              limit={8000}
              send={() => {
                if (!busy) publish()
              }}
              placeholder={t(
                '描述背景、目标和预期结果…',
                'Describe the context, goals and expected results…',
              )}
            />
          )}
          <Fluid
            inert={composing}
            className="pencil"
            aria-label={t('开始创作', 'Write')}
            onClick={focus}
          >
            <Cushion name="write" />
          </Fluid>
          <div className="drawer" inert={!composing || busy}>
            <div>
              <div className="attachments wrap">
                <Files files={activeFiles} setFiles={setFiles} onRemove={unplace} />
                <UploadProgress onRetry={() => publish()} />
                {draft.attached && !files.length && (
                  <button onClick={() => change({ attached: false })}>
                    {t('附件需重选', 'Reattach files')} ×
                  </button>
                )}
                {resources.map((item, i) => (
                  <div key={item.url} className="draft-resource">
                    <LinkCard item={item} local={!!(draft.private || draft.privateSource)} delay={950} />
                    <button
                      type="button"
                      className="attached-link"
                      key={item.url}
                      title={item.url}
                      aria-label={t('移除链接 ', 'Remove link ') + item.url}
                      onClick={() => change({ link: '', links: resources.filter((_, n) => n !== i) })}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}
                {draft.repo && (
                  <button onClick={() => change({ repo: '' })}>
                    <Git size={14} />
                    <span>{draft.repo} ×</span>
                  </button>
                )}
              </div>
              {(panel || draft.private) && (
                <div className="composer-tray">
                  {panel && (
                    <div className="tray-row reward-panel">
                      <span className="tray-label">{t('悬赏', 'Bounty')}</span>
                      <CreditWheel min={home.rules.minimum} field={field('bounty')} change={change} />
                      <small>
                        {t('发布时冻结，最低 ', 'Frozen on publish. Minimum ')}
                        {home.rules.minimum} · {t('可用 ', 'Available ')}
                        {home.me?.balance ?? home.rules.starter}
                      </small>
                    </div>
                  )}
                  {draft.private && (
                    <div className="tray-row private-contact">
                      <span className="contact-field">
                        <input
                          value={draft.contact || ''}
                          maxLength={300}
                          onChange={(e) => change({ contact: e.target.value })}
                          aria-label={t('外部联系方式', 'Outside contact')}
                          placeholder={t('外部联系方式', 'Outside contact')}
                        />
                        <Tip
                          className="end"
                          text={t(
                            '正文和图片仍然公开，联系方式只给声誉 {0} 以上的人看，AI 不能接。',
                            'The text and images stay public; only members with {0}+ reputation see the contact, and AI cannot take it.',
                          ).replace('{0}', home.rules.reputation)}
                        />
                      </span>
                    </div>
                  )}
                </div>
              )}
              <div className="actions row">
                <button
                  className="bounty"
                  aria-label={t('调整信用分', 'Set credits')}
                  aria-expanded={panel === 'reward'}
                  onClick={() => {
                    enableTicks()
                    toggle('reward')
                  }}
                >
                  <Cushion name="coin" />
                  {draft.bounty || home.rules.minimum}
                </button>
                {!draft.private && <WishHint bounty={Number(draft.bounty) || home.rules.minimum} />}
                <button
                  className="end"
                  aria-pressed={draft.private}
                  disabled={draft.privateSource}
                  onClick={() => change({ private: !draft.private })}
                >
                  {draft.private ? <LockKeyhole size={15} /> : <Globe size={15} />}
                  {draft.private ? t('非公开', 'Non-public') : t('公开', 'Public')}
                </button>
                <Fluid
                  className="send"
                  disabled={!!shortage}
                  aria-label={t('发布需求', 'Publish request')}
                  title={t('发布需求', 'Post request')}
                  onClick={() => publish()}
                >
                  <ArrowUp size={19} />
                  <span>{t('发布需求', 'Publish')}</span>
                </Fluid>
              </div>
            </div>
          </div>
        </Fluid>
        <div className="below">
          {composing ? null : dirty ? (
            <>
              <button className="resume" onClick={focus}>
                {t('继续未完成的草稿', 'Resume draft')}
                {activeFiles.length ? ' · ' + activeFiles.length : ''}
              </button>
              <Confirm
                className="muted"
                question={t('删除这份草稿？', 'Discard this draft?')}
                onConfirm={() => {
                  store(storage, null)
                  set(empty)
                  attach([])
                }}
              >
                {t('清空', 'Discard')}
              </Confirm>
            </>
          ) : null}
        </div>
      </section>
    </>
  )
}

// A small "?" that shows its text on hover, focus or tap.
function Tip({ text, className = '', ok }) {
  const [open, setOpen] = useState(false)
  return (
    <span className={'tip ' + className} data-open={open || undefined} data-ok={ok || undefined}>
      <button
        type="button"
        className="tip-mark"
        aria-label={text}
        aria-expanded={open}
        onClick={(e) => {
          e.preventDefault()
          e.stopPropagation()
          setOpen((o) => !o)
        }}
        onBlur={() => setOpen(false)}
      >
        ?
      </button>
      <span className="tip-text" role="tooltip" aria-hidden="true">
        {text}
      </span>
    </span>
  )
}

// Next to the bounty: when a request shows in the home page's wish ticker.
function WishHint({ bounty }) {
  const { t, home } = useApp()
  const { reputation, wish } = home.rules
  const ok = (home.me?.reputation ?? 0) >= reputation && bounty >= wish
  return (
    <Tip
      className="wish-hint"
      ok={ok}
      text={
        ok
          ? t('会上首页许愿栏', 'Will show in the wish ticker')
          : t('声誉 {0}+ 且悬赏 {1}+ 会上许愿栏', 'Reputation {0}+ and bounty {1}+ joins the wish ticker')
              .replace('{0}', reputation)
              .replace('{1}', wish)
      }
    />
  )
}

function CreditWheel({ min, field, change }) {
  const { t } = useApp()
  const wheel = useRef(null),
    drag = useRef(null)
  const clamp = (n) => Math.max(min, Math.min(1000000, Math.round(Number(n) || min)))
  const value = clamp(field.value)
  // Same click as turning the AI menu.
  const heard = useRef(value)
  useEffect(() => {
    if (heard.current !== value) tick()
    heard.current = value
  }, [value])
  const step = useEffectEvent((delta) =>
    change((d) => ({ bounty: String(clamp(clamp(d.bounty) + delta)) })),
  )
  useEffect(() => {
    const el = wheel.current
    let sum = 0
    function scroll(e) {
      if (e.ctrlKey || !e.deltaY) return
      e.preventDefault()
      sum += e.deltaMode ? Math.sign(e.deltaY) * 45 : e.deltaY
      if (Math.abs(sum) >= 35) {
        step(Math.sign(sum))
        sum = 0
      }
    }
    el.addEventListener('wheel', scroll, { passive: false })
    return () => el.removeEventListener('wheel', scroll)
  }, [])
  return (
    <div
      ref={wheel}
      className="credit-wheel"
      onPointerDown={(e) => {
        if (!e.isPrimary || e.button) return
        enableTicks()
        if (e.target.tagName === 'INPUT' && e.pointerType === 'mouse') return
        wheel.current.setPointerCapture(e.pointerId)
        drag.current = {
          y: e.clientY,
          value,
          offset: Number(e.target.dataset.offset) || 0,
          moved: false,
        }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || !wheel.current.hasPointerCapture(e.pointerId)) return
        const dy = d.y - e.clientY
        if (Math.abs(dy) > 6) d.moved = true
        if (d.moved) change({ bounty: String(clamp(d.value + Math.round(dy / 32))) })
      }}
      onPointerUp={() => {
        const d = drag.current
        if (d && !d.moved && d.offset) step(d.offset)
        drag.current = null
      }}
      onLostPointerCapture={() => {
        drag.current = null
      }}
    >
      {[-1, 0, 1].map((i) =>
        i ? (
          <span key={i} aria-hidden="true" data-offset={i}>
            {value + i === clamp(value + i) ? value + i : ''}
          </span>
        ) : (
          <input
            key={i}
            type="number"
            aria-label={t('悬赏信用分', 'Bounty')}
            min={min}
            max="1000000"
            {...field}
            placeholder={String(min)}
            onKeyDown={(e) => {
              if (['ArrowUp', 'ArrowDown'].includes(e.key)) {
                e.preventDefault()
                step(e.key === 'ArrowUp' ? 1 : -1)
              }
            }}
          />
        ),
      )}
    </div>
  )
}
