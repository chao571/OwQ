// Admin page: review queues, users, takedowns and the operator log.
import React, { useState } from 'react'
import { api, useApp, useData, Status, Page, Person, When } from './common'

const act = (path, action, extra = {}) => api('admin/' + path, { action, ...extra })

function Item({ row, children }) {
  const { t } = useApp()
  return (
    <div className="admin-item">
      <p>
        <a href={'/post/' + row.post}>
          {t('求助', 'Task')} #{row.post}
          {row.event ? ' / #' + row.event : ''}
        </a>{' '}
        {row.author && <Person user={row.author} size={20} />} · <When at={row.created} />
      </p>
      {row.title && <b>{row.title}</b>}
      {row.body && <blockquote>{row.body}</blockquote>}
      {row.reason && (
        <small>
          {t('理由', 'Reason')}: {row.reason}
        </small>
      )}
      <div className="wrap">
        {row.mine ? (
          <small>{t('自己的内容由其他管理员处理', 'Another admin handles your own content')}</small>
        ) : (
          children
        )}
      </div>
    </div>
  )
}

function Button({ label, onClick, danger }) {
  const { busy } = useApp()
  return (
    <button
      type="button"
      className={danger ? 'outline danger' : 'outline'}
      disabled={busy}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

function Users() {
  const { t, run, home } = useApp()
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const { data, error } = useData('admin/users?q=' + encodeURIComponent(query))
  return (
    <section className="flow compact">
      <h3>{t('用户管理', 'Users')}</h3>
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          setQuery(q)
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('用户名或 ID', 'Name or ID')}
        />
        <button className="outline">{t('搜索', 'Search')}</button>
      </form>
      {!data ? (
        <Status error={error} />
      ) : (
        data.users.map((u) => (
          <div key={u.id} className="admin-item">
            <p>
              <Person user={u} size={22} /> #{u.id} · {t('信用分', 'Credits')} {u.balance}
              {u.trusted && ' · ' + t('可信成员', 'Trusted')}
              {u.admin && ' · ' + t('管理员', 'Admin')}
              {u.banned && ' · ' + t('已封禁', 'Banned')}
            </p>
            {u.id !== home.me.id && (
              <div className="wrap">
                {!u.trusted && (
                  <Button
                    label={t('设为创始成员', 'Make founding member')}
                    onClick={() =>
                      run(() => act('users/' + u.id, 'seed'), t('已设为可信成员', 'Now trusted'))
                    }
                  />
                )}
                {!u.admin &&
                  (u.banned ? (
                    <Button
                      label={t('解封', 'Unban')}
                      onClick={() => run(() => act('users/' + u.id, 'unban'))}
                    />
                  ) : (
                    <Button
                      danger
                      label={t('封禁', 'Ban')}
                      onClick={() =>
                        confirm(
                          t('封禁后对方立即退出，认领和未结算的票作废。确定？', 'Ban this account now?'),
                        ) && run(() => act('users/' + u.id, 'ban'), t('已封禁', 'Banned'))
                      }
                    />
                  ))}
                {!u.banned &&
                  (u.admin ? (
                    <Button
                      label={t('撤销管理员', 'Remove admin')}
                      onClick={() => run(() => act('users/' + u.id, 'unadmin'))}
                    />
                  ) : (
                    <Button
                      label={t('设为管理员', 'Make admin')}
                      onClick={() =>
                        confirm(
                          t(
                            '管理员可以封号、下架和退款。确定？',
                            'Admins can ban, take down and refund. Continue?',
                          ),
                        ) && run(() => act('users/' + u.id, 'admin'))
                      }
                    />
                  ))}
              </div>
            )}
          </div>
        ))
      )}
    </section>
  )
}

function Takedown() {
  const { t, run } = useApp()
  const [post, setPost] = useState('')
  const [event, setEvent] = useState('')
  const valid = /^\d+$/.test(post) && /^\d*$/.test(event)
  return (
    <section className="flow compact">
      <h3>{t('下架与退款', 'Takedown and refund')}</h3>
      <div className="row">
        <input
          inputMode="numeric"
          value={post}
          onChange={(e) => setPost(e.target.value.trim())}
          placeholder={t('求助 ID', 'Task ID')}
        />
        <input
          inputMode="numeric"
          value={event}
          onChange={(e) => setEvent(e.target.value.trim())}
          placeholder={t('成果或评论 ID（可选）', 'Work or comment ID (optional)')}
        />
      </div>
      <div className="wrap">
        <Button
          danger
          label={t('立即下架', 'Take down now')}
          onClick={() =>
            valid &&
            run(
              () => act('posts/' + post, 'takedown', { event: +event || 0 }),
              t('已下架', 'Taken down'),
            )
          }
        />
        <Button
          label={t('退回悬赏', 'Refund bounties')}
          onClick={() => valid && run(() => act('posts/' + post, 'refund'), t('已退回', 'Refunded'))}
        />
      </div>
    </section>
  )
}

export function Admin() {
  const { t, run } = useApp()
  const { data, error } = useData('admin')
  if (!data) return <Page title={t('管理后台', 'Admin')}>{<Status error={error} />}</Page>
  const review = (id, action) => () => run(() => act('reports/' + id, action))
  const s = data.stats
  return (
    <Page title={t('管理后台', 'Admin')}>
      <div className="flow settings admin">
        <div className="admin-stats">
          {[
            [t('用户', 'Users'), s.users],
            [t('已封禁', 'Banned'), s.banned],
            [t('求助', 'Task'), s.posts],
            [t('已隐藏', 'Hidden'), s.hidden],
            [t('管理员', 'Admin'), s.admins],
          ].map(([label, n]) => (
            <div key={label}>
              <b>{n}</b>
              <small>{label}</small>
            </div>
          ))}
        </div>

        <section className="flow compact">
          <h3>
            {t('待复核内容', 'Credit reviews')} ({data.credit.length})
          </h3>
          {data.credit.map((r) => (
            <Item key={r.id} row={r}>
              <small>
                {t('有效票', 'Valid votes')} 👍 {r.votes.validUp} 👎 {r.votes.validDown}
                {r.appeal && ' · ' + t('申诉', 'Appeal') + ': ' + r.appeal}
              </small>
              <Button label={t('误判恢复', 'Restore')} onClick={review(r.id, 'clear')} />
              <Button
                label={t('低质量，不扣罚', 'Low quality, no penalty')}
                onClick={review(r.id, 'quality')}
              />
              {r.status === 'credit_review' && (
                <Button
                  danger
                  label={t('拟处罚', 'Propose penalty')}
                  onClick={review(r.id, 'propose')}
                />
              )}
              {r.canPenalize && (
                <Button
                  danger
                  label={t('确认处罚', 'Confirm penalty')}
                  onClick={review(r.id, 'penalize')}
                />
              )}
            </Item>
          ))}
        </section>

        <section className="flow compact">
          <h3>
            {t('举报', 'Reports')} ({data.reports.length})
          </h3>
          {data.reports.map((r) => (
            <Item key={r.id} row={r}>
              <Button label={t('驳回', 'Dismiss')} onClick={review(r.id, 'dismiss')} />
              <Button danger label={t('隐藏', 'Hide')} onClick={review(r.id, 'redact')} />
            </Item>
          ))}
        </section>

        <section className="flow compact">
          <h3>
            {t('申诉', 'Appeal')} ({data.appeals.length})
          </h3>
          {data.appeals.map((a) => (
            <Item key={a.id} row={a}>
              <Button label={t('恢复内容', 'Restore content')} onClick={review(a.report, 'restore')} />
              <Button label={t('维持原判', 'Upheld')} onClick={review(a.report, 'uphold')} />
            </Item>
          ))}
        </section>

        {!!data.dm.length && (
          <section className="flow compact">
            <h3>{t('私信举报', 'Message reports')}</h3>
            {data.dm.map((d) => (
              <div key={d.id} className="admin-item">
                <p>
                  <Person user={d.sender} size={20} /> · <When at={d.created} />
                </p>
                <blockquote>{d.body}</blockquote>
                <small>
                  {t('理由', 'Reason')}: {d.reason}
                </small>
                <div className="wrap">
                  {d.hidden ? (
                    <Button
                      label={t('恢复内容', 'Restore content')}
                      onClick={() => run(() => act('dm/' + d.id, 'restore'))}
                    />
                  ) : (
                    <Button
                      danger
                      label={t('隐藏', 'Hide')}
                      onClick={() => run(() => act('dm/' + d.id, 'hide'))}
                    />
                  )}
                </div>
              </div>
            ))}
          </section>
        )}

        <Users />
        <Takedown />

        <details>
          <summary>{t('操作记录', 'Admin log')}</summary>
          {data.log.map((l) => (
            <p key={l.id} className="admin-log">
              <When at={l.created} /> · {l.admin ? l.admin.name : t('命令行', 'Command line')} ·{' '}
              {l.action} {l.target}
            </p>
          ))}
        </details>
      </div>
    </Page>
  )
}
