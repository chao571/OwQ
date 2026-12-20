// Admin page: two-step sign-in first, then overview, content, people, reports, log and settings.
import React, { useMemo, useState } from 'react'
import qrcode from 'qrcode-generator'
import { api, useApp, useData, Status, Page, Person, Avatar, When } from './common'

const act = (path, action, extra = {}) => api('admin/' + path, { action, ...extra })

function Button({ label, onClick, danger, primary }) {
  const { busy } = useApp()
  return (
    <button
      type="button"
      className={primary ? 'primary' : danger ? 'outline danger' : 'outline'}
      disabled={busy}
      onClick={onClick}
    >
      {label}
    </button>
  )
}

function Badge({ state }) {
  const { t } = useApp()
  if (!state || state === 'visible') return null
  const label = {
    hidden: t('已隐藏', 'Hidden'),
    deleted: t('已删除', 'Deleted'),
    banned: t('已封禁', 'Banned'),
  }[state]
  return <span className={'admin-badge ' + state}>{label || state}</span>
}

function Name({ user }) {
  return (
    <span className="person">
      <Avatar user={user} size={20} />
      <b>{user.name}</b>
    </span>
  )
}

// ---- Two-step sign-in ----

function CodeForm({ path, label, onDone }) {
  const { t, run, busy } = useApp()
  const [code, setCode] = useState('')
  return (
    <form
      className="row mfa-code"
      onSubmit={(e) => {
        e.preventDefault()
        run(async () => {
          await api(path, { code })
          setCode('')
          onDone?.()
        })
      }}
    >
      <input
        value={code}
        onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
        inputMode="numeric"
        autoComplete="one-time-code"
        required
        autoFocus
        placeholder={t('6 位验证码', '6-digit code')}
        aria-label={t('验证码', 'Code')}
      />
      <button className="primary" disabled={busy || code.length !== 6}>
        {label}
      </button>
    </form>
  )
}

function Setup({ onDone, again }) {
  const { t, run } = useApp()
  const [made, setMade] = useState(null)
  const svg = useMemo(() => {
    if (!made) return ''
    const qr = qrcode(0, 'M')
    qr.addData(made.uri)
    qr.make()
    return qr.createSvgTag({ cellSize: 5, margin: 3, scalable: true })
  }, [made])
  return (
    <section className="flow compact mfa-setup">
      <h3>
        {again
          ? t('重新绑定验证器', 'Set up a new authenticator')
          : t('设置两步验证', 'Set up two-step sign-in')}
      </h3>
      <p>
        {t(
          '管理后台需要手机验证器。用 Google Authenticator（或其他验证器 App）扫描二维码，再输入它显示的 6 位数字。',
          'The admin pages need an authenticator. Scan the code with Google Authenticator or a similar app, then enter the 6 digits it shows.',
        )}
      </p>
      {!made ? (
        <div className="wrap">
          <Button
            primary
            label={t('生成二维码', 'Show QR code')}
            onClick={() => run(async () => setMade(await api('admin/mfa/setup', {})))}
          />
        </div>
      ) : (
        <>
          <div className="mfa-qr" dangerouslySetInnerHTML={{ __html: svg }} />
          <details>
            <summary>{t('无法扫码？手动输入密钥', 'Can’t scan? Enter the key by hand')}</summary>
            <p className="mfa-secret">{made.secret.replace(/(.{4})/g, '$1 ').trim()}</p>
            <small>
              {t('类型选“基于时间”。不要把密钥发给任何人。', 'Choose time-based. Never share this key.')}
            </small>
          </details>
          <CodeForm path="admin/mfa/enable" label={t('确认开启', 'Turn on')} onDone={onDone} />
          <small>
            {t(
              '手机丢失时，可按部署说明设置 ADMIN_MFA_RESET 重新绑定。',
              'If you lose the phone, ADMIN_MFA_RESET in the deploy guide lets you start over.',
            )}
          </small>
        </>
      )}
    </section>
  )
}

function Gate({ mfa, onDone }) {
  const { t } = useApp()
  return (
    <Page title={t('管理后台', 'Admin')}>
      <div className="flow settings admin">
        {mfa.enabled ? (
          <section className="flow compact">
            <h3>{t('输入验证码', 'Enter your code')}</h3>
            <p>
              {t(
                '打开手机上的验证器，输入 OwQ 的 6 位数字。',
                'Open your authenticator and enter the 6 digits for OwQ.',
              )}
            </p>
            <CodeForm path="admin/mfa/verify" label={t('进入后台', 'Continue')} onDone={onDone} />
          </section>
        ) : (
          <Setup onDone={onDone} />
        )}
      </div>
    </Page>
  )
}

