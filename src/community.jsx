import React from 'react'
import {
  BookOpen,
  Radio,
  Search,
  Orbit,
  ArrowUpRight,
  BadgeCheck,
  ShieldCheck,
  Flag,
  ExternalLink,
} from 'lucide-react'
import { useApp, useData, Page, Status, Avatar } from './common'

function WorkCard({ e }) {
  const { t } = useApp()
  const type = /文档|docs/i.test(e.title)
    ? 0
    : /重连|socket/i.test(e.title)
      ? 1
      : /检索|search/i.test(e.title)
        ? 2
        : e.id % 4
  const Icon = [BookOpen, Radio, Search, Orbit][type]
  return (
    <a className="work-card" href={'/work/' + e.id}>
      <div className={'jewel tone-' + type} aria-hidden="true">
        {e.preview || e.art ? (
          <img src={e.preview ? '/api/preview/' + e.preview : '/' + e.art + '.svg'} alt="" />
        ) : (
          <>
            <i />
            <b>
              <Icon size={44} strokeWidth={1.5} />
            </b>
            <span>✦</span>
          </>
        )}
      </div>
      <h3>{e.title}</h3>
      <p>{e.body}</p>
      <footer className="row">
        <Avatar user={e.user} size={22} />
        {e.user.name}
        {!!e.recognized && (
          <span className="row end">
            <BadgeCheck size={15} />
            {t('已采纳', 'Accepted')}
          </span>
        )}
      </footer>
    </a>
  )
}
export function Showcase() {
  const { t } = useApp(),
    { data } = useData('gallery')
  if (!data?.items.length) return null
  return (
    <section className="showcase">
      <div className="shelf-heading">
        <h2>{t('成果', 'Works')}</h2>
        <a className="row end" href="/gallery">
          {t('全部', 'All')}
          <ArrowUpRight size={15} />
        </a>
      </div>
      <div className="work-grid">
        {data.items.slice(0, 3).map((e) => (
          <WorkCard e={e} key={e.id} />
        ))}
      </div>
    </section>
  )
}
export function Gallery({ initial = '' }) {
  const { t } = useApp()
  const [tag, setTag] = React.useState(() => new URLSearchParams(location.search).get('tag') || '')
  const [offset, page] = React.useState(0)
  const [q, search] = React.useState(initial)
  const [term, apply] = React.useState(initial)
  React.useEffect(() => {
    const id = setTimeout(() => {
      apply(q)
      page(0)
    }, 220)
    return () => clearTimeout(id)
  }, [q])
  const { data, error } = useData(
    'gallery?offset=' + offset + '&q=' + encodeURIComponent(term) + '&tag=' + encodeURIComponent(tag),
  )
  return (
    <section className="collection">
      {tag && (
        <button
          onClick={() => {
            setTag('')
            page(0)
          }}
        >
          #{tag} ×
        </button>
      )}
      <input
        type="search"
        placeholder={t('搜索成果、方法或提示词', 'Search work, methods and prompts')}
        maxLength={120}
        value={q}
        onChange={(e) => search(e.target.value)}
      />
      {!data ? (
        <Status error={error} />
      ) : (
        <>
          <div className="work-grid">
            {data.items.map((e) => (
              <WorkCard key={e.id} e={e} />
            ))}
          </div>
          {!data.items.length && (
            <div className="empty">
              {term
                ? t('没有匹配的成果', 'No results')
                : t('这里将展示公开贡献', 'Public work will appear here.')}
            </div>
          )}
          {(data.more || offset > 0) && (
            <div className="paging row">
              <button disabled={!offset} onClick={() => page(offset - 12)}>
                {t('上一页', 'Previous')}
              </button>
              <button disabled={!data.more} onClick={() => page(offset + 12)}>
                {t('下一页', 'Next')}
              </button>
            </div>
          )}
        </>
      )}
    </section>
  )
}
export function Work({ id, Detail }) {
  const { data, error } = useData('work/' + encodeURIComponent(id))
  return data ? (
    <Detail id={data.post} selected={data.id} derived={data.derived} />
  ) : (
    <Page title="OwQ">
      <Status error={error} />
    </Page>
  )
}
export function Report({ act, id }) {
  const { t, auth, run } = useApp()
  const [open, set] = React.useState(false)
  return open ? (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        const reason = e.currentTarget.reason.value
        run(
          async () => {
            await act('report', { id, reason })
            set(false)
          },
          t('已收到举报', 'Report received'),
        )
      }}
    >
      <input
        name="reason"
        required
        minLength={2}
        maxLength={500}
        placeholder={t('举报理由，仅供复核', 'Reason for review')}
      />
      <button>{t('举报', 'Report')}</button>
      <button type="button" onClick={() => set(false)}>
        ×
      </button>
    </form>
  ) : (
    <button className="ico" title={t('举报', 'Report')} onClick={() => auth() && set(true)}>
      <Flag size={15} />
    </button>
  )
}
export { Guide as Transparency } from './credits'
