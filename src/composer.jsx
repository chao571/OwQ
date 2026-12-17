import { Cushion } from './cushion'
import { Editor } from './editor'
import { Fluid } from './fluid'
import React, { useState, useRef, useEffect, useEffectEvent } from 'react'
import { ArrowLeft, ArrowUp, Paperclip, Link2, X, Globe, LockKeyhole } from 'lucide-react'
import { Files, useFiles } from './files'
import { api, useApp, Git, Confirm } from './common'
import { FaceSwitch } from './face'
import { read, store, freshKey } from './session'

const issueURL = /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/\d+\/?(?:[?#].*)?$/i
function readShare(text) {
  const url = text.match(/https:\/\/[^\s<>"，。；、【】]+/i)?.[0].replace(/[.,;）)]+$/, '')
  if (!url || url.length > 2048) return
  try {
    const parsed = new URL(url)
    if (!parsed.hostname.includes('.') || parsed.username || parsed.password || parsed.port) return
    const code =
      text.match(/(?:提取码|访问码|访问密码|口令|密码|passcode)\s*[:：]?\s*([a-z0-9_-]{1,80})/i)?.[1] ||
      parsed.searchParams.get('pwd') ||
      ''
    return { url: parsed.href, access_code: code.slice(0, 80) }
  } catch {
    return
  }
}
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
  const { t, en, home, auth, run, go, notify, busy, resume, consume, menu, open } = useApp()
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
  const timer = useRef(),
    picker = useRef()
  const dirty =
    draft.references ||
    files.length ||
    draft.attached ||
    Object.keys(empty).some((k) =>
      k === 'links' ? draft.links?.length : (draft[k] ?? empty[k]) !== empty[k],
    )
  const resources = (draft.links || []).filter((item) => item.url)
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
    const next = { ...draft, ...fields, key: undefined }
    set(next)
    store(storage, next)
  }
  function setFiles(list) {
    attach(list)
    change({ attached: !!list.length })
  }
  const add = useFiles(files, setFiles)
  function enter() {
    mode(true)
    if (window.scrollY > 20) window.scrollTo(0, 0)
  }
  function focus() {
    enter()
    ;(input.current.parentElement.querySelector('.vditor-sv') ?? input.current).focus({
      preventScroll: true,
    })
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
      e.target.closest?.('.owq-helper') ||
      (e.key === 'Escape' && document.querySelector('#owq-tip:popover-open'))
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
      (e.target === input.current || e.target.closest('.owq-editor')) &&
      home.me?.login &&
      issueURL.test(text)
    ) {
      e.preventDefault()
      importIssue(text)
    }
  }
  function publish(signed = false) {
    if (draft.link?.trim() && !readShare(draft.link)) {
      show('github')
      return notify(t('请检查链接地址', 'Check the link'))
    }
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
              ...(draft.link?.trim() ? [readShare(draft.link)] : []),
              ...resources,
              ...(draft.references || '')
                .split('\n')
                .filter(Boolean)
                .map((url) => ({ url })),
            ],
            bounty: amount,
            repo: draft.repo,
            private: draft.private,
          },
          files,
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
              value={draft.body}
              change={(body) => change({ body })}
              disabled={busy}
              limit={8000}
              send={() => {
                if (!busy) publish()
              }}
              placeholder={t(
                '描述背景、目标和预期结果，支持 Markdown…',
                'Describe your goals in Markdown…',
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
                <Files files={files} setFiles={setFiles} />
                {draft.attached && !files.length && (
                  <button onClick={() => change({ attached: false })}>
                    {t('附件需重选', 'Reattach files')} ×
                  </button>
                )}
                {resources.map((item, i) => (
                  <button
                    className="attached-link"
                    key={item.url}
                    title={item.url}
                    aria-label={t('移除链接 ', 'Remove link ') + item.url}
                    onClick={() => change({ links: resources.filter((_, n) => n !== i) })}
                  >
                    <Link2 size={15} />
                    <span>{item.url.replace(/^https:\/\//i, '')}</span>
                    {item.access_code && (
                      <small>
                        {t('提取码 ', 'Code ')}
                        {item.access_code}
                      </small>
                    )}
                    <X size={14} />
                  </button>
                ))}
                {draft.repo && (
                  <button onClick={() => change({ repo: '' })}>
                    <Git size={14} />
                    <span>{draft.repo} ×</span>
                  </button>
                )}
              </div>
              {panel && (
                <div className="content flow compact fields">
                  {panel === 'github' ? (
                    <input
                      {...field('link')}
                      className="link-paste"
                      type="url"
                      autoFocus
                      autoComplete="off"
                      aria-label={t('粘贴链接', 'Paste link')}
                      placeholder={t('粘贴链接', 'Paste link')}
                      onPaste={(e) => {
                        e.preventDefault()
                        addLink(e.clipboardData.getData('text/plain'))
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                          e.preventDefault()
                          addLink(e.currentTarget.value)
                        }
                      }}
                    />
                  ) : (
                    <>
                      <div className="row">
                        <label>
                          {t('悬赏信用分', 'Bounty')}{' '}
                          <input
                            type="number"
                            min={home.rules.minimum}
                            max="1000000"
                            {...field('bounty')}
                            placeholder={String(home.rules.minimum)}
                          />
                        </label>
                      </div>
                      <small>
                        {t('发布时冻结，最低 ', 'Frozen on publish. Minimum ')}
                        {home.rules.minimum} · {t('可用 ', 'Available ')}
                        {home.me?.balance ?? home.rules.starter}
                      </small>
                    </>
                  )}
                </div>
              )}
              <div className="actions row">
                <input
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  multiple
                  hidden
                  ref={picker}
                  onChange={(e) => {
                    add(e.target.files)
                    e.target.value = ''
                  }}
                />
                <button
                  className="add"
                  title={t('添加图片', 'Attach images')}
                  onClick={() => picker.current.click()}
                >
                  <Paperclip size={18} />
                </button>
                <button
                  aria-expanded={panel === 'github'}
                  title={t('粘贴链接', 'Paste link')}
                  onClick={() => toggle('github')}
                >
                  <Link2 size={18} />
                  <span>{t('链接', 'Link')}</span>
                </button>
                <button
                  className="bounty"
                  aria-label={t('调整信用分', 'Set credits')}
                  aria-expanded={panel === 'reward'}
                  onClick={() => {
                    toggle('reward')
                  }}
                >
                  <Cushion name="coin" />
                  {draft.bounty || home.rules.minimum}
                </button>
                <button
                  className="end"
                  aria-pressed={draft.private}
                  disabled={draft.privateSource}
                  onClick={() => change({ private: !draft.private })}
                >
                  {draft.private ? <LockKeyhole size={15} /> : <Globe size={15} />}
                  {draft.private ? t('私有', 'Private') : t('公开', 'Public')}
                </button>
                <Fluid
                  className="send"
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
          {composing ? (
            draft.private && (
              <small>
                {t(
                  '仅你和受邀成员可见，外部资源需单独设权限。',
                  'Invite only. Protect external links separately.',
                )}
              </small>
            )
          ) : dirty ? (
            <>
              <button className="resume" onClick={focus}>
                {t('继续未完成的草稿', 'Resume draft')}
                {files.length ? ' · ' + files.length : ''}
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