// ---- Overview ----

function Overview({ data, go }) {
  const { t } = useApp()
  const s = data.stats
  const queues = [
    [t('用户举报', 'People reported'), data.people.length],
    [t('内容举报', 'Content reports'), data.reports.length],
    [t('信用复核', 'Credit reviews'), data.credit.length],
    [t('申诉', 'Appeals'), data.appeals.length],
    [t('私信举报', 'Message reports'), data.dm.filter((d) => !d.hidden).length],
  ].filter(([, n]) => n)
  return (
    <div className="flow">
      <div className="admin-stats">
        {[
          [t('用户', 'Users'), s.users],
          [t('已封禁', 'Banned'), s.banned],
          [t('求助', 'Requests'), s.posts],
          [t('24 小时新求助', 'New today'), s.today],
          [t('24 小时新成果', 'Works today'), s.works],
          [t('已隐藏', 'Hidden'), s.hidden],
          [t('已删除', 'Deleted'), s.deleted],
          [t('管理员', 'Admins'), s.admins],
        ].map(([label, n]) => (
          <div key={label}>
            <b>{n ?? 0}</b>
            <small>{label}</small>
          </div>
        ))}
      </div>
      <section className="flow compact">
        <h3>{t('待处理', 'Waiting')}</h3>
        {!queues.length ? (
          <small>{t('没有待处理的事项', 'Nothing waiting')}</small>
        ) : (
          <div className="wrap">
            {queues.map(([label, n]) => (
              <button key={label} type="button" className="outline" onClick={() => go('reports')}>
                {label} <b>{n}</b>
              </button>
            ))}
          </div>
        )}
      </section>
      <Log recent={data} />
    </div>
  )
}

// ---- Content ----

function Pager({ data, offset, size, set }) {
  const { t } = useApp()
  if (!data || (!offset && !data.more)) return null
  return (
    <div className="wrap">
      {offset > 0 && (
        <Button label={t('上一页', 'Previous')} onClick={() => set(Math.max(0, offset - size))} />
      )}
      {data.more && <Button label={t('下一页', 'Next')} onClick={() => set(offset + size)} />}
    </div>
  )
}

function Content() {
  const { t } = useApp()
  const [q, setQ] = useState('')
  const [query, setQuery] = useState({ q: '', filter: 'all', offset: 0 })
  const [open, setOpen] = useState(null)
  const { data, error } = useData(
    open
      ? null
      : 'admin/posts?q=' +
          encodeURIComponent(query.q) +
          '&filter=' +
          query.filter +
          '&offset=' +
          query.offset,
  )
  if (open) return <PostDetail id={open} back={() => setOpen(null)} />
  return (
    <section className="flow compact">
      <form
        className="row"
        onSubmit={(e) => {
          e.preventDefault()
          setQuery({ ...query, q, offset: 0 })
        }}
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder={t('标题或帖子 ID', 'Title or ID')}
        />
        <select
          value={query.filter}
          onChange={(e) => setQuery({ ...query, filter: e.target.value, offset: 0 })}
          aria-label={t('筛选', 'Filter')}
        >
          <option value="all">{t('全部', 'All')}</option>
          <option value="visible">{t('正常', 'Visible')}</option>
          <option value="hidden">{t('已隐藏', 'Hidden')}</option>
          <option value="deleted">{t('已删除', 'Deleted')}</option>
        </select>
        <button className="outline">{t('搜索', 'Search')}</button>
      </form>
      {!data ? (
        <Status error={error} />
      ) : !data.items.length ? (
        <small>{t('没有找到帖子', 'No posts found')}</small>
      ) : (
        data.items.map((p) => (
          <button
            key={p.id}
            type="button"
            className="admin-item admin-row"
            onClick={() => setOpen(p.id)}
          >
            <span>
              <b>#{p.id}</b> {p.title} <Badge state={p.state} />
              {p.private && <span className="admin-badge">{t('私密', 'Private')}</span>}
            </span>
            <small>
              {p.owner?.name} · <When at={p.created} /> · {p.works} {t('份成果', 'works')} · {p.comments}{' '}
              {t('条讨论', 'comments')}
              {!!p.bounty && ' · ' + t('悬赏', 'Bounty') + ' ' + p.bounty}
            </small>
          </button>
        ))
      )}
      <Pager
        data={data}
        offset={query.offset}
        size={20}
        set={(offset) => setQuery({ ...query, offset })}
      />
    </section>
  )
}

