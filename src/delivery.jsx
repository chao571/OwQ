import { LinkEditor } from './links'
import React, { useState, useEffect, useRef } from 'react'
import { Paperclip, Send, GitPullRequest, RefreshCw } from 'lucide-react'
import { useApp, useData, api, Confirm, When } from './common'
import { Files, useFiles } from './files'
import { parseHandoff, contextForAI } from './handoff'
import { CopyText } from './text'

export function CopyAI({ p, base }) {
  const { t, en } = useApp()
  return <CopyText text={contextForAI(p, base, en)}>{t('复制给我的 AI', 'Copy for my AI')}</CopyText>
}
export function Pull({ p, e, act }) {
  const { t, run, auth, home } = useApp()
  const pr = e.pr
  const url = 'https://github.com/' + p.repo + '/pull/' + pr.number
  return (
    <section className="pull flow compact">
      <div className="row">
        <GitPullRequest size={16} />
        <a target="_blank" rel="noreferrer" href={url}>
          #{pr.number} {pr.title}
        </a>
        <b className="end">{pr.state}</b>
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
// Per-tab only. Keep review replies separate from the general thread.
export function threadDraft(uid, post, selected, kind) {
  if (!uid) return {}
  const key = ['owq:thread', uid, post, selected || 0, kind].join(':')
  try {
    const draft = JSON.parse(sessionStorage.getItem(key))
    if (draft?.until > Date.now() && typeof draft.text?.body === 'string') return { key, ...draft }
    sessionStorage.removeItem(key)
  } catch {}
  return { key }
}
export function Compose({ p, sub = false, target, clear, show = true, local, review }) {
  const { t, home, auth, run, notify, busy, resume, consume } = useApp()
  const kind = sub ? 'submit' : 'comment'
  const saved = resume?.post === p.id && resume.kind === kind ? resume : null
  const [d, set] = useState(saved?.text || local.text || { body: '' })
  const [missing, remind] = useState(!saved && !!local.attached)
  const [files, attach] = useState(saved?.files || [])
  const input = useRef(),
    picker = useRef()
  const add = useFiles(files, (list) => {
    attach(list)
    remind(false)
  })
  useEffect(() => {
    if (!local.key) return
    try {
      if (missing || files.length || Object.values(d).some(Boolean))
        sessionStorage.setItem(
          local.key,
          JSON.stringify({
            text: d,
            target,
            attached: missing || !!files.length,
            until: Date.now() + 86400000,
          }),
        )
      else sessionStorage.removeItem(local.key)
    } catch {}
  }, [d, files, target, missing, local.key])
  const { data, error } = useData(
    show && sub && p.repo && home.me?.login ? 'posts/' + p.id + '/my-prs' : null,
  )
  useEffect(() => {
    if (show && (target || sub)) {
      input.current?.focus()
      input.current?.scrollIntoView({ block: 'center' })
    }
  }, [target, show])
  function send(signed = false) {
    if (missing) return notify(t('请重选附件或移除附件提示', 'Reattach files or dismiss the reminder'))
    const parsed = sub ? { ...d, ...parseHandoff(d.body, p.repo) } : d
    const body =
      parsed.body.trim() ||
      (parsed.pr
        ? 'PR #' + parsed.pr
        : parsed.link || parsed.links?.find(Boolean) || files.map((f) => f.name).join(', '))
    if (!body) return input.current.focus()
    const fields = { body, link: parsed.link || '', links: parsed.links?.filter(Boolean) }
    if (sub)
      Object.assign(fields, {
        pr: parsed.pr ?? (parsed.skipPR ? null : undefined),
        parent: target || undefined,
        knowledge:
          parsed.tools || parsed.prompt ? { tools: parsed.tools, prompt: parsed.prompt } : undefined,
      })
    else if (target) fields.replyTo = target
    const commit = () =>
      run(
        async () => {
          await api('posts/' + p.id + '/' + kind, fields, files)
          try {
            if (local.key) sessionStorage.removeItem(local.key)
          } catch {}
          set({ body: '' })
          attach([])
          clear()
        },
        sub ? t('成果已提交', 'Submitted') : t('已发送', 'Sent'),
      )
    if (signed || auth(commit, { post: p.id, kind, text: d, files, target })) commit()
  }
  useEffect(() => {
    if (saved) {
      consume()
      if (home.me && !saved.cancelled) send(true)
    }
  }, [])
  function paste(e) {
    if (e.clipboardData.files.length) {
      e.preventDefault()
      add(e.clipboardData.files)
      return
    }
    const text = e.clipboardData.getData('text/plain')
    const { body, ...fields } = parseHandoff(text, sub ? p.repo : '')
    if (!Object.keys(fields).length || (!sub && (Object.keys(fields).length !== 1 || !fields.link)))
      return
    e.preventDefault()
    const box = input.current
    // A pasted PR should not replace a selected description.
    const next = !body
      ? d.body
      : d.body.slice(0, box.selectionStart) + body + d.body.slice(box.selectionEnd)
    if (next.length > 8000) return notify(t('说明过长', 'Description too long'))
    if (fields.link && d.link && d.link !== fields.link) {
      fields.links = [...new Set([...(d.links || []), d.link])]
      if (fields.links.length >= 8) return notify(t('最多 8 条链接', 'Maximum 8 links'))
    }
    set({ ...d, ...fields, body: next })
  }
  const ref = p.events.find((e) => e.id === target)
  const chosen = data?.items.find((x) => x.number === d.pr)
  if (!show) return null
  return (
    <form
      className={'flow compact box delivery ' + kind}
      onSubmit={(e) => {
        e.preventDefault()
        send()
      }}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          add(e.dataTransfer.files)
        }
      }}
      onDragOver={(e) => e.preventDefault()}
    >
      {ref && !review && (
        <button type="button" className="reference" onClick={() => clear(true)}>
          {sub ? t('基于成果', 'Based on') : t('回复', 'Reply to')} #{target} · {ref.user.name}{' '}
          {ref.body.slice(0, 60)} ×
        </button>
      )}
      {data?.items.length > 0 && !d.pr && (
        <div className="wrap">
          <small>{t('我的开放 PR', 'My open PRs')}</small>
          {data.items.map((r) => (
            <button
              className="link"
              type="button"
              key={r.number}
              onClick={() => set({ ...d, pr: r.number })}
            >
              #{r.number} {r.title}
            </button>
          ))}
        </div>
      )}
      {error && <small>{error}</small>}
      <textarea
        name="body"
        ref={input}
        maxLength={12000}
        required={!d.pr && !files.length && !d.link && !d.links?.some(Boolean)}
        rows={sub ? 4 : 2}
        onPaste={paste}
        readOnly={busy}
        onKeyDown={(e) => {
          if (
            e.key === 'Enter' &&
            (e.ctrlKey || e.metaKey) &&
            !e.nativeEvent.isComposing &&
            e.keyCode !== 229
          ) {
            e.preventDefault()
            if (!busy) e.currentTarget.form.requestSubmit()
          }
        }}
        placeholder={
          sub
            ? t(
                '改了什么，如何验证？可粘贴 PR、链接或 AI 交付块',
                'Changes and verification. Paste a PR, link or AI handoff.',
              )
            : t('参与讨论，@ 提醒协作者…', 'Discuss or @mention a collaborator…')
        }
        value={d.body}
        onChange={(e) => set({ ...d, body: e.target.value })}
      />
      <div className="wrap attachments">
        {['pr', 'tools', 'prompt', 'link'].map(
          (k) =>
            d[k] && (
              <button
                key={k}
                type="button"
                title={String(d[k])}
                onClick={() => set({ ...d, [k]: undefined, skipPR: d.skipPR || k === 'pr' })}
              >
                {k === 'pr' && <GitPullRequest size={14} />}
                <span>
                  {k === 'pr'
                    ? p.repo + ' #' + d.pr + ' ' + (chosen?.title || '')
                    : k + ' · ' + [d[k]].flat().join(', ')}
                </span>{' '}
                ×
              </button>
            ),
        )}
        {missing && (
          <button type="button" onClick={() => remind(false)}>
            {t('附件需重选', 'Reattach files')} ×
          </button>
        )}
        <Files files={files} setFiles={attach} />
      </div>
      <div className="row">
        <LinkEditor value={d.links || []} onChange={(links) => set({ ...d, links })} />
        <input
          type="file"
          hidden
          ref={picker}
          multiple
          onChange={(e) => {
            add(e.target.files)
            e.target.value = ''
          }}
        />
        <button
          type="button"
          title={t('添加附件', 'Attach files')}
          onClick={() => picker.current.click()}
        >
          <Paperclip size={17} />
        </button>
        {sub && !d.body && !d.tools && !d.prompt && (
          <small>
            {t(
              '可选首行 tools: 工具名 或 prompt: 关键提示',
              'Optional first line tools: … or prompt: …',
            )}
          </small>
        )}
        <button type="submit" disabled={busy} className="primary small end">
          <Send size={15} />
          {sub ? t('确认提交', 'Submit result') : t('发送', 'Send')}
        </button>
      </div>
    </form>
  )
}
export function Edit({ p, e, act }) {
  const { t, run, home, go, notify } = useApp(),
    [editing, toggle] = useState(false)
  if ((e || p).redacted || (e?.user || p.owner).id !== home.me?.id || p.pending) return null
  const canDelete = e
    ? !e.recognized
    : !p.accepted &&
      !p.events.some((x) => x.kind === 'submit' && !x.redacted) &&
      (!p.order || p.order.state === 'cancelled')
  return editing ? (
    <form
      className="flow compact"
      onSubmit={(event) => {
        event.preventDefault()
        const data = Object.fromEntries(new FormData(event.currentTarget))
        if (!e && data.terms === p.terms) delete data.terms
        if (data.links !== undefined)
          data.links = data.links
            .split('\n')
            .map((x) => x.trim())
            .filter(Boolean)
        if (data.price !== undefined) {
          data.price = Number(data.price)
          if (!data.price) data.mode = 'free'
          if (data.mode === 'escrow' && data.currency !== 'USD') {
            event.currentTarget.elements.currency.focus()
            return notify(
              t(
                '测试托管仅支持 USD，请确认币种和金额',
                'Test escrow requires USD. Check currency and amount.',
              ),
            )
          }
          if (!data.price && !data.terms && !p.price && !p.terms)
            for (const k of ['mode', 'price', 'terms', 'currency']) delete data[k]
        }
        if (e) data.id = e.id
        else
          data.tags = data.tags
            .split(/[,，]/)
            .map((s) => s.trim())
            .filter(Boolean)
        run(async () => {
          await act('edit', data)
          toggle(false)
        })
      }}
    >
      {!e && <input name="title" minLength={1} maxLength={120} required defaultValue={p.title} />}
      <textarea name="body" required defaultValue={(e || p).body} rows={5} maxLength={12000} />
      {!e && <input name="tags" defaultValue={p.tags.join(', ')} />}
      {!e && p.state === 'open' && (
        <details>
          <summary>{t('链接、仓库与悬赏', 'Links, repository and bounty')}</summary>
          <div className="flow compact">
            <label>
              {t('参考链接，每行一条', 'References, one per line')}
              <textarea name="links" defaultValue={p.links.join('\n')} />
            </label>
            {!p.repoLocked && (
              <label>
                GitHub
                <input name="repo" defaultValue={p.repo || ''} placeholder="owner/repo" />
              </label>
            )}
            {p.rewardLocked ? (
              <small>
                {t(
                  '托管或采纳后，金额和验收标准已锁定。',
                  'Budget and criteria locked after escrow or acceptance.',
                )}
              </small>
            ) : (
              <>
                <div className="wrap">
                  <select name="mode" defaultValue={p.mode === 'escrow' ? 'escrow' : 'direct'}>
                    <option value="direct">{t('自主结算', 'Direct')}</option>
                    {home.escrow && (
                      <option value="escrow">{t('测试托管（USD）', 'Test escrow (USD)')}</option>
                    )}
                  </select>
                  <select name="currency" defaultValue={p.currency}>
                    <option>USD</option>
                    <option>CNY</option>
                  </select>
                  <input
                    type="number"
                    name="price"
                    aria-label={t('悬赏', 'Bounty')}
                    min="0"
                    max="10000000"
                    defaultValue={p.price}
                  />
                </div>
                <input
                  name="terms"
                  placeholder={t('验收标准', 'Acceptance criteria')}
                  maxLength={Math.max(500, p.terms?.length || 0)}
                  defaultValue={p.terms || ''}
                />
              </>
            )}
          </div>
        </details>
      )}
      <div className="wrap">
        <button type="submit" className="primary small">
          {t('保存', 'Save')}
        </button>
        <button type="button" onClick={() => toggle(false)}>
          {t('取消', 'Cancel')}
        </button>
      </div>
    </form>
  ) : (
    <div className="wrap">
      <button className="link" onClick={() => toggle(true)}>
        {t('编辑', 'Edit')}
      </button>
      {canDelete && (
        <Confirm
          className="danger"
          onConfirm={() =>
            run(async () => {
              await act('delete', { id: e?.id })
              if (!e) go('mine')
              else if (location.pathname.includes('/work/')) go('post/' + p.id)
            })
          }
        >
          {t('删除', 'Delete')}
        </Confirm>
      )}
    </div>
  )
}
