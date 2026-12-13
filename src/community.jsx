import React, { useEffect, useState, useRef } from 'react'
import { ArrowRight, Search, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  api,
  Avatar,
  Confirm,
  CopyButton,
  excerpt,
  External,
  Person,
  MessageLink,
  Reward,
  Save,
  split,
  Status,
  headline,
  useApp,
  useData,
  useDraft,
  When,
} from './common'
import { PRCard, PRPicker, RepoPicker, RepoTools, Escrow, Wallet } from './tools'
import { imageFile, Links, LinkEditor, Media, preview, Text, Markdown, useFiles } from './files'
const postPath = (id) => '/post/' + id
const workPath = (id) => '/work/' + id
const endpoint = (p) => 'posts/' + p.id + '/'
function Tags({ p }) {
  return (
    <div className="row wrap tags">
      {p.tags.map((tag) => (
        <a href={'/explore?tag=' + encodeURIComponent(tag)} key={tag}>
          #{tag}
        </a>
      ))}
    </div>
  )
}
export function Feed({ scope = 'explore', landing = false, inert = false, tag = '' }) {
  const { t } = useApp()
  const [tab, select] = useState(scope === 'gallery' ? 'works' : landing ? 'open' : 'all')
  const [term, type] = useState(''),
    [q, search] = useState(''),
    [sort, order] = useState(''),
    [offset, page] = useState(0)
  const feedRef = useRef(),
    searchRef = useRef()
  const works = tab === 'works',
    personal = scope === 'mine' || scope === 'saved'
  const title = landing
    ? t('社区动态', 'In the community')
    : {
        mine: t('我的协作', 'Workspace'),
        saved: t('我的收藏', 'Saved'),
        gallery: t('成果展厅', 'Gallery'),
      }[scope] || t('探索', 'Explore')
  const params = new URLSearchParams({
    scope,
    tag,
    q,
    offset,
    sort,
    tab,
    status: tab,
    recognized: landing ? '1' : '0',
  })
  const { data, error, loading } = useData((works ? 'gallery?' : 'posts?') + params, {
    keepPrevious: true,
  })
  const Heading = landing ? 'h2' : 'h1'
  useEffect(() => {
    const id = setTimeout(() => {
      search(term)
      page(0)
    }, 250)
    return () => clearTimeout(id)
  }, [term])
  useEffect(() => {
    if (landing) return
    function onKey(e) {
      if (
        e.key === '/' &&
        !e.altKey &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.isComposing &&
        !document.querySelector('.overlay') &&
        !e.target.closest('input,textarea,select,[contenteditable]')
      ) {
        e.preventDefault()
        searchRef.current?.focus()
      }
    }
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [landing])
  function turnPage(next) {
    page(next)
    if (feedRef.current && window.scrollY > feedRef.current.offsetTop) {
      const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
      feedRef.current.scrollIntoView({ behavior: reduce ? 'instant' : 'smooth' })
    }
  }
  return (
    <section
      ref={feedRef}
      inert={inert}
      data-loading={loading && !!data}
      className={'feed ' + (landing ? 'landing-feed' : '')}
    >
      <div className="row wrap heading">
        <Heading>{title}</Heading>
        {tag && (
          <a className="chip" href="/explore" aria-label={t('清除标签', 'Clear tag')}>
            #{tag} ×
          </a>
        )}
        {scope === 'mine' && (
          <a className="link" href="/saved">
            {t('我的收藏', 'Saved')}
          </a>
        )}
        {landing ? (
          <a className="push" href="/explore">
            {t('探索更多', 'Explore')} <ArrowRight size={16} />
          </a>
        ) : (
          <label className="row search">
            <Search size={16} />
            <input
              ref={searchRef}
              type="search"
              maxLength={120}
              placeholder={t('搜索需求、成果和方法 (/)', 'Search requests, work and methods (/)')}
              value={term}
              onChange={(e) => type(e.target.value)}
            />
          </label>
        )}
      </div>
      <div className="row tabs wrap">
        {[
          ['open', t('正在求助', 'Open')],
          ...(personal
            ? []
            : [['works', landing ? t('精选成果', 'Featured') : t('成果展厅', 'Gallery')]]),
          ['all', t('全部', 'All')],
          ...(landing
            ? []
            : [
                ['paid', t('悬赏', 'Bounties')],
                ['free', t('免费', 'Free')],
              ]),
        ].map(([key, label]) => (
          <button
            key={key}
            aria-pressed={tab === key}
            onClick={() => {
              select(key)
              page(0)
            }}
          >
            {label}
          </button>
        ))}
        {!landing && !works && (
          <select
            className="push"
            aria-label={t('排序', 'Sort')}
            value={sort}
            onChange={(e) => {
              order(e.target.value)
              page(0)
            }}
          >
            <option value="">{t('最新', 'Latest')}</option>
            <option value="hot">{t('热门', 'Popular')}</option>
            <option value="match">{t('为我匹配', 'For me')}</option>
            <option value="price">{t('预算', 'Budget')}</option>
          </select>
        )}
      </div>
      {!data ? (
        <Status error={error} />
      ) : (
        <>
          {!data.items.length && (
            <p className="empty">
              {t('这里还没有内容。', 'Nothing here yet.')}{' '}
              <a href="/" className="link">
                {t('提出需求', 'Ask for help')}
              </a>
            </p>
          )}
          <div className={works ? 'grid' : ''}>
            {data.items.map((item) =>
              works ? <Tile key={item.id} e={item} /> : <Card key={item.id} p={item} />,
            )}
          </div>
          {(offset > 0 || data.more) && (
            <div className="row pages">
              <button disabled={!offset || loading} onClick={() => turnPage(offset - 12)}>
                <ChevronLeft size={16} />
                {t('上一页', 'Previous')}
              </button>
              <button disabled={!data.more || loading} onClick={() => turnPage(offset + 12)}>
                {t('下一页', 'Next')}
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
function Card({ p }) {
  const { t } = useApp()
  const previewText = excerpt(p.title, p.body)
  return (
    <article className="card row">
      <div className="grow">
        <div className="row wrap">
          <Person user={p.owner} />
          <When item={p} />
          <Reward p={p} />
          <div className="push">
            <Save p={p} />
          </div>
        </div>
        <h3>
          <a href={postPath(p.id)}>{p.title}</a>
        </h3>
        {previewText && <p className="excerpt">{previewText}</p>}
        <div className="row wrap">
          <Tags p={p} />
          <small>
            {p.works} {t('成果', 'works')} · {p.comments} {t('讨论', 'comments')}
          </small>
        </div>
      </div>
      {p.preview && (
        <a href={postPath(p.id)}>
          <img className="thumb" loading="lazy" src={preview(p.preview)} alt={p.title} />
        </a>
      )}
    </article>
  )
}
function Tile({ e }) {
  const { t } = useApp()
  const f = e.files.find(imageFile)
  return (
    <article>
      <a href={workPath(e.id)}>
        {f ? (
          <img loading="lazy" className="art" alt={e.title} src={preview(f.id)} />
        ) : (
          <div className="art text-art">{headline(e.body).slice(0, 100)}</div>
        )}
        <h3>{e.title}</h3>
        {(!!e.hasLinks || !!e.hasPR) && (
          <small>
            {[e.hasPR ? 'GitHub PR' : '', e.hasLinks ? t('附有链接', 'Links') : '']
              .filter(Boolean)
              .join(' · ')}
          </small>
        )}
      </a>
      <div className="row wrap">
        <Person user={e.user} />
        <MessageLink user={e.user} post={e.post} />
      </div>
    </article>
  )
}
function Edit({ p, event, done }) {
  const { act, t, home, busy } = useApp()
  const [links, setLinks] = useState(p.links || [])
  const linkEditor = useRef(),
    formRef = useRef()
  const [price, setPrice] = useState(p.price || '')
  const [mode, setMode] = useState(p.mode === 'escrow' ? 'escrow' : 'direct')
  const editable = !event && p.state === 'open'
  return (
    <form
      ref={formRef}
      className="fields"
      onSubmit={(ev) => {
        ev.preventDefault()
        const d = Object.fromEntries(new FormData(ev.target))
        if (event) d.id = event.id
        else {
          d.tags = split(d.tags)
          if (editable) {
            d.links = linkEditor.current.collect()
            if (!d.links) return
            if (!p.rewardLocked) {
              d.price = Number(price)
              d.mode = d.price ? mode : 'free'
              if (d.mode === 'escrow') d.currency = 'USD'
              if (!d.price) d.terms = ''
            }
          }
        }
        act(async () => {
          await api(endpoint(p) + 'edit', d)
          done()
        })
      }}
    >
      {!event && <input name="title" required maxLength={120} defaultValue={p.title} />}
      <textarea
        name="body"
        rows={5}
        required
        maxLength={12000}
        defaultValue={(event || p).body}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) {
            e.preventDefault()
            formRef.current?.requestSubmit()
          }
        }}
      />
      {!event && (
        <>
          <input name="tags" placeholder={t('标签', 'Tags')} defaultValue={p.tags.join(', ')} />
          {editable && (
            <>
              <div className="row wrap">
                <LinkEditor ref={linkEditor} value={links} onChange={setLinks} />
              </div>
              {p.repoLocked ? (
                <small>
                  {p.repo} · {t('已有 PR，仓库已锁定', 'Repository locked by a PR')}
                </small>
              ) : (
                home.github && <RepoPicker field={{ name: 'repo', defaultValue: p.repo }} />
              )}
              {p.rewardLocked ? (
                <div className="soft">
                  <Reward p={p} />{' '}
                  <small>
                    {p.mode === 'escrow'
                      ? t('已托管，悬赏与验收说明已锁定', 'Escrow has locked the reward and criteria')
                      : t(
                          '已采纳，悬赏与验收说明已锁定',
                          'Acceptance has locked the reward and criteria',
                        )}
                  </small>
                  {p.terms && <p>{p.terms}</p>}
                </div>
              ) : (
                <>
                  <div className="row wrap edit-reward">
                    <select
                      name="currency"
                      aria-label={t('币种', 'Currency')}
                      disabled={mode === 'escrow'}
                      key={mode}
                      defaultValue={mode === 'escrow' ? 'USD' : p.currency}
                    >
                      <option>USD</option>
                      <option>CNY</option>
                    </select>
                    <input
                      type="number"
                      aria-label={t('预算', 'Budget')}
                      value={price}
                      onChange={(ev) => setPrice(ev.target.value)}
                      min="1"
                      max={mode === 'escrow' ? 100000 : 10000000}
                      placeholder={t('悬赏金额 · 留空免费', 'Budget · blank for free')}
                    />
                    {home.escrow && !!price && (
                      <select
                        aria-label={t('结算方式', 'Settlement')}
                        value={mode}
                        onChange={(ev) => setMode(ev.target.value)}
                      >
                        <option value="direct">{t('自主结算', 'Settle directly')}</option>
                        <option value="escrow">
                          {t('测试托管', 'Test escrow')} · {home.escrow}
                        </option>
                      </select>
                    )}
                  </div>
                  {price && (
                    <input
                      name="terms"
                      placeholder={t('一句话验收说明', 'Acceptance criteria')}
                      required
                      defaultValue={p.terms}
                      maxLength={500}
                    />
                  )}
                  {price && mode === 'escrow' && (
                    <>
                      <small>
                        {t(
                          '仅限测试，保存后金额和条款将锁定。',
                          'Test only. Saving locks the amount and terms.',
                        )}
                      </small>
                      <Wallet />
                    </>
                  )}
                </>
              )}
            </>
          )}
        </>
      )}
      <div className="row">
        <button className="primary" disabled={busy}>
          {t('保存', 'Save')}
        </button>
        <button type="button" onClick={done}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    </form>
  )
}
function Report({ p, event }) {
  const { t, act, toast, busy } = useApp()
  const [open, set] = useState(false)
  return open ? (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        const reason = e.currentTarget.reason.value.trim()
        if (!reason) return
        act(async () => {
          await api(endpoint(p) + 'report', { id: event?.id, reason })
          set(false)
          toast(t('举报已提交', 'Report sent'))
        })
      }}
    >
      <input
        name="reason"
        required
        autoFocus
        aria-label={t('举报原因', 'Reason')}
        placeholder={t('举报原因', 'Reason')}
        maxLength={500}
      />
      <button disabled={busy}>{t('提交举报', 'Report')}</button>
      <button type="button" onClick={() => set(false)}>
        {t('取消', 'Cancel')}
      </button>
    </form>
  ) : (
    <button type="button" onClick={() => set(true)}>
      {t('举报', 'Report')}
    </button>
  )
}
function Invitations({ p }) {
  const { t, act } = useApp()
  const [url, set] = useState(''),
    [name, type] = useState('')
  return (
    <details>
      <summary>{t('邀请与成员', 'Invitations & members')}</summary>
      <div className="stack">
        {p.state === 'open' && (
          <>
            {' '}
            <small>
              {t(
                '持链接并登录即可加入。重置后旧链接失效，已加入成员不受影响。',
                'Anyone with this link can sign in to join. Resetting keeps existing members.',
              )}
            </small>
            <div className="row wrap">
              <Confirm
                run={() =>
                  act(async () =>
                    set(location.origin + (await api(endpoint(p) + 'invite-link', {})).path),
                  )
                }
              >
                {t('生成或重置邀请链接', 'Create or reset invitation link')}
              </Confirm>
              {url && <CopyButton value={url} />}
            </div>
            {url && <code>{url}</code>}
            <div className="row">
              <input
                placeholder={t('用户名', 'Username')}
                value={name}
                onChange={(e) => type(e.target.value)}
              />
              <button
                onClick={() =>
                  act(async () => {
                    await api(endpoint(p) + 'invite', { name })
                    type('')
                  })
                }
              >
                {t('邀请', 'Invite')}
              </button>
            </div>
          </>
        )}
        {p.members.map((m) => (
          <div className="row" key={m.id}>
            <Person user={m} />
            <Confirm run={() => act(() => api(endpoint(p) + 'remove', { id: m.id }))}>
              {t('移除', 'Remove')}
            </Confirm>
          </div>
        ))}
      </div>
    </details>
  )
}
function Share({ p, event }) {
  const { t, en } = useApp()
  const path = (p.private ? '' : en ? '/en' : '/zh') + (event ? workPath(event.id) : postPath(p.id))
  return <CopyButton value={location.origin + path}>{t('复制链接', 'Copy link')}</CopyButton>
}
export function Detail({ id }) {
  const { data: p, error } = useData('posts/' + id)
  const { me, t, act, go, home, resuming } = useApp()
  const [reply, quote] = useState(null)
  const [edit, set] = useState(false),
    [compose, open] = useState(resuming?.kind === 'submit' ? {} : false)
  useEffect(() => {
    document.title = p?.title ? p?.title + ' · OwQ' : 'OwQ'
  }, [p?.title])
  useEffect(() => {
    if (!p || !/^#entry-\d+$/.test(location.hash)) return
    const node = document.getElementById(location.hash.slice(1))
    if (!node) return
    const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches
    node.scrollIntoView({ block: 'center', behavior: reduce ? 'instant' : 'smooth' })
    node.animate([{ backgroundColor: '#ebe9ff', offset: 0.45 }, { backgroundColor: 'transparent' }], {
      duration: 1600,
      fill: 'backwards',
    })
  }, [p?.id])
  if (!p) return <Status error={error} />
  const owner = me?.id === p.owner.id,
    active = p.state === 'open'
  const works = p.events.filter((e) => e.kind === 'submit'),
    comments = p.events.filter((e) => e.kind === 'comment')
  function remix(e) {
    open({ parent: e.id })
  }
  return (
    <div className="detail">
      {history.state?.published && (
        <div className="notice row wrap">
          {t('已发布。有人提交成果时会通知你。', 'Published. We’ll notify you of new work.')}
          <Share p={p} />
        </div>
      )}
      <div className="row wrap">
        <Person user={p.owner} />
        <MessageLink user={p.owner} post={p.id} />
        <When item={p} />
        <Reward p={p} />
        <div className="push">
          <Save p={p} />
        </div>
      </div>
      {edit ? (
        <Edit p={p} done={() => set(false)} />
      ) : (
        <>
          <h1>{p.title}</h1>
          <Tags p={p} />
          {p.title !== p.body || (!p.private && home.ai) ? <Text p={p} /> : null}
        </>
      )}
      {(!edit || !active) && p.terms && (
        <p className="note">
          {p.terms} {p.mode !== 'escrow' && t(' · 站外自主结算', ' · Settled off-site')}
        </p>
      )}
      {(!edit || !active) && <Links items={p.links} />}
      {p.repo && (!edit || !active) && <RepoTools key={p.repo} p={p} />}
      {p.mode === 'escrow' && p.order && <Escrow p={p} works={works} />}
      <Media files={p.files} />
      <div className="row wrap tools">
        {!history.state?.published && <Share p={p} />}
        {owner ? (
          <>
            <button onClick={() => set(!edit)}>{t('编辑 / 补充说明', 'Edit / Add details')}</button>
            {active && (!p.order || ['paid', 'cancelled', 'refunded'].includes(p.order.state)) && (
              <Confirm run={() => act(() => api(endpoint(p) + 'close', {}))}>
                {t('结束需求', 'Close request')}
              </Confirm>
            )}
            {!works.length && !p.order && (
              <Confirm
                run={() =>
                  act(async () => {
                    await api(endpoint(p) + 'delete', {})
                    go('/mine')
                  })
                }
              >
                {t('删除需求', 'Delete request')}
              </Confirm>
            )}
          </>
        ) : (
          <>
            {active && !p.joined && (
              <button
                onClick={() => act(() => api(endpoint(p) + 'join', {}), { kind: 'join', post: p.id })}
              >
                {t('参与协作', 'Join')}
              </button>
            )}
            {p.joined && <small>{t('已参与', 'Joined')}</small>}
            <Report p={p} />
          </>
        )}
      </div>
      {owner && !!p.private && <Invitations p={p} />}
      <section className="section" id="work">
        <div className="row wrap">
          <h2>
            {t('成果', 'Work')} · {works.length}
          </h2>
          <CopyButton
            className="chip"
            value={[
              p.title,
              p.title === p.body ? '' : p.body,
              p.terms,
              p.repo && 'https://github.com/' + p.repo,
              ...(p.links || []),
              t(
                '直接给出可验证的成果，省略客套和长篇方法总结。',
                'Return a verifiable result. Skip greetings and lengthy methodology.',
              ),
            ]
              .filter(Boolean)
              .join('\n\n')}
          >
            {t('复制给我的 AI', 'Copy for my AI')}
          </CopyButton>
          {!owner && active && (
            <button className="primary push" onClick={() => open(compose ? false : {})}>
              {compose ? t('收起', 'Collapse') : t('提交成果', 'Submit work')}
            </button>
          )}
        </div>
        {!owner && active && <Contribution p={p} kind="submit" compose={compose} open={open} />}
        {!works.length && !compose && (
          <p className="empty">
            {t('第一份成果会出现在这里。', 'The first contribution will appear here.')}
          </p>
        )}
        {works.map((e) => (
          <Entry quote={quote} key={e.id} p={p} e={e} remix={remix} />
        ))}
      </section>
      <section className="section">
        <h2>
          {t('讨论', 'Discussion')} · {comments.length}
        </h2>
        {comments.map((e) => (
          <Entry quote={quote} key={e.id} e={e} p={p} />
        ))}
        {active && <Contribution p={p} kind="comment" compose reply={reply} quote={quote} />}
      </section>
    </div>
  )
}
function Contribution({ p, kind, compose, open, reply, quote }) {
  const { t, act, me, home, toast, busy, resuming, consume } = useApp()
  const submit = kind === 'submit'
  const canBind = home.github && me?.login && p.repo && !p.project?.demo
  const [d, change] = useDraft('owq:' + p.id + ':' + kind + ':' + (me?.id || 'guest'), {})
  const pending = resuming?.kind === kind && resuming.post === p.id && resuming.key === d.key
  const f = useFiles(() => change({ key: undefined }), pending ? resuming.files : []),
    ref = useRef()
  React.useLayoutEffect(() => {
    if (compose?.parent) change({ parent: compose.parent, key: undefined })
    if (compose && submit) ref.current?.focus()
  }, [compose])
  useEffect(() => {
    if (!pending) return
    consume()
    if (me && !resuming.cancelled) send()
  }, [])
  React.useLayoutEffect(() => {
    if (reply) {
      change({ replyTo: reply.id, key: undefined })
      ref.current?.focus()
    }
  }, [reply])
  const links = d.links ?? (d.link ? [d.link] : [])
  const target = p.events?.find((e) => e.id === d.replyTo)

  const linkEditor = useRef()
  if (!compose)
    return d.body ? (
      <button className="link" onClick={() => open({})}>
        {t('继续草稿', 'Resume draft')}
      </button>
    ) : null
  function send(ev) {
    ev?.preventDefault()
    if (!d.body?.trim()) return toast(t('请填写内容', 'Please enter your message'))
    const clean = linkEditor.current.collect()
    if (!clean) return
    const key = crypto.getRandomValues(new Uint32Array(4)).join('-')
    if (!me) change({ key })
    const data = { body: d.body, links: clean }
    if (submit)
      Object.assign(data, { parent: d.parent, pr: d.pr === null || !canBind ? null : d.pr || undefined })
    else data.replyTo = target?.id
    act(
      async () => {
        await api(endpoint(p) + kind, data, f.files)
        f.clear()
        change(null)
        open?.(false)
        quote?.(null)
        toast(t('已提交', 'Sent'))
      },
      { kind, key, post: p.id, files: f.files },
    )
  }
  return (
    <form className="contribution fields" onSubmit={send} {...f.handlers}>
      {target && (
        <button
          type="button"
          className="citation"
          onClick={() => {
            quote(null)
            change({ replyTo: undefined, key: undefined })
          }}
        >
          {t('回复', 'Reply')} @{target.user.name} · {target.body.slice(0, 90)} ×
        </button>
      )}
      {d.parent && (
        <button type="button" onClick={() => change({ parent: undefined, key: undefined })}>
          {t('基于成果', 'Based on')} #{d.parent} ×
        </button>
      )}
      <textarea
        required
        ref={ref}
        readOnly={busy}
        value={d.body || ''}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && (e.ctrlKey || e.metaKey) && !e.nativeEvent.isComposing) send(e)
        }}
        onChange={(ev) => {
          const body = ev.target.value
          const match =
            submit &&
            canBind &&
            body.match(/https:\/\/github\.com\/([\w-]+\/[\w.-]+)\/pull\/(\d+)(?=$|[/?#\s)\],.])/i)
          const number = match && match[1].toLowerCase() === p.repo.toLowerCase() ? +match[2] : null
          change({
            body,
            key: undefined,
            pr: number === d.skip ? null : number || (d.auto ? undefined : d.pr),
            auto: !!number && number !== d.skip,
          })
        }}
        maxLength={12000}
        placeholder={
          submit ? t('介绍你的成果…', 'Describe your work…') : t('加入讨论…', 'Join the discussion…')
        }
      />
      {f.list}
      {submit && p.project && (
        <PRPicker
          key={p.repo}
          p={p}
          value={d.pr}
          onChange={(pr) => change({ pr, auto: false, skip: pr ? undefined : d.pr, key: undefined })}
        />
      )}
      <div className="row wrap accessories">
        {f.picker}
        <LinkEditor
          ref={linkEditor}
          value={links}
          onChange={(links) => change({ links, key: undefined })}
        />
        <span className="row push">
          <small className="shortcut">Ctrl / ⌘ + Enter</small>
          <button className="primary" disabled={busy}>
            {submit ? t('确认提交', 'Publish work') : t('发送', 'Send')}
          </button>
        </span>
      </div>
    </form>
  )
}
function Thanks({ p, e }) {
  const { t, act, me } = useApp()
  const a = e.accepted
  const owner = me?.id === p.owner.id
  if (p.mode === 'escrow') return <strong>{t('已采纳', 'Accepted')}</strong>
  const acknowledge = (key) => act(() => api(endpoint(p) + key, { id: e.id }))
  return (
    <div className="thanks stack">
      <div className="row wrap">
        <strong>{t('已采纳', 'Accepted')}</strong>
        {e.tipLinks.map((url) => (
          <External key={url} url={url}>
            {t('打赏', 'Tip')} · {new URL(url).hostname}
          </External>
        ))}
      </div>
      {owner && e.contact && (
        <p>
          {t('私密收款说明', 'Private instructions')} · {e.contact}
        </p>
      )}
      {(!!p.price || e.tipLinks.length > 0 || a.thanked || owner) && (
        <div className="row wrap">
          <small>
            {t('站外自主结算', 'Settled off-site')} ·{' '}
            {a.received
              ? t('已收到', 'Received')
              : a.thanked
                ? t('已致谢，待确认', 'Sent, awaiting confirmation')
                : t('双方自行联系', 'Arrange directly')}
          </small>
          {owner && !a.thanked && (
            <Confirm run={() => acknowledge('thank')}>{t('已致谢 / 已支付', 'Mark as sent')}</Confirm>
          )}
          {me?.id === e.user.id && !!a.thanked && !a.received && (
            <Confirm run={() => acknowledge('receive')}>{t('已收到', 'Mark as received')}</Confirm>
          )}
        </div>
      )}
    </div>
  )
}
function Entry({ e, p, remix, quote, standalone = false }) {
  const { me, t, act, go } = useApp()
  const [edit, set] = useState(false)
  const work = e.kind === 'submit',
    mine = e.user.id === me?.id,
    owner = me?.id === p.owner.id
  const k = e.knowledge
  return (
    <article id={'entry-' + e.id} className={'entry ' + (work ? 'work' : 'comment')}>
      <div className="row wrap">
        <Person user={e.user} />
        <MessageLink user={e.user} post={p.id} />
        <When item={e} />
        {work && (
          <a className="push link" href={workPath(e.id)}>
            {e.stage === 'step' ? t('阶段成果', 'Milestone') : t('成果', 'Work')} #{e.id}
          </a>
        )}
      </div>
      {e.reply && (
        <button
          type="button"
          className="citation"
          onClick={() => {
            const node = document.getElementById('entry-' + e.reply.id)
            if (!node) return
            const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
            node.scrollIntoView({ block: 'center', behavior: reduce ? 'instant' : 'smooth' })
            node.animate(
              [{ backgroundColor: '#ebe9ff', offset: 0.45 }, { backgroundColor: 'transparent' }],
              { duration: 1600, fill: 'backwards' },
            )
          }}
        >
          {t('回复', 'Reply')} @{e.reply.name} · #{e.reply.id} {headline(e.reply.body)}
        </button>
      )}
      {e.sources.map((s) => (
        <a className="link" key={s.id} href={workPath(s.id)}>
          {t('基于成果', 'Based on')} #{s.id}{' '}
        </a>
      ))}
      <Media files={e.files} original={work ? p.files.find(imageFile) : null} />
      {edit ? (
        <Edit p={p} event={e} done={() => set(false)} />
      ) : work ? (
        <Text p={p} event={e} />
      ) : (
        <Markdown body={e.body} />
      )}
      <Links items={e.links} />
      {e.pr && <PRCard p={p} e={e} />}
      {k && (
        <details>
          <summary>{t('工具、提示词与方法', 'Tools, prompt & process')}</summary>
          <p>{k.tools?.join(' · ')}</p>
          {k.prompt && (
            <>
              <pre>{k.prompt}</pre>
              <CopyButton value={k.prompt} />
            </>
          )}
          {k.method && <Markdown body={k.method} />}
          {k.lessons && <Markdown body={k.lessons} />}
        </details>
      )}
      {e.accepted && <Thanks p={p} e={e} />}
      <div className="tools row wrap">
        {quote && p.state === 'open' && <button onClick={() => quote(e)}>{t('回复', 'Reply')}</button>}
        {work && <Share p={p} event={e} />}
        {work && owner && !e.accepted && (
          <Confirm run={() => act(() => api(endpoint(p) + 'accept', { id: e.id }))}>
            {t('采纳成果', 'Accept work')}
          </Confirm>
        )}
        {work && !owner && p.state === 'open' && (
          <button onClick={() => remix(e)}>{t('接着完善', 'Remix')}</button>
        )}
        {mine ? (
          <>
            <button onClick={() => set(!edit)}>{t('编辑', 'Edit')}</button>
            {!e.accepted && (
              <Confirm
                run={() =>
                  act(async () => {
                    await api(endpoint(p) + 'delete', { id: e.id })
                    if (standalone) go(postPath(p.id))
                  })
                }
              >
                {t('删除', 'Delete')}
              </Confirm>
            )}
          </>
        ) : (
          <Report p={p} event={e} />
        )}
      </div>
    </article>
  )
}
export function Work({ id }) {
  const { data: e, error } = useData('work/' + id)
  const { t, resuming } = useApp()
  const [compose, open] = useState(resuming?.kind === 'submit' ? {} : false)
  useEffect(() => {
    document.title = e?.request.title ? e?.request.title + ' · OwQ' : 'OwQ'
  }, [e?.request.title])
  if (!e) return <Status error={error} />
  const p = e.request
  return (
    <div className="detail">
      <a className="link" href={postPath(p.id)}>
        ← {t('查看需求', 'View request')}
      </a>
      <h1>{p.title}</h1>
      <Entry p={p} e={e} standalone remix={() => open({ parent: e.id })} />
      {compose && <Contribution p={p} kind="submit" compose={compose} open={open} />}
      {e.derived.length > 0 && (
        <div className="row wrap">
          {t('衍生成果', 'Remixes')}
          {e.derived.map((r) => (
            <a className="link" key={r.id} href={workPath(r.id)}>
              #{r.id}
            </a>
          ))}
        </div>
      )}
    </div>
  )
}
export function Profile({ id }) {
  const { data: d, error } = useData('users/' + id)
  const { t, me } = useApp()
  useEffect(() => {
    document.title = d?.name ? d?.name + ' · OwQ' : 'OwQ'
  }, [d?.name])
  if (!d) return <Status error={error} />
  const tools = split(d.tools || '')
  return (
    <div className="stack narrow">
      <div className="row wrap profile-head">
        <Avatar user={d} />
        <h1>{d.name}</h1>
        {d.login && <External url={'https://github.com/' + d.login}>@{d.login}</External>}
        <MessageLink user={d} />
        {d.id === me?.id && (
          <a className="link push" href="/settings">
            {t('编辑资料', 'Edit profile')}
          </a>
        )}
      </div>
      <details>
        <summary>
          {t('信用分', 'Credit')} · {d.trust.total} / 1000
        </summary>
        <div className="trust-grid">
          {Object.entries(d.trust.parts).map(([key, value]) => (
            <React.Fragment key={key}>
              <span>
                {
                  {
                    base: t('基础分', 'Base'),
                    github: t('GitHub 验证', 'Verified GitHub'),
                    accepted: t('不同发布者采纳', 'Distinct owners'),
                    completed: t('已完成需求的不同贡献者', 'Contributors on completed requests'),
                    merged: t('已合并 PR', 'Merged PRs'),
                    paid: t('托管付款', 'Escrow paid'),
                    received: t('托管收款', 'Escrow received'),
                    moderation: t('人工隐藏', 'Moderation'),
                    breach: t('复核违约', 'Reviewed breach'),
                  }[key]
                }
                {d.trust.counts[key] != null ? ' × ' + d.trust.counts[key] : ''}
              </span>
              <span>
                {value > 0 ? '+' : ''}
                {value}
              </span>
            </React.Fragment>
          ))}
        </div>
        <a href="/about" className="link">
          {t('计分规则', 'Scoring rules')}
        </a>
      </details>
      {d.bio && <p>{d.bio}</p>}
      {tools.length > 0 && (
        <div className="row wrap tool-tags">
          {tools.map((tool) => (
            <span className="chip" key={tool}>
              {tool}
            </span>
          ))}
        </div>
      )}
      {d.links.length > 0 && (
        <div className="row wrap sources">
          {d.links.map((url) => (
            <External url={url} key={url} />
          ))}
        </div>
      )}
      <h2>{t('协作履历', 'Collaborations')}</h2>
      {d.history.length ? (
        d.history.map((r) => (
          <div className="row wrap" key={r.id}>
            <a href={workPath(r.id)}>
              {r.title} #{r.id}
            </a>
            <small>
              {r.owner.name} → {r.user.name} ·{' '}
              {r.received
                ? t('站外双方已确认', 'Confirmed off-site')
                : r.thanked
                  ? t('站外已致谢', 'Sent off-site')
                  : t('已采纳', 'Accepted')}
            </small>
          </div>
        ))
      ) : (
        <small className="empty-inline">{t('暂无公开协作记录', 'No public collaborations yet')}</small>
      )}
      <h2>{t('公开成果', 'Public work')}</h2>
      {d.works.length ? (
        d.works.map((r) => (
          <a key={r.id} href={workPath(r.id)}>
            {r.title} #{r.id}
          </a>
        ))
      ) : (
        <small className="empty-inline">{t('暂无公开成果', 'No public work yet')}</small>
      )}
      <h2>{t('发布的需求', 'Requests')}</h2>
      {d.posts.length ? (
        d.posts.map((r) => (
          <a key={r.id} href={postPath(r.id)}>
            {r.title}
          </a>
        ))
      ) : (
        <small className="empty-inline">{t('暂无公开需求', 'No public requests yet')}</small>
      )}
    </div>
  )
}
export function Inbox() {
  const { data, error } = useData('notifications')
  const { t, execute } = useApp()
  const initialSeen = useRef(null)
  if (data && initialSeen.current === null) initialSeen.current = data.seen ?? 0
  const newest = data?.items[0]?.id
  useEffect(() => {
    if (newest && newest > (data?.seen ?? 0)) execute(() => api('seen', { id: newest }))
  }, [newest])
  const labels = {
    comment: t('新回复', 'New reply'),
    submit: t('新成果', 'New work'),
    invite: t('受邀协作', 'Invitation'),
    accept: t('成果已采纳', 'Accepted'),
    thank: t('对方已致谢', 'Sent off-site'),
    receive: t('对方已收到', 'Received'),
  }
  return (
    <div className="stack narrow">
      <h1>{t('通知', 'Notifications')}</h1>
      {!data ? (
        <Status error={error} />
      ) : data.items.length ? (
        data.items.map((n) => (
          <a
            key={n.id}
            className="row wrap inbox-item"
            href={postPath(n.post) + (n.event ? '#entry-' + n.event : '')}
          >
            {n.id > (initialSeen.current ?? 0) && <span className="unread-dot" aria-hidden="true" />}
            <strong>{labels[n.kind]}</strong>
            <span className="grow">{n.title}</span>
            <When item={n} />
          </a>
        ))
      ) : (
        <p className="empty-inline">{t('暂无通知', 'No notifications yet')}</p>
      )}
    </div>
  )
}
export function About() {
  const { t } = useApp()
  return (
    <section className="narrow stack">
      <h1>{t('关于与协作规则', 'About & rules')}</h1>
      <p>
        {t(
          '任何人都可以提出需求。世界各地的人用自己喜欢的 AI 工具，一起把想法变成现实。',
          'A place where anyone can ask for anything, and people use AI to make it happen.',
        )}
      </p>
      <h2>{t('一起创造', 'Create together')}</h2>
      <p>
        {t(
          '可以直接提交多个方案，分享提示词，或基于他人成果继续完善。尊重原作者，复用前请确认授权。',
          'Submit alternatives, share prompts or remix existing work. Credit creators and check usage rights first.',
        )}
      </p>
      <h2>{t('信用分怎么算', 'Credit rules')}</h2>
      <p>
        {t(
          '信用分公开透明供双方合作参考，不限制新用户正常发需求或参与协作。初始 100 分，范围 0–1000。当前通过 GitHub 验证加 20 分，不叠加。',
          'For reference only. Everyone can post and contribute. Start at 100, bounded to 0–1000. A linked, verified GitHub account adds 20 once.',
        )}
      </p>
      <p>
        {t(
          '只统计公开有效记录。各项得分为权重乘以数量的平方根，分别向下取整。采纳你的不同需求方权重 15，已结束需求中你采纳的不同贡献者 10，已核实合并且去重的 PR 12，已确认托管付款和收款按不同对方各 8。当前托管均为测试记录，站外自报不计分。',
          'Only public valid evidence counts. For each category round down weight × √count. Distinct accepting owners 15, distinct accepted contributors on completed requests 10, unique verified merged PRs 12, confirmed escrow payments and receipts 8 each per distinct counterparty. Escrow is simulated or testnet only. Self-reports do not count.',
        )}
      </p>
      <p>
        {t(
          '发布后不足 15 秒即采纳、两人互相采纳、三人闭环采纳、同一对用户在 24 小时内采纳至少 4 个不同需求、多人共用收款钱包，相关记录均不加分。同一作者重复成果（合并比对正文、链接、PR 和截图摘要）、复用同一仓库 PR 只保留首条资格。每条经人工审核隐藏的内容扣 20，复核确认恶意违约每单扣 50。撤销处理后恢复，AI 不扣分。',
          'Acceptance within less than 15 seconds of posting, two- or three-person acceptance cycles, four distinct requests recognized by the same pair within 24 hours and shared payout wallets disqualify all affected records. Repeated work by one author (matching text, links, PR and image hashes) and reused repository PRs keep only the first eligible record. Human moderation costs 20 per hidden item and reviewed malicious default 50 per order. Reversals restore points. AI never subtracts credit.',
        )}
      </p>
      <h2>{t('尊重隐私', 'Respect privacy')}</h2>
      <p>
        {t(
          '公开内容可被搜索和翻译。请勿在公开内容里留下私密信息。邀请链接只分享给信任的人。',
          'Public work can be indexed and translated. Keep sensitive data out of public posts. Share invitations only with people you trust.',
        )}
      </p>
      <h2>{t('免费互助与悬赏', 'Free help & rewards')}</h2>
      <p>
        {t(
          '默认免费。预算和验收说明由发布者提供，自主结算由双方私聊商定。可选托管只支持沙盒和测试网，请勿使用真实资金。采纳、奖励和结束协作分别操作。',
          'Help is free by default. Discuss rewards directly and settle off-site. Optional escrow is for testing only. Acceptance, awards and closure are separate.',
        )}
      </p>
    </section>
  )
}