function ContentActions({ post, event = 0, state, bounty, work, omit }) {
  const { t, run, busy } = useApp()
  const [omitOnDelete, setOmit] = useState(false)
  const go = (action, message, extra = {}) =>
    run(() => act('content/' + post, action, { event, ...extra }), message)
  return (
    <div className="wrap">
      {state === 'visible' && (
        <Button label={t('隐藏', 'Hide')} onClick={() => go('hide', t('已隐藏', 'Hidden'))} />
      )}
      {state === 'hidden' && (
        <Button label={t('恢复', 'Restore')} onClick={() => go('restore', t('已恢复', 'Restored'))} />
      )}
      {state !== 'deleted' && (
        <Button
          danger
          label={t('删除', 'Delete')}
          onClick={() =>
            confirm(
              work
                ? t(
                    '永久删除成果，同时撤销作者在本帖的表情、认领和进行中的 AI 任务。确定？',
                    'Permanently delete this work and remove the author’s reaction, claim and active AI tasks on this post?',
                  )
                : event
                  ? t('删除后这条内容会清空，不能恢复。确定？', 'Delete this reply for good?')
                  : t(
                      '删除后帖子消失、内容清空，不能恢复；未结算的悬赏退回发帖人。确定？',
                      'Delete this post for good? Open bounties go back to the owner.',
                    ),
            ) && go('delete', t('已删除', 'Deleted'), work ? { omit: omitOnDelete } : {})
          }
        />
      )}
      {work && (
        <label className="row">
          <input
            type="checkbox"
            disabled={busy}
            checked={state === 'deleted' ? !!omit : omitOnDelete}
            onChange={(e) => {
              const checked = e.target.checked
              if (state !== 'deleted') return setOmit(checked)
              if (
                checked &&
                !confirm(
                  t(
                    '隐藏提示也会撤销作者在本帖的表情、认领和进行中的 AI 任务。确定？',
                    'Also remove the author’s reaction, claim and active AI tasks on this post?',
                  ),
                )
              )
                return
              go('placeholder', t('已更新', 'Updated'), { omit: checked })
            }}
          />
          {state === 'deleted'
            ? t('不显示删除提示', 'Hide deletion notice')
            : t('删除后不显示此条成果', 'Hide this work after deletion')}
        </label>
      )}
      {!event && !!bounty && (
        <Button
          label={t('退回悬赏', 'Refund bounty')}
          onClick={() => go('refund', t('已退回', 'Refunded'))}
        />
      )}
    </div>
  )
}

function PostDetail({ id, back }) {
  const { t } = useApp()
  const { data: p, error } = useData('admin/posts/' + id)
  return (
    <section className="flow compact">
      <button type="button" className="link" onClick={back}>
        ← {t('返回列表', 'Back to list')}
      </button>
      {!p ? (
        <Status error={error} />
      ) : (
        <>
          <div className="admin-item">
            <p>
              <b>#{p.id}</b> {p.title} <Badge state={p.state} />
            </p>
            <p>
              {p.owner && <Person user={p.owner} size={20} />} · <When at={p.created} />
              {!!p.bounty && ' · ' + t('悬赏', 'Bounty') + ' ' + p.bounty}
              {p.state === 'visible' && (
                <>
                  {' · '}
                  <a href={'/post/' + p.id} target="_blank" rel="noreferrer">
                    {t('打开帖子', 'Open')}
                  </a>
                </>
              )}
            </p>
            {p.body && <blockquote>{p.body}</blockquote>}
            <ContentActions post={p.id} state={p.state} bounty={p.bounty} />
          </div>
          <h3>
            {t('回复与成果', 'Replies and works')} ({p.events.length})
          </h3>
          {p.events.map((e) => (
            <div key={e.id} className="admin-item">
              <p>
                <b>#{e.id}</b> {e.kind === 'submit' ? t('成果', 'Work') : t('讨论', 'Comment')} ·{' '}
                {e.user && <Person user={e.user} size={18} />} · <When at={e.created} />{' '}
                <Badge state={e.state} />
              </p>
              {e.body && <blockquote>{e.body}</blockquote>}
              <ContentActions
                post={p.id}
                event={e.id}
                state={e.state}
                work={e.kind === 'submit'}
                omit={e.omit}
              />
            </div>
          ))}
          {!!p.reports.length && (
            <>
              <h3>{t('相关举报（旧）', 'Earlier reports')}</h3>
              {p.reports.map((r) => (
                <p key={r.id} className="admin-log">
                  <When at={r.created} /> · {r.event ? '#' + r.event : t('帖子', 'Post')} · {r.reason} ·{' '}
                  {r.status}
                </p>
              ))}
            </>
          )}
        </>
      )}
    </section>
  )
}

