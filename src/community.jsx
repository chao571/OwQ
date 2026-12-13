import React, { useEffect, useState, useRef } from 'react'
import { ArrowRight, GitPullRequest, Search, ChevronLeft, ChevronRight } from 'lucide-react'
import {
  api,
  Confirm,
  CopyButton,
  External,
  Person,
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
import { imageFile, Media, preview, Text, Markdown, useFiles } from './files'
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
  const { data, error } = useData((works ? 'gallery?' : 'posts?') + params)
  const Heading = landing ? 'h2' : 'h1'
  useEffect(() => {
    const id = setTimeout(() => {
      search(term)
      page(0)
    }, 250)
    return () => clearTimeout(id)
  }, [term])
  return (
    <section inert={inert} className={'feed ' + (landing ? 'landing-feed' : '')}>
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
              type="search"
              maxLength={120}
              placeholder={t('搜索需求、成果和方法', 'Search requests, work and methods')}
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
              <button disabled={!offset} onClick={() => page(offset - 12)}>
                <ChevronLeft size={16} />
                {t('上一页', 'Previous')}
              </button>
              <button disabled={!data.more} onClick={() => page(offset + 12)}>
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
        {p.body !== p.title && <p className="excerpt">{headline(p.body)}</p>}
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
  const f = e.files.find(imageFile)
  return (
    <article>
      <a href={workPath(e.id)}>
        {f ? (
          <img loading="lazy" className="art" alt={e.title} src={preview(f.id)} />
        ) : (
          <div className="art text-art">{e.files[0]?.name || e.body.slice(0, 100)}</div>
        )}
        <h3>{e.title}</h3>
      </a>
      <Person user={e.user} />
    </article>
  )
}
function Edit({ p, event, done }) {
  const { act, t } = useApp()
  return (
    <form
      className="fields"
      onSubmit={(ev) => {
        ev.preventDefault()
        const d = Object.fromEntries(new FormData(ev.target))
        if (event) d.id = event.id
        else d.tags = split(d.tags)
        act(async () => {
          await api(endpoint(p) + 'edit', d)
          done()
        })
      }}
    >
      {!event && <input name="title" required maxLength={120} defaultValue={p.title} />}
      <textarea name="body" rows={5} required maxLength={12000} defaultValue={(event || p).body} />
      {!event && (
        <>
          <input name="tags" placeholder={t('标签', 'Tags')} defaultValue={p.tags.join(', ')} />
          {!!p.price && <input name="terms" required defaultValue={p.terms} maxLength={500} />}
        </>
      )}
      <div className="row">
        <button className="primary">{t('保存', 'Save')}</button>
        <button type="button" onClick={done}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    </form>
  )
}
function Report({ p, event }) {
  const { t, act, toast } = useApp()
  const [open, set] = useState(false)
  return open ? (
    <div className="row">
      <input
        aria-label={t('举报原因', 'Reason')}
        maxLength={500}
        onChange={(e) => set({ reason: e.target.value })}
      />
      <button
        onClick={() =>
          act(async () => {
            await api(endpoint(p) + 'report', { id: event?.id, reason: open.reason })
            set(false)
            toast(t('举报已提交', 'Report sent'))
          })
        }
      >
        {t('提交举报', 'Report')}
      </button>
      <button onClick={() => set(false)}>{t('取消', 'Cancel')}</button>
    </div>
  ) : (
    <button onClick={() => set(true)}>{t('举报', 'Report')}</button>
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
  const [edit, set] = useState(false),
    [compose, open] = useState(resuming?.kind === 'submit' ? {} : false)
  useEffect(() => {
    document.title = p?.title ? p?.title + ' · OwQ' : 'OwQ'
  }, [p?.title])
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
      {p.terms && (
        <p className="note">
          {p.terms} · {t('站外自主结算', 'Settled off-site')}
        </p>
      )}
      <External url={p.link} />
      {p.repo && (
        <div className="soft">
          <External url={'https://github.com/' + p.repo}>
            {p.repo} · {p.project?.language} ★ {p.project?.stars}
          </External>
        </div>
      )}
      <Media files={p.files} />
      <div className="row wrap tools">
        {!history.state?.published && <Share p={p} />}
        {owner ? (
          <>
            <button onClick={() => set(!edit)}>{t('编辑 / 补充说明', 'Edit / Add details')}</button>
            {active && (
              <Confirm run={() => act(() => api(endpoint(p) + 'close', {}))}>
                {t('结束需求', 'Close request')}
              </Confirm>
            )}
            {!works.length && (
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
        <div className="row">
          <h2>
            {t('成果', 'Work')} · {works.length}
          </h2>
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
          <Entry key={e.id} p={p} e={e} remix={remix} />
        ))}
      </section>
      <section className="section">
        <h2>
          {t('讨论', 'Discussion')} · {comments.length}
        </h2>
        {comments.map((e) => (
          <Entry key={e.id} e={e} p={p} />
        ))}
        {active && <Contribution p={p} kind="comment" compose />}
      </section>
    </div>
  )
}
function Contribution({ p, kind, compose, open }) {
  const { t, act, me, toast, resuming, consume } = useApp()
  const submit = kind === 'submit'
  const [d, change] = useDraft('owq:' + p.id + ':' + kind + ':' + (me?.id || 'guest'), {})
  const pending = resuming?.kind === kind && resuming.post === p.id && resuming.key === d.key
  const f = useFiles(() => change({ key: undefined }), pending ? resuming.files : []),
    ref = useRef()
  useEffect(() => {
    if (compose?.parent) change({ parent: compose.parent, key: undefined })
    if (compose && submit) ref.current?.focus()
  }, [compose])
  useEffect(() => {
    if (!pending) return
    consume()
    if (me && !resuming.cancelled) send()
  }, [])
  const field = (name) => ({
    value: d[name] || '',
    onChange: (e) => change({ [name]: e.target.value, key: undefined }),
  })
  if (!compose)
    return d.body ? (
      <button className="link" onClick={() => open({})}>
        {t('继续草稿', 'Resume draft')}
      </button>
    ) : null
  function send(ev) {
    ev?.preventDefault()
    const key = crypto.getRandomValues(new Uint32Array(4)).join('-')
    if (!me) change({ key })
    const data = { body: d.body, link: d.link }
    if (submit) {
      Object.assign(data, { stage: d.stage || 'solution', parent: d.parent, pr: d.pr || undefined })
      if (d.tools || d.method || d.prompt || d.lessons)
        data.knowledge = {
          tools: split(d.tools || ''),
          method: d.method,
          prompt: d.prompt,
          lessons: d.lessons,
        }
    }
    act(
      async () => {
        await api(endpoint(p) + kind, data, f.files)
        f.clear()
        change(null)
        open?.(false)
        toast(t('已提交', 'Sent'))
      },
      { kind, key, post: p.id, files: f.files },
    )
  }
  return (
    <form className="contribution fields" onSubmit={send} {...f.handlers}>
      {d.parent && (
        <button type="button" onClick={() => change({ parent: undefined, key: undefined })}>
          {t('基于成果', 'Based on')} #{d.parent} ×
        </button>
      )}
      <textarea
        required
        ref={ref}
        {...field('body')}
        maxLength={12000}
        placeholder={
          submit ? t('介绍你的成果…', 'Describe your work…') : t('加入讨论…', 'Join the discussion…')
        }
      />
      {f.list}
      <details>
        <summary>
          {submit
            ? t('分享工具、提示词与方法', 'Share tools, prompt and process')
            : t('附加链接', 'Add link')}
        </summary>
        <div className="fields">
          <input type="url" {...field('link')} placeholder="https://" />
          {submit && (
            <>
              <input
                {...field('tools')}
                placeholder={t('AI 工具，逗号分隔', 'AI tools, comma-separated')}
              />
              <textarea {...field('prompt')} placeholder="Prompt" maxLength={3000} />
              <textarea {...field('method')} placeholder={t('工作方法', 'Method')} maxLength={2000} />
              <textarea {...field('lessons')} placeholder={t('经验', 'Lessons')} maxLength={2000} />
              {p.project && <input type="number" min="1" placeholder="GitHub PR #" {...field('pr')} />}
            </>
          )}
        </div>
      </details>
      <div className="row">
        {f.picker}
        {submit && (
          <select {...field('stage')}>
            <option value="solution">{t('完整方案', 'Solution')}</option>
            <option value="step">{t('阶段成果', 'Milestone')}</option>
          </select>
        )}
        <button className="primary push">
          {submit ? t('确认提交', 'Publish work') : t('发送', 'Send')}
        </button>
      </div>
    </form>
  )
}
function Thanks({ p, e }) {
  const { t, act, me } = useApp()
  const a = e.accepted
  const owner = me?.id === p.owner.id
  const acknowledge = (key) => act(() => api(endpoint(p) + key, { id: e.id }))
  return (
    <div className="thanks stack">
      <div className="row wrap">
        <strong>{t('已采纳', 'Accepted')}</strong>
        {e.links.map((url) => (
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
      {(!!p.price || e.links.length > 0 || a.thanked || owner) && (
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
function Entry({ e, p, remix, standalone = false }) {
  const { me, t, act, go } = useApp()
  const [edit, set] = useState(false)
  const work = e.kind === 'submit',
    mine = e.user.id === me?.id,
    owner = me?.id === p.owner.id
  const k = e.knowledge
  return (
    <article className={'entry ' + (work ? 'work' : 'comment')}>
      <div className="row wrap">
        <Person user={e.user} />
        <When item={e} />
        {work && (
          <a className="push link" href={workPath(e.id)}>
            {e.stage === 'step' ? t('阶段成果', 'Milestone') : t('成果', 'Work')} #{e.id}
          </a>
        )}
      </div>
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
      <External url={e.link} />
      {e.pr && (
        <div className="soft row">
          <GitPullRequest size={18} />
          <External url={'https://github.com/' + p.repo + '/pull/' + e.pr.number}>
            PR #{e.pr.number} · {e.pr.state} · CI {e.pr.ci}
          </External>
        </div>
      )}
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
  return (
    <div className="stack narrow">
      <div className="row">
        <Person user={d} />
        {d.id === me?.id && (
          <a className="link push" href="/settings">
            {t('编辑资料', 'Edit profile')}
          </a>
        )}
      </div>
      <h1>{d.name}</h1>
      <p>{d.bio}</p>
      <small>{d.tools}</small>
      {d.links.map((url) => (
        <External url={url} key={url} />
      ))}
      <h2>{t('协作履历', 'Collaborations')}</h2>
      {d.history.map((r) => (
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
      ))}
      <h2>{t('公开成果', 'Public work')}</h2>
      {d.works.map((r) => (
        <a key={r.id} href={workPath(r.id)}>
          {r.title} #{r.id}
        </a>
      ))}
      <h2>{t('发布的需求', 'Requests')}</h2>
      {d.posts.map((r) => (
        <a key={r.id} href={postPath(r.id)}>
          {r.title}
        </a>
      ))}
    </div>
  )
}
export function Inbox() {
  const { data, error } = useData('notifications')
  const { t, execute } = useApp()
  const newest = data?.items[0]?.id
  useEffect(() => {
    if (newest) execute(() => api('seen', { id: newest }))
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
          <a key={n.id} href={postPath(n.post)}>
            {labels[n.kind]} · {n.title}
          </a>
        ))
      ) : (
        t('暂无通知', 'No notifications yet')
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
          '默认免费。预算和验收说明由发布者提供，双方自行商定报酬并在站外结算。确认记录由成员自行填写，OwQ 不经手款项。',
          'Help is free by default. Discuss rewards directly and settle off-site. Confirmations are self-reported. OwQ never handles funds.',
        )}
      </p>
    </section>
  )
}
