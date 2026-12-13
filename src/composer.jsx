import React, { useState, useRef, useEffect, useEffectEvent } from 'react'
import {
  ArrowUp,
  Globe,
  LockKeyhole,
  Coins,
  SlidersHorizontal,
  Sparkles,
  ArrowLeft,
  PencilLine,
} from 'lucide-react'
import { api, headline, useApp, useDraft, split } from './common'
import { FaceSwitch } from './face'
import { RepoPicker, Wallet } from './tools'
import { useFiles, LinkEditor } from './files'
const empty = {
  title: '',
  tags: '',
  body: '',
  private: false,
  price: '',
  terms: '',
  currency: 'USD',
  repo: '',
  link: '',
  links: [],
  mode: 'direct',
}
export function Composer({ composing, switchMode }) {
  const { t, act, go, home, toast, paused, resuming, consume } = useApp()
  const [d, save] = useDraft('owq:request:' + (home.me?.id || 'guest'), empty)
  const [panel, show] = useState('')
  const [drag, dragging] = useState(false)
  const [feedback, signal] = useState('')
  const [working, work] = useState(false)
  const input = useRef(),
    timer = useRef(),
    previous = useRef(-1)
  const change = (fields) => save({ ...fields, key: undefined })
  const f = useFiles(
    (files) => change({ attached: files.length > 0 }),
    d.key && d.key === resuming?.key ? resuming.files : [],
  )
  const filled = !!d.body.trim()
  const dirty = !!(
    filled ||
    d.title ||
    d.price ||
    d.tags ||
    d.terms ||
    d.repo ||
    d.link ||
    d.links?.length ||
    d.private ||
    d.attached ||
    f.files.length
  )
  const motion = !paused && !matchMedia('(prefers-reduced-motion: reduce)').matches
  const canPolish = home.ai && !d.private
  function expression() {
    if (!composing) return 'idle'
    if (feedback) return feedback
    if (working) return 'thinking'
    if (d.private) return 'private'
    if (drag) return 'attentive'
    return +d.price > 0 ? 'budget' : 'listening'
  }
  function enter() {
    switchMode(true)
    if (window.scrollY > 30) window.scrollTo({ top: 0, behavior: 'instant' })
  }
  function focus() {
    enter()
    input.current.focus({ preventScroll: true })
  }
  function leave() {
    if (working) return
    show('')
    dragging(false)
    clearTimeout(timer.current)
    signal('')
    input.current.blur()
    switchMode(false)
  }
  function pulse(state) {
    clearTimeout(timer.current)
    signal(state)
    timer.current = setTimeout(() => signal(''), 420)
  }
  useEffect(() => () => clearTimeout(timer.current), [])
  // Listen beyond the input so a drop anywhere can start a draft.
  const handlePage = useEffectEvent((e) => {
    const blocked = working || document.querySelector('.overlay')
    if (e.type === 'keydown') {
      if (blocked || e.isComposing || e.defaultPrevented) return
      if (e.key === 'Escape' && composing && !dirty) leave()
      if (
        e.key === '/' &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.target.closest('input,textarea,select,[contenteditable]')
      ) {
        e.preventDefault()
        focus()
      }
    } else if (e.type === 'click') {
      if (
        composing &&
        !dirty &&
        !blocked &&
        !e.target.closest('button,a,.companion,.composer,.overlay,footer')
      )
        leave()
    } else if (e.type === 'dragenter' || e.type === 'dragover') {
      if (!e.dataTransfer.types.includes('Files')) return
      e.preventDefault()
      if (!blocked && !drag) {
        enter()
        dragging(true)
      }
    } else {
      if (e.type === 'dragleave' && e.relatedTarget) return
      dragging(false)
      if (e.type === 'drop' && e.dataTransfer.files.length) {
        e.preventDefault()
        if (blocked) return
        f.add(e.dataTransfer.files)
        focus()
      }
    }
  })
  useEffect(() => {
    const events = ['keydown', 'click', 'dragenter', 'dragover', 'dragleave', 'drop', 'dragend']
    for (const event of events) document.addEventListener(event, handlePage)
    return () => {
      for (const event of events) document.removeEventListener(event, handlePage)
    }
  }, [])
  useEffect(() => {
    const screen = window.visualViewport
    if (!composing || !screen) return
    const box = input.current.parentElement
    const fit = () => box.style.setProperty('--visible-height', screen.height + 'px')
    fit()
    screen.addEventListener('resize', fit)
    return () => screen.removeEventListener('resize', fit)
  }, [composing])
  const field = (name) => ({ value: d[name], onChange: (e) => change({ [name]: e.target.value }) })
  const toggle = (key) => show(panel === key ? '' : key)
  function invalid(message) {
    pulse('shake')
    toast(message)
    focus()
  }
  const linkEditor = useRef()
  async function importIssue(e) {
    if (working) return
    const url = e.clipboardData.getData('text').trim()
    if (!home.me?.login || !/^https:\/\/github\.com\/[\w-]+\/[\w.-]+\/issues\/\d+\/?$/i.test(url)) return
    e.preventDefault()
    if (d.links?.filter((v) => v.trim()).length >= 8 && !d.links.includes(url))
      return invalid(t('最多 8 条链接，请先移除一条。', 'Remove a link before importing another.'))
    work(true)
    try {
      const issue = await api('github/issue?url=' + encodeURIComponent(url))
      change({
        title: d.title || issue.title,
        body: d.body.trim() ? d.body + '\n\n' + issue.body : issue.body,
        repo: issue.repo,
        private: d.private || issue.private,
        links: [...new Set([...(d.links || []).filter((v) => v.trim()), url])],
      })
      show('more')
    } catch (err) {
      toast(err.message)
      change({ body: d.body + '\n' + url })
    } finally {
      work(false)
    }
  }
  function run(kind) {
    if (working) return
    const body = d.body.trim()
    if (!body) return invalid(t('先写下你的想法吧', 'Start with your idea'))
    if (kind === 'polish' && (body.length < 2 || body.length > 8000))
      return invalid(t('润色需要 2 到 8000 个字', 'Use 2–8,000 characters to polish'))
    if (
      kind === 'publish' &&
      d.price &&
      (!d.terms.trim() || +d.price < 1 || +d.price > 10000000 || !Number.isInteger(+d.price))
    ) {
      show('budget')
      return invalid(
        t('请填写正整数预算和验收说明', 'Add a whole-number budget and acceptance criteria'),
      )
    }
    if (
      kind === 'publish' &&
      d.mode === 'escrow' &&
      d.price &&
      home.escrow === 'shkeeper-test' &&
      !home.wallet
    ) {
      show('budget')
      return invalid(t('请先登录并签名验证退款钱包', 'Sign in and verify your refund wallet'))
    }
    if (d.attached && !f.files.length)
      return invalid(t('请重新添加附件，或移除附件提示', 'Reattach your files or dismiss the reminder'))
    const links = kind === 'publish' ? linkEditor.current.collect() : []
    if (!links) return
    const key = d.key || crypto.getRandomValues(new Uint32Array(4)).join('-')
    save({ key })
    act(
      async () => {
        clearTimeout(timer.current)
        signal('')
        work(true)
        try {
          if (kind === 'polish') {
            const result = await api('polish', { body })
            change({ body: result.text })
            return
          }
          const draft = Object.fromEntries(Object.keys(empty).map((name) => [name, d[name]]))
          const { id } = await api(
            'posts',
            {
              ...draft,
              links,
              link: '',
              mode: d.price ? d.mode : 'direct',
              body,
              title: d.title.trim() || (headline(body) || body).slice(0, 110),
              price: Number(d.price),
              tags: split(d.tags),
            },
            f.files,
            key,
          )
          save(null)
          f.clear()
          signal('celebrate')
          if (motion) await new Promise((resolve) => setTimeout(resolve, 340))
          go('/post/' + id, { published: true })
        } finally {
          work(false)
        }
      },
      { kind, key, files: f.files },
    )
  }
  useEffect(() => {
    if (!resuming?.key || !home.me) return
    consume()
    if (
      !resuming.cancelled &&
      d.key === resuming.key &&
      (resuming.kind === 'publish' || (resuming.kind === 'polish' && canPolish))
    )
      run(resuming.kind)
  }, [])
  const submit = () => run('publish')
  const polish = () => run('polish')
  const examples = [
    [
      t('修复一张老照片', 'Restore a photo'),
      t(
        '老照片修复后总是变得不像本人。能否参考另外两张照片，保留原有的色调和表情？',
        'Help restore this photo while keeping its original colours and expressions.',
      ),
    ],
    [
      t('排查项目问题', 'Debug a project'),
      t(
        '项目在本地运行正常，上线后却偶尔丢数据。我已尝试过',
        'My app sometimes loses data in production. I have tried ',
      ),
    ],
    [
      t('设计一张海报', 'Design a poster'),
      t('帮我为周末的活动设计一张海报，主题是', 'Design a poster for a weekend event about '),
    ],
  ]
  function fill(body) {
    change({ body })
    focus()
  }
  function inspire() {
    let index = Math.floor(Math.random() * examples.length)
    if (index === previous.current) index = (index + 1) % examples.length
    previous.current = index
    fill(examples[index][1])
    pulse('attentive')
  }
  return (
    <>
      <button className="back-community" inert={!composing} disabled={working} onClick={leave}>
        <ArrowLeft size={16} />
        {t('返回社区', 'Back to community')}
        {!dirty && <kbd aria-hidden="true">Esc</kbd>}
      </button>
      <section
        className="hero"
        data-filled={filled}
        data-private={composing && d.private}
        data-budget={composing && +d.price > 0}
      >
        <FaceSwitch
          expression={expression()}
          composing={composing}
          filled={filled}
          inspire={inspire}
          polish={canPolish ? polish : null}
          disabled={working}
          onDismiss={focus}
        />
        <div className="intro" inert={composing}>
          <div>
            <h1>{t('今天想一起做什么？', 'What would you like to make happen?')}</h1>
            <p className="sub">
              {t(
                '一轮 AI 没解决的问题，找擅长用 AI 的人一起做',
                'When one prompt isn’t enough, find people who know how to help.',
              )}
            </p>
          </div>
        </div>
        <div
          className={'composer ' + (drag ? 'drag' : '')}
          aria-busy={working}
          onClick={(e) => {
            if (e.target === e.currentTarget) focus()
          }}
          onPaste={working ? (e) => e.preventDefault() : f.handlers.onPaste}
        >
          <textarea
            ref={input}
            {...field('body')}
            onPaste={importIssue}
            readOnly={working}
            rows={1}
            onFocus={enter}
            onClick={enter}
            aria-label={t('需求正文', 'Request')}
            maxLength={12000}
            placeholder={t('写下你需要的帮助…', 'Describe what you need…')}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) submit()
            }}
          />
          <button
            className="write-entry"
            inert={composing}
            onClick={focus}
            aria-label={t('开始创作', 'Start writing')}
          >
            <PencilLine size={19} />
          </button>
          <div className="drawer" inert={!composing || working}>
            <div>
              {f.files.length > 0 && <div className="attached">{f.list}</div>}
              {d.attached && !f.files.length && (
                <button className="chip" onClick={() => change({ attached: false })}>
                  {t('附件需重新选择', 'Reattach files')} ×
                </button>
              )}

              {panel === 'more' && (
                <div className="fields">
                  <input placeholder={t('自定标题', 'Title')} maxLength={120} {...field('title')} />
                  <input
                    placeholder={t('标签，用逗号分隔', 'Tags, comma-separated')}
                    {...field('tags')}
                  />
                  <small>
                    {t(
                      '代码请附 GitHub，大文件或源稿请附网盘链接。',
                      'Use GitHub for code and cloud storage for large files.',
                    )}
                  </small>
                  {home.github && <RepoPicker field={field('repo')} />}
                </div>
              )}
              {panel === 'budget' && (
                <div className="fields">
                  <div className="row">
                    <select
                      disabled={d.mode === 'escrow'}
                      aria-label={t('币种', 'Currency')}
                      {...field('currency')}
                    >
                      <option>USD</option>
                      <option>CNY</option>
                    </select>
                    <input
                      {...field('price')}
                      type="number"
                      min="1"
                      max="10000000"
                      placeholder={t('预算', 'Budget')}
                    />
                    <button
                      onClick={() => {
                        change({ price: '', terms: '', mode: 'direct' })
                        show('')
                      }}
                    >
                      {t('免费', 'Free')}
                    </button>
                  </div>
                  <input {...field('terms')} placeholder={t('一句话验收说明', 'Acceptance criteria')} />
                  {home.escrow && (
                    <select
                      aria-label={t('结算方式', 'Settlement')}
                      value={d.mode || 'direct'}
                      onChange={(e) =>
                        change({
                          mode: e.target.value,
                          currency: e.target.value === 'escrow' ? 'USD' : d.currency,
                        })
                      }
                    >
                      <option value="direct">{t('自主结算 · 私聊商定', 'Settle directly')}</option>
                      <option value="escrow">
                        {t('加密货币自动托管', 'Crypto escrow')} · SHKeeper {home.escrow}
                      </option>
                    </select>
                  )}
                  {d.mode === 'escrow' ? (
                    <>
                      <small>
                        {t(
                          '仅限测试，禁止转入真实资金。验收说明发布后固定。',
                          'Testing only. Never send real funds. Criteria are fixed after posting.',
                        )}
                      </small>
                      <Wallet />
                    </>
                  ) : (
                    <small>
                      {t(
                        '双方站外自主结算，平台不经手资金。',
                        'Settle directly off-site. OwQ does not handle money.',
                      )}
                    </small>
                  )}
                </div>
              )}
              <div className="row actions">
                {f.picker}
                <LinkEditor
                  ref={linkEditor}
                  value={d.links?.length ? d.links : d.link ? [d.link] : []}
                  onChange={(links) => change({ links, link: '' })}
                />
                <button
                  type="button"
                  aria-label={t('标题与标签', 'Title and tags')}
                  aria-expanded={panel === 'more'}
                  data-active={panel === 'more' || !!(d.title || d.tags || d.repo)}
                  title={t('标题与标签', 'Title and tags')}
                  onClick={() => toggle('more')}
                >
                  <SlidersHorizontal size={17} />
                  <span>{t('标题与标签', 'Title & tags')}</span>
                  <span className="short">{t('标题', 'Title')}</span>
                </button>
                <button
                  type="button"
                  aria-expanded={panel === 'budget'}
                  data-active={panel === 'budget' || !!d.price}
                  onClick={() => toggle('budget')}
                >
                  <Coins size={17} />
                  {d.price ? (d.currency === 'USD' ? '$' : '¥') + d.price : t('添加悬赏', 'Budget')}
                </button>
                {canPolish && (
                  <button title={t('发送给 AI 润色', 'Send to AI for polishing')} onClick={polish}>
                    <Sparkles size={17} />
                  </button>
                )}
                <button className="push" onClick={() => change({ private: !d.private })}>
                  {d.private ? <LockKeyhole size={16} /> : <Globe size={16} />}
                  {d.private ? t('私有', 'Private') : t('公开', 'Public')}
                </button>
                <button
                  className="primary send"
                  aria-label={t('发布需求', 'Post request')}
                  onClick={submit}
                >
                  <ArrowUp size={21} />
                </button>
              </div>
            </div>
          </div>
        </div>
        <div className="examples row wrap">
          {composing ? (
            <>
              <small>
                {drag
                  ? t('松手添加附件', 'Drop to attach')
                  : d.private
                    ? t('仅你和受邀成员可见', 'Only you and invited members can see this')
                    : t('文字草稿自动保存在此浏览器', 'Text saved in this browser')}
              </small>
              <small className="shortcut">
                {t('Ctrl / ⌘ + Enter 发布', 'Ctrl / ⌘ + Enter to post')}
              </small>
            </>
          ) : dirty ? (
            <button className="resume" onClick={focus}>
              {t('继续未完成的草稿', 'Resume draft')}
              {f.files.length > 0 && ' · ' + f.files.length + t(' 个附件', ' files')}
            </button>
          ) : (
            <>
              <small>{t('示例', 'Examples')}</small>
              {examples.map(([name, body]) => (
                <button key={name} className="chip" onClick={() => fill(body)}>
                  {name}
                </button>
              ))}
            </>
          )}
        </div>
      </section>
    </>
  )
}