// ---- People ----

function People({ open, setOpen }) {
  const { t } = useApp()
  const [q, setQ] = useState('')
  const [query, setQuery] = useState('')
  const { data, error } = useData(open ? null : 'admin/users?q=' + encodeURIComponent(query))
  if (open) return <PersonDetail id={open} back={() => setOpen(null)} />
  return (
    <section className="flow compact">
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
      ) : !data.users.length ? (
        <small>{t('没有找到用户', 'No one found')}</small>
      ) : (
        data.users.map((u) => (
          <button
            key={u.id}
            type="button"
            className="admin-item admin-row"
            onClick={() => setOpen(u.id)}
          >
            <span>
              <Name user={u} /> #{u.id} · {t('信用分', 'Credits')} {u.balance}
              {u.trusted && ' · ' + t('可信成员', 'Trusted')}
              {u.admin && ' · ' + t('管理员', 'Admin')} {u.banned && <Badge state="banned" />}
            </span>
          </button>
        ))
      )}
    </section>
  )
}

function Credits({ id }) {
  const { t, run, busy } = useApp()
  const [amount, setAmount] = useState('')
  const [reason, setReason] = useState('')
  const n = Number(amount)
  return (
    <form
      className="row"
      onSubmit={(e) => {
        e.preventDefault()
        run(
          async () => {
            await act('people/' + id, 'credits', { amount: n, reason })
            setAmount('')
            setReason('')
          },
          t('已调整', 'Adjusted'),
        )
      }}
    >
      <input
        value={amount}
        onChange={(e) => setAmount(e.target.value.replace(/[^\d-]/g, ''))}
        inputMode="numeric"
        placeholder={t('如 20 或 -20', 'e.g. 20 or -20')}
        aria-label={t('信用分', 'Credits')}
      />
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        maxLength={200}
        placeholder={t('原因（记入操作记录）', 'Reason (logged)')}
      />
      <button
        className="outline"
        disabled={busy || !Number.isInteger(n) || !n || reason.trim().length < 2}
      >
        {t('调整信用分', 'Adjust credits')}
      </button>
    </form>
  )
}

