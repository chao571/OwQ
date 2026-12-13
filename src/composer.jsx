import React, { useState, useRef, useEffect, useEffectEvent } from 'react'
import { ArrowLeft, ArrowUp, Paperclip, Coins, Tags, Globe, LockKeyhole, PencilLine } from 'lucide-react'
import { Files, useFiles } from './files'
import { api, useApp, Git, Confirm } from './common'
import { FaceSwitch } from './face'
import { read, store, freshKey, GithubLogin } from './session'

const issueURL = /^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/\d+\/?(?:[?#].*)?$/i
function Repository({ draft, change, close, importIssue, action }) {
  const { home, t, notify } = useApp()
  const [list, set] = useState([]),
    [more, next] = useState(0)
  const connected = home.githubEnabled && home.me?.login
  function load(page) {
    api('github/repos?page=' + page)
      .then((r) => {
        set((old) => [...old, ...r.items])
        next(r.more ? page + 1 : 0)
      })
      .catch((e) => notify(e.message))
  }
  useEffect(() => {
    if (connected) load(1)
  }, [connected])
  return (
    <div className="flow compact">
      <input
        autoFocus
        placeholder="owner/repo"
        value={draft.repo}
        onChange={(e) => change({ repo: e.target.value })}
      />
      {connected ? (
        <div className="repos">
          {list
            .filter((r) => r.name.toLowerCase().includes(draft.repo.toLowerCase()))
            .map((r) => (
              <button
                key={r.id}
                onClick={() => {
                  change({ repo: r.name, private: draft.private || r.private })
                  close()
                }}
              >
                <Git size={15} />
                {r.name}
                {r.private && <LockKeyhole size={14} />}
                <small className="end">
                  {r.language} · {r.default_branch} · ★ {r.stars}
                </small>
              </button>
            ))}
          {more > 0 && <button onClick={() => load(more)}>{t('更多仓库', 'More repositories')}</button>}
        </div>
      ) : home.githubEnabled ? (
        <GithubLogin action={action}>
          {home.me ? t('关联 GitHub', 'Connect GitHub') : undefined}
        </GithubLogin>
      ) : (
        <small>
          {t('本站未配置 GitHub App，可添加外部链接。', 'GitHub App unavailable. Add a link instead.')}
        </small>
      )}
      <input
        type="url"
        value={draft.link}
        placeholder={t('参考链接或 GitHub Issue 地址', 'Reference or GitHub Issue URL')}
        onChange={(e) => change({ link: e.target.value })}
      />
      <textarea
        rows={2}
        placeholder={t('更多链接，每行一条', 'More links, one per line')}
        value={draft.references || ''}
        onChange={(e) => change({ references: e.target.value })}
      />
      {connected && issueURL.test(draft.link) && (
        <button className="link" onClick={() => importIssue(draft.link)}>
          {t('导入 Issue', 'Import issue')}
        </button>
      )}
    </div>
  )
}
const empty = {
  body: '',
  title: '',
  tags: '',
  link: '',
  repo: '',
  private: false,
  price: '',
  terms: '',
  mode: 'free',
}
const examples = [
  [
    '将流式接口的断线重连做成可复现的集成测试，覆盖重复事件与乱序。',
    'Build reproducible tests for reconnects with duplicate and out-of-order events.',
  ],
  [
    '对比两种中文文档检索方案，给出召回率、延迟和失败样本。',
    'Compare two Chinese retrieval methods with recall, latency and failure cases.',
  ],
  [
    '为低视力用户重新设计数据图例，交付可编辑矢量文件和对比度报告。',
    'Redesign the legend for low vision, including vectors and contrast checks.',
  ],
]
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
    picker = useRef(),
    prev = useRef(-1)
  const filled = !!draft.body.trim(),
    paid = draft.mode !== 'free'
  const dirty =
    draft.references ||
    files.length ||
    draft.attached ||
    Object.keys(empty).some((k) => draft[k] !== empty[k])
  const action = { draft, files }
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
    input.current.focus({ preventScroll: true })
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
  function inspire() {
    let i = Math.floor(Math.random() * examples.length)
    if (prev.current === i) i = (i + 1) % examples.length
    prev.current = i
    change({ body: t(...examples[i]) })
    focus()
  }
  const onPage = useEffectEvent((e) => {
    if (busy || document.querySelector('dialog[open]')) return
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
    if (home.me?.login && issueURL.test(text)) {
      e.preventDefault()
      importIssue(text)
    }
  }
  function publish(signed = false) {
    const body = draft.body.trim()
    if (body.length < 2) return invalid(t('请至少写两个字', 'Write at least two characters'))
    if (draft.attached && !files.length)
      return invalid(t('请重选附件或移除附件提示', 'Reattach files or dismiss the reminder'))
    if (
      paid &&
      (!draft.terms.trim() ||
        !Number.isInteger(+draft.price) ||
        +draft.price < 1 ||
        +draft.price > (draft.mode === 'direct' ? 10000000 : 100000))
    ) {
      show('reward')
      return invalid(t('请填写整数金额及验收标准', 'Enter a whole amount and criteria'))
    }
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
            title:
              draft.title.trim() ||
              Array.from(
                body.split(/\n|(?<=[。！？])/, 1)[0].trim().length >= 2
                  ? body.split(/\n|(?<=[。！？])/, 1)[0]
                  : body,
              )
                .slice(0, 60)
                .join(''),
            link: draft.link,
            links: (draft.references || '')
              .split('\n')
              .map((x) => x.trim())
              .filter(Boolean),
            currency: draft.mode === 'direct' ? draft.currency || 'USD' : 'USD',
            repo: draft.repo,
            tags: draft.tags
              .split(/[,，]/)
              .map((x) => x.trim())
              .filter(Boolean),
            private: draft.private,
            mode: draft.mode,
            price: +draft.price,
            terms: draft.terms,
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
  function polish() {
    const body = draft.body.trim()
    if (body.length < 2) return invalid(t('先写下你的想法吧', 'Start with your idea'))
    const perform = () =>
      run(async () => {
        const result = await api('polish', { body, en })
        change({ body: result.text })
        focus()
      })
    if (auth(perform, action)) perform()
  }
  const field = (name) => ({
    name,
    value: draft[name],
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
            : paid
              ? 'budget'
              : 'listening'
  return (
    <>
      <button className="back-community" inert={!composing} disabled={busy} onClick={leave}>
        <ArrowLeft size={15} />
        {t('返回社区', 'Back to community')} {!dirty && <kbd>Esc</kbd>}
      </button>
      <section
        className="studio"
        data-private={composing && draft.private}
        data-budget={composing && paid}
      >
        <div className="intro">
          <FaceSwitch
            expression={state}
            composing={composing}
            filled={filled}
            disabled={busy}
            repo={() => show('github')}
            polish={home.ai && !draft.private ? polish : null}
            inspire={inspire}
          />
          <div className="headline" inert={composing}>
            <div>
              <h1>{t('今天想一起做什么？', 'What can we do together?')}</h1>
            </div>
          </div>
        </div>
        <div
          className={'composer' + (drag ? ' dragging' : '')}
          onClick={(e) => {
            if (e.target === e.currentTarget) focus()
          }}
          onPaste={busy ? (e) => e.preventDefault() : paste}
        >
          {drag && <div className="drop-target">{t('松开添加附件', 'Drop to attach')}</div>}
          <textarea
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
          <button
            inert={composing}
            className="pencil"
            aria-label={t('开始创作', 'Write')}
            onClick={focus}
          >
            <PencilLine size={18} />
          </button>
          <div className="drawer" inert={!composing || busy}>
            <div>
              <div className="attachments wrap">
                <Files files={files} setFiles={setFiles} />
                {draft.attached && !files.length && (
                  <button onClick={() => change({ attached: false })}>
                    {t('附件需重选', 'Reattach files')} ×
                  </button>
                )}
                {draft.repo && (
                  <button onClick={() => toggle('github')}>
                    <Git size={14} />
                    <span>{draft.repo}</span>
                  </button>
                )}
                {draft.title && (
                  <button onClick={() => toggle('meta')}>
                    <span>{draft.title}</span>
                  </button>
                )}
              </div>
              {panel && (
                <div className="content flow compact fields">
                  {panel === 'github' ? (
                    <Repository
                      action={action}
                      draft={draft}
                      change={change}
                      importIssue={importIssue}
                      close={() => show('')}
                    />
                  ) : panel === 'meta' ? (
                    <>
                      <input {...field('title')} maxLength={120} placeholder={t('自定标题', 'Title')} />
                      <input
                        {...field('tags')}
                        placeholder={t('标签，用逗号分隔，最多 6 个', 'Up to 6 tags, comma separated')}
                      />
                    </>
                  ) : (
                    <>
                      <div className="row">
                        {draft.mode === 'direct' && (
                          <select
                            value={draft.currency || 'USD'}
                            aria-label={t('币种', 'Currency')}
                            onChange={(e) => change({ currency: e.target.value })}
                          >
                            <option>USD</option>
                            <option>CNY</option>
                          </select>
                        )}
                        <select {...field('mode')}>
                          <option value="direct">{t('自主交易', 'Direct')}</option>
                          {home.escrow && (
                            <option value="escrow">{t('平台担保（测试）', 'Escrow (test)')}</option>
                          )}
                        </select>
                        <input
                          type="number"
                          min="1"
                          max={draft.mode === 'direct' ? 10000000 : 100000}
                          placeholder={draft.mode === 'direct' ? draft.currency || 'USD' : 'USD'}
                          {...field('price')}
                        />
                        <button
                          onClick={() => {
                            change({ mode: 'free', price: '', terms: '' })
                            show('')
                          }}
                        >
                          {t('免费', 'Free')}
                        </button>
                      </div>
                      <input
                        {...field('terms')}
                        maxLength={500}
                        placeholder={t('验收标准', 'Acceptance criteria')}
                      />
                      <small>
                        {draft.mode === 'direct'
                          ? t('双方自行结算', 'Arrange payment directly')
                          : home.sandbox
                            ? t('沙盒模拟担保，不涉及真实资金', 'Simulated funds only')
                            : home.me?.wallet || (
                                <a href="/account">{t('先验证退款钱包', 'Verify a refund wallet')}</a>
                              )}
                      </small>
                    </>
                  )}
                </div>
              )}
              <div className="actions row">
                <input
                  type="file"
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
                  title={t('添加附件', 'Attach files')}
                  onClick={() => picker.current.click()}
                >
                  <Paperclip size={18} />
                </button>
                <button
                  aria-expanded={panel === 'github'}
                  title={t('仓库与链接', 'Repository and link')}
                  onClick={() => toggle('github')}
                >
                  <Git />
                  <span>GitHub</span>
                </button>
                <button
                  aria-expanded={panel === 'meta'}
                  title={t('标题与标签', 'Title and tags')}
                  onClick={() => toggle('meta')}
                >
                  <Tags size={17} />
                  <span>{t('标题与标签', 'Title & tags')}</span>
                </button>
                <button
                  className="bounty"
                  aria-expanded={panel === 'reward'}
                  onClick={() => {
                    if (!paid) change({ mode: 'direct' })
                    toggle('reward')
                  }}
                >
                  <Coins size={17} />
                  {draft.price
                    ? (draft.mode === 'direct' && draft.currency === 'CNY' ? '¥' : '$') + draft.price
                    : t('添加悬赏', 'Bounty')}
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
                <button className="send" title={t('发布需求', 'Post request')} onClick={() => publish()}>
                  <ArrowUp size={21} />
                </button>
              </div>
            </div>
          </div>
        </div>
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