function PersonDetail({ id, back }) {
  const { t, run, home } = useApp()
  const { data: d, error } = useData('admin/users/' + id)
  const user = (action, message) => run(() => act('users/' + id, action), message)
  const people = (action, message) => run(() => act('people/' + id, action), message)
  const u = d?.user
  const self = id === home.me?.id
  const none = <small>{t('没有', 'None')}</small>
  return (
    <section className="flow compact">
      <button type="button" className="link" onClick={back}>
        ← {t('返回列表', 'Back to list')}
      </button>
      {!d ? (
        <Status error={error} />
      ) : (
        <>
          <ImageLimit uid={Number(id)} />
          <div className="admin-item">
            <p>
              <Person user={u} size={28} /> #{u.id} {u.banned && <Badge state="banned" />}
              {u.admin && <span className="admin-badge">{t('管理员', 'Admin')}</span>}
              {u.trusted && <span className="admin-badge">{t('可信成员', 'Trusted')}</span>}
              {u.needsName && <span className="admin-badge">{t('待改名', 'Rename pending')}</span>}
            </p>
            <small>
              {t('可用', 'Balance')} {u.balance} · {t('冻结', 'Frozen')} {u.frozen} ·{' '}
              {t('声誉', 'Reputation')} {u.reputation} · {t('登录中的设备', 'Sessions')} {d.sessions}
              {u.admin &&
                ' · ' + (u.mfa ? t('已开两步验证', '2-step on') : t('未开两步验证', '2-step off'))}
            </small>
            <small>
              {t('登录方式', 'Sign-in')}:{' '}
              {[
                ...d.accounts.map((a) => a.provider + (a.login ? ' (' + a.login + ')' : '')),
                u.hasPassword && t('密码', 'password'),
              ]
                .filter(Boolean)
                .join(' · ') || '—'}
            </small>
          </div>
          {!self && (
            <div className="wrap">
              {!u.trusted && (
                <Button
                  label={t('设为创始成员', 'Make founding member')}
                  onClick={() => user('seed', t('已设为可信成员', 'Now trusted'))}
                />
              )}
              {!u.admin &&
                (u.banned ? (
                  <Button
                    label={t('解封', 'Unban')}
                    onClick={() => user('unban', t('已解封', 'Unbanned'))}
                  />
                ) : (
                  <Button
                    danger
                    label={t('封禁', 'Ban')}
                    onClick={() =>
                      confirm(
                        t(
                          '封禁后对方立即退出，认领取消，所有表情回应将永久清除。封禁期间该账号的已记录 IP 也无法注册新账号。确定？',
                          'Ban this account, sign it out, cancel claims permanently remove its reactions and block new signups from its recorded IPs during the ban?',
                        ),
                      ) && user('ban', t('已封禁', 'Banned'))
                    }
                  />
                ))}
              <Button
                label={t('强制下线', 'Sign out everywhere')}
                onClick={() => people('signout', t('已让对方下线', 'Signed out'))}
              />
              {!u.needsName && (
                <Button
                  label={t('要求改名', 'Require new name')}
                  onClick={() =>
                    confirm(
                      t(
                        '对方下次打开网站时必须换一个用户名。确定？',
                        'They must pick a new name next visit. Continue?',
                      ),
                    ) && people('rename', t('已要求改名', 'Rename required'))
                  }
                />
              )}
              {!u.banned &&
                (u.admin ? (
                  <Button label={t('撤销管理员', 'Remove admin')} onClick={() => user('unadmin')} />
                ) : (
                  <Button
                    label={t('设为管理员', 'Make admin')}
                    onClick={() =>
                      confirm(
                        t(
                          '管理员可以封号、删帖和调整信用分。确定？',
                          'Admins can ban, delete and adjust credits. Continue?',
                        ),
                      ) && user('admin')
                    }
                  />
                ))}
            </div>
          )}
          <Credits id={id} />
          <h3>{t('收到的举报', 'Reports about them')}</h3>
          {!d.reports.length
            ? none
            : d.reports.map((r) => (
                <p key={r.id} className="admin-log">
                  <When at={r.created} /> · {r.reporter?.name} · {r.reason} · {statusLabel(t, r.status)}
                </p>
              ))}
          <h3>{t('发布的求助', 'Requests')}</h3>
          {!d.posts.length
            ? none
            : d.posts.map((p) => (
                <p key={p.id} className="admin-log">
                  #{p.id} {p.title} <Badge state={p.state} /> · <When at={p.created} />
                </p>
              ))}
          <h3>{t('回复与成果', 'Replies and works')}</h3>
          {!d.events.length
            ? none
            : d.events.map((e) => (
                <p key={e.id} className="admin-log">
                  #{e.post}/{e.id} {e.title}: {e.body} <Badge state={e.state} />
                </p>
              ))}
          <h3>{t('信用分记录', 'Credit history')}</h3>
          {!d.journal.length
            ? none
            : d.journal.map((j) => (
                <p key={j.id} className="admin-log">
                  <When at={j.created} /> · {j.reason}
                  {!!j.delta && ' · ' + (j.delta > 0 ? '+' : '') + j.delta}
                  {!!j.held && ' · ' + t('冻结', 'held') + ' ' + j.held}
                  {!!j.rep && ' · ' + t('声誉', 'rep') + ' ' + (j.rep > 0 ? '+' : '') + j.rep}
                </p>
              ))}
        </>
      )}
    </section>
  )
}

// ---- Reports ----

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

function Reports({ data, openPerson }) {
  const { t, run } = useApp()
  const review = (id, action) => () => run(() => act('reports/' + id, action))
  const none = <small>{t('没有', 'None')}</small>
  return (
    <div className="flow">
      <section className="flow compact">
        <h3>
          {t('用户举报', 'People reported')} ({data.people.length})
        </h3>
        {!data.people.length && none}
        {data.people.map((r) => (
          <div key={r.id} className="admin-item">
            <p>
              <button type="button" className="link" onClick={() => openPerson(r.user.id)}>
                <Name user={r.user} />
              </button>
              {r.open > 1 && (
                <span className="admin-badge">{t('共 ' + r.open + ' 条', r.open + ' reports')}</span>
              )}{' '}
              · {t('举报人', 'By')} {r.reporter?.name} · <When at={r.created} />
            </p>
            <small>
              {t('理由', 'Reason')}: {r.reason}
            </small>
            <div className="wrap">
              <Button
                label={t('驳回', 'Dismiss')}
                onClick={() => run(() => act('user-reports/' + r.id, 'dismiss'))}
              />
              <Button
                danger
                label={t('封禁该用户', 'Ban user')}
                onClick={() =>
                  confirm(
                    t(
                      '封禁 ' + r.user.name + ' 并永久清除其所有表情回应？封禁期间其已记录 IP 将无法注册新账号。',
                      'Ban ' + r.user.name + ', permanently remove their reactions and block signups from their recorded IPs during the ban?',
                    ),
                  ) &&
                  run(() => act('user-reports/' + r.id, 'ban'), t('已封禁', 'Banned'))
                }
              />
            </div>
          </div>
        ))}
      </section>

      <section className="flow compact">
        <h3>
          {t('内容举报（旧）', 'Content reports')} ({data.reports.length})
        </h3>
        {!data.reports.length && none}
        {data.reports.map((r) => (
          <Item key={r.id} row={r}>
            <Button label={t('驳回', 'Dismiss')} onClick={review(r.id, 'dismiss')} />
            <Button danger label={t('隐藏', 'Hide')} onClick={review(r.id, 'redact')} />
          </Item>
        ))}
      </section>

      <section className="flow compact">
        <h3>
          {t('信用复核', 'Credit reviews')} ({data.credit.length})
        </h3>
        {!data.credit.length && none}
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
            {r.canPenalize && (
              <Button
                danger
                label={t('确认是垃圾：扣 10 信用分和 5 声誉', 'Spam: -10 credits, -5 reputation')}
                onClick={review(r.id, 'penalize')}
              />
            )}
          </Item>
        ))}
      </section>

      <section className="flow compact">
        <h3>
          {t('申诉', 'Appeals')} ({data.appeals.length})
        </h3>
        {!data.appeals.length && none}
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
    </div>
  )
}

// ---- Log ----

const actions = {
  takedown: ['隐藏内容', 'Hid content'],
  restore: ['恢复内容', 'Restored'],
  delete: ['删除', 'Deleted'],
  placeholder: ['修改删除提示可见性', 'Changed deletion notice visibility'],
  refund: ['退回悬赏', 'Refunded'],
  redact: ['举报后隐藏', 'Hid after report'],
  dismiss: ['驳回举报', 'Dismissed report'],
  uphold: ['维持原判', 'Upheld'],
  clear: ['误判恢复', 'Cleared'],
  quality: ['判为低质量', 'Low quality'],
  propose: ['拟处罚', 'Proposed penalty'],
  penalize: ['处罚', 'Penalized'],
  ban: ['封禁', 'Banned'],
  unban: ['解封', 'Unbanned'],
  seed: ['设为可信成员', 'Made trusted'],
  admin: ['设为管理员', 'Made admin'],
  unadmin: ['撤销管理员', 'Removed admin'],
  'admin-create': ['创建管理员', 'Created admin'],
  credits: ['调整信用分', 'Adjusted credits'],
  signout: ['强制下线', 'Signed out'],
  'rename-required': ['要求改名', 'Required rename'],
  'user-report-dismiss': ['驳回用户举报', 'Dismissed person report'],
  'user-report-ban': ['举报后封禁', 'Banned after report'],
  'mfa-on': ['开启两步验证', 'Turned on 2-step'],
  'mfa-reset': ['重置两步验证', 'Reset 2-step'],
  'dm-hide': ['隐藏私信', 'Hid message'],
  'dm-restore': ['恢复私信', 'Restored message'],
  theme: ['外观设置', 'Appearance'],
  'demo-open': ['开放 demo', 'Opened demo'],
  'demo-close': ['关闭 demo', 'Closed demo'],
}
function statusLabel(t, status) {
  return (
    {
      open: t('待处理', 'Open'),
      dismiss: t('已驳回', 'Dismissed'),
      ban: t('已封禁', 'Banned'),
    }[status] || status
  )
}
const parse = (detail) => {
  if (!detail || typeof detail === 'object') return detail
  try {
    return JSON.parse(detail)
  } catch {
    return null
  }
}

function LogList({ items, title }) {
  const { t } = useApp()
  return (
    <section className="flow compact">
      {title && <h3>{title}</h3>}
      {!items.length && <small>{t('没有记录', 'No entries')}</small>}
      {items.map((l) => {
        const label = actions[l.action]
        const detail = parse(l.detail)
        return (
          <p key={l.id} className="admin-log">
            <When at={l.created} /> · {l.admin ? l.admin.name : t('系统', 'System')} ·{' '}
            {label ? t(...label) : l.action} {l.target}
            {detail?.delta != null && ' ' + (detail.delta > 0 ? '+' : '') + detail.delta}
            {typeof detail?.reason === 'string' && ' · ' + detail.reason}
            {!!detail?.refunded && ' · ' + t('退回', 'refunded') + ' ' + detail.refunded}
          </p>
        )
      })}
    </section>
  )
}

function Log({ recent }) {
  const { t } = useApp()
  const [q, setQ] = useState('')
  const [query, setQuery] = useState({ q: '', offset: 0 })
  const size = recent ? 10 : 50
  const [tick, refresh] = useState(0)
  React.useEffect(() => {
    if (query.offset || query.q) return
    const update = () => {
      if (!document.hidden) refresh((n) => n + 1)
    }
    const timer = setInterval(update, 60000)
    document.addEventListener('visibilitychange', update)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', update)
    }
  }, [query.offset, query.q])
  const seed = recent && !tick && !query.offset
  const result = useData(
    seed
      ? null
      : 'admin/log?q=' +
          encodeURIComponent(query.q) +
          '&offset=' +
          query.offset +
          '&size=' +
          size +
          (query.anchor ? '&anchor=' + query.anchor : ''),
    tick,
  )
  const data =
    result.data ??
    (recent && !query.offset && !result.error ? { items: recent.log, more: recent.logMore } : null)
  return (
    <div className="flow compact">
      {!recent && (
        <form
          className="row"
          onSubmit={(e) => {
            e.preventDefault()
            setQuery({ q, offset: 0 })
          }}
        >
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder={t('操作或对象，如 delete、ban', 'Action or target, e.g. delete')}
          />
          <button className="outline">{t('搜索', 'Search')}</button>
        </form>
      )}
      {data ? (
        <LogList items={data.items} title={recent && t('最近操作', 'Recent actions')} />
      ) : (
        <Status error={result.error} />
      )}
      <Pager
        data={data}
        offset={query.offset}
        size={size}
        set={(offset) => {
          if (!offset) refresh((n) => n + 1)
          setQuery({ ...query, offset, anchor: offset ? query.anchor || data.items[0]?.id : undefined })
        }}
      />
    </div>
  )
}

// ---- Settings ----

function ThemeSchedule() {
  const { home, t, run, busy } = useApp()
  const [settings, set] = useState(home.themeSchedule)
  return (
    <form
      className="flow compact theme-schedule"
      onSubmit={(e) => {
        e.preventDefault()
        run(() => api('admin/theme', settings), t('设置已保存', 'Saved'))
      }}
    >
      <h3>{t('外观', 'Appearance')}</h3>
      <label className="row">
        <input
          type="checkbox"
          checked={settings.enabled}
          onChange={(e) => set({ ...settings, enabled: e.target.checked })}
        />
        {t('自动切换深色模式', 'Schedule dark mode')}
      </label>
      <small>
        {t('按访客当地时间切换，个人手动选择优先。', 'Uses local time. Personal choices take priority.')}
      </small>
      <div className="wrap">
        <label>
          {t('开始', 'Start')}
          <input
            type="time"
            required
            value={settings.start}
            onChange={(e) => set({ ...settings, start: e.target.value })}
          />
        </label>
        <label>
          {t('结束', 'End')}
          <input
            type="time"
            required
            value={settings.end}
            onChange={(e) => set({ ...settings, end: e.target.value })}
          />
        </label>
        <button type="submit" className="primary" disabled={busy || settings.start === settings.end}>
          {t('保存', 'Save')}
        </button>
      </div>
    </form>
  )
}

function ImageLimit({ uid }) {
  const { t, run, busy } = useApp()
  const { data, error } = useData('admin/images' + (uid ? '?uid=' + uid : ''))
  if (!data) return <Status error={error} />
  return (
    <form
      className="flow compact"
      key={uid + ':' + data.mb + ':' + data.fallback}
      onSubmit={(ev) => {
        ev.preventDefault()
        const v = ev.currentTarget.elements.mb.value
        run(
          () => api('admin/images', { uid, mb: v === '' ? null : Number(v) }),
          t('设置已保存', 'Saved'),
        )
      }}
    >
      <label>
        {uid
          ? t('个人图片总额度（MB）', 'Image limit (MB)')
          : t('每人默认图片总额度（MB）', 'Default image limit per user (MB)')}
        <input
          type="number"
          name="mb"
          min="0"
          max="1048576"
          required={!uid}
          defaultValue={uid ? (data.mb ?? '') : data.fallback}
          placeholder={String(data.fallback)}
        />
      </label>
      <small>
        {uid
          ? t('留空继承默认值，已用 ', 'Leave blank for default. Used ') +
            (data.used / 1048576).toFixed(2) +
            ' MB'
          : t('累计计算，设为 0 停止上传', 'Cumulative. Set to 0 to disable uploads.')}
      </small>
      <button className="outline" disabled={busy}>
        {t('保存修改', 'Save')}
      </button>
    </form>
  )
}
// Open demos pay every author once and scroll in the wish ticker; closing one stops both.
function Demos() {
  const { t, run, busy } = useApp()
  const [version, bump] = useState(0)
  const { data, error } = useData('admin/demos', version)
  if (!data) return <Status error={error} />
  if (!data.items.length) return null
  return (
    <section className="flow compact admin-demos">
      <h3>Demo</h3>
      {data.items.map((d) => (
        <label key={d.id} className="admin-demo">
          <input
            type="checkbox"
            checked={d.open}
            disabled={busy}
            onChange={(e) =>
              run(async () => {
                await api('admin/demos/' + d.id, { open: e.target.checked })
                bump((v) => v + 1)
              })
            }
          />
          <a href={'/post/' + d.id}>{d.title}</a>
          <small>{d.open ? t('开放中', 'Open') : t('已关闭', 'Closed')}</small>
        </label>
      ))}
    </section>
  )
}
function Settings() {
  const { t, home } = useApp()
  const [again, setAgain] = useState(false)
  return (
    <div className="flow">
      <ImageLimit />
      <Demos />
      <ThemeSchedule key={JSON.stringify(home.themeSchedule)} />
      <section className="flow compact">
        <h3>{t('两步验证', 'Two-step sign-in')}</h3>
        <small>
          {t(
            '已开启。换手机时在这里重新绑定，旧手机上的验证码随即失效。',
            'On. Set up a new phone here; codes from the old one stop working.',
          )}
        </small>
        {again ? (
          <Setup again onDone={() => setAgain(false)} />
        ) : (
          <div className="wrap">
            <Button
              label={t('重新绑定验证器', 'Set up a new authenticator')}
              onClick={() => setAgain(true)}
            />
          </div>
        )}
      </section>
    </div>
  )
}

// ---- Page ----

const tabs = [
  ['overview', '概览', 'Overview'],
  ['content', '内容', 'Content'],
  ['people', '用户', 'People'],
  ['reports', '举报', 'Reports'],
  ['log', '记录', 'Log'],
  ['settings', '设置', 'Settings'],
]

function Panel() {
  const { t } = useApp()
  const [tab, setTab] = useState(() => {
    const hash = location.hash.slice(1)
    return tabs.some(([k]) => k === hash) ? hash : 'overview'
  })
  const [person, setPerson] = useState(null)
  const { data, error } = useData('admin')
  const go = (next) => {
    setTab(next)
    history.replaceState(history.state, '', '#' + next)
  }
  const waiting = data
    ? data.people.length + data.reports.length + data.credit.length + data.appeals.length
    : 0
  return (
    <Page title={t('管理后台', 'Admin')}>
      <div className="flow settings admin">
        <nav className="admin-tabs" role="tablist">
          {tabs.map(([key, zh, en]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? 'active' : ''}
              onClick={() => go(key)}
            >
              {t(zh, en)}
              {key === 'reports' && !!waiting && <b className="admin-count">{waiting}</b>}
            </button>
          ))}
        </nav>
        {!data ? (
          <Status error={error} />
        ) : tab === 'overview' ? (
          <Overview data={data} go={go} />
        ) : tab === 'content' ? (
          <Content />
        ) : tab === 'people' ? (
          <People open={person} setOpen={setPerson} />
        ) : tab === 'reports' ? (
          <Reports
            data={data}
            openPerson={(id) => {
              setPerson(id)
              go('people')
            }}
          />
        ) : tab === 'log' ? (
          <Log />
        ) : (
          <Settings />
        )}
      </div>
    </Page>
  )
}

export function Admin() {
  const { t } = useApp()
  const [version, bump] = useState(0)
  const { data: mfa, error } = useData('admin/mfa', version)
  if (!mfa)
    return (
      <Page title={t('管理后台', 'Admin')}>
        <Status error={error} />
      </Page>
    )
  if (!mfa.enabled || !mfa.verified) return <Gate mfa={mfa} onDone={() => bump((n) => n + 1)} />
  return <Panel />
}
