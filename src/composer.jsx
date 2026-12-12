import { Files, useFiles } from './files'
import { Sky, Flight } from './sky'
import React, { useRef, useState } from 'react'
import {
  Plus,
  Globe,
  LockKeyhole,
  Check,
  ArrowUp,
  ChevronDown,
  Paperclip,
  Link2,
  Tags,
  Coins,
} from 'lucide-react'
import { OwQ, Avatar, Dialog, api, useApp, readFile } from './common'

function autoTitle(text) {
  const first = text.split(/\n|(?<=[。！？])|(?<=[.!?])\s/, 1)[0].trim()
  if (first.length >= 2 && first.length <= 90) return first
  const line = text.replace(/\s+/g, ' ')
  if (line.length <= 90) return line
  return Array.from(line).slice(0, 58).join('').trimEnd() + '…'
}

function Options({ kind, details, save, dismiss }) {
  const { t, home } = useApp()
  const [mode, choose] = useState(details.mode || 'direct')
  const reward = kind === 'reward'
  function submit(e) {
    e.preventDefault()
    const fields = Object.fromEntries(new FormData(e.currentTarget))
    save(fields)
  }
  return (
    <Dialog
      title={
        reward
          ? t('设置悬赏', 'Set a bounty')
          : kind === 'links'
            ? t('添加链接', 'Add a link')
            : t('标题与标签', 'Title and tags')
      }
      onClose={dismiss}
    >
      <form className="flow" onSubmit={submit}>
        {reward ? (
          <>
            <label>
              {t('悬赏方式', 'Payment')}
              <select name="mode" value={mode} onChange={(e) => choose(e.target.value)}>
                <option value="direct">{t('自主交易', 'Direct payment')}</option>
                <option value="escrow">{t('平台担保（测试）', 'Escrow (test)')}</option>
              </select>
            </label>
            <label>
              {t('悬赏金额（美元）', 'Bounty (USD)')}
              <input
                autoFocus
                name="price"
                type="number"
                required
                min="1"
                max="100000"
                defaultValue={details.price}
              />
            </label>
            <label>
              {t('悬赏条件', 'Reward criteria')}
              <textarea
                name="terms"
                required
                rows="3"
                maxLength={500}
                defaultValue={details.terms}
                placeholder={t('成果需要满足哪些条件？', 'What qualifies for the bounty?')}
                onChange={(e) =>
                  e.target.setCustomValidity(
                    e.target.value.trim() ? '' : t('请填写悬赏条件', 'Enter your criteria'),
                  )
                }
              />
            </label>
            <small>
              {t(
                '可采纳多份成果，最后一次性分配悬赏。',
                'Accept multiple results and assign the bounty once.',
              )}
            </small>
            <div className="hint">
              {mode === 'direct' ? (
                t(
                  '双方自行结算，平台仅记录约定金额。',
                  'Arrange payment directly. We record the agreed amount.',
                )
              ) : home.sandbox ? (
                t(
                  '沙盒模拟担保，不涉及真实资金。发布后可模拟入金。',
                  'Sandbox only. Simulate funding after posting.',
                )
              ) : home.me?.wallet ? (
                t('测试网退款钱包将锁定为 ', 'Test refund address ') + home.me.wallet
              ) : (
                <a href="#account" onClick={dismiss}>
                  {t('先验证退款钱包', 'Verify a refund wallet first')}
                </a>
              )}
            </div>
          </>
        ) : kind === 'links' ? (
          <>
            <label>
              {t('项目或文件链接', 'Project or file link')}
              <input
                autoFocus
                name="link"
                placeholder="https://"
                type="url"
                pattern="https://.*"
                maxLength={800}
                defaultValue={details.link}
              />
            </label>
            {home.me?.login ? (
              <label>
                GitHub
                <input
                  name="repo"
                  placeholder="owner/repo"
                  maxLength={140}
                  defaultValue={details.repo}
                />
              </label>
            ) : (
              <small>
                {t('关联 GitHub 后可绑定仓库。', 'Connect GitHub to attach a repository.')}{' '}
                <a className="link" href="#account" onClick={dismiss}>
                  {t('账户设置', 'Settings')}
                </a>
              </small>
            )}
          </>
        ) : (
          <>
            <label>
              {t('标题', 'Title')}
              <input
                autoFocus
                name="title"
                minLength={2}
                maxLength={120}
                placeholder={t('留空时自动从正文提取', 'Leave blank to use your opening line')}
                defaultValue={details.title}
              />
            </label>
            <label>
              {t('标签', 'Tags')}
              <input
                name="tags"
                placeholder={t('用逗号分隔，最多 6 个', 'Up to 6 comma-separated tags')}
                defaultValue={details.tags}
              />
            </label>
          </>
        )}
        <div className="row">
          {reward && details.mode && (
            <button type="button" className="outline" onClick={() => save({})}>
              {t('取消悬赏', 'Remove bounty')}
            </button>
          )}
          <button type="submit" className="primary end">
            {t('保存', 'Save')}
          </button>
        </div>
      </form>
    </Dialog>
  )
}

function Audience({ priv }) {
  const { home, t } = useApp()
  if (priv)
    return (
      <p className="audience">
        <LockKeyhole size={15} />
        {t('仅你和受邀成员可见，发布后可邀请。', 'Only you and invited members can see this request.')}
      </p>
    )
  const contributors = [
    ...new Map(
      home.recent
        .filter((e) => e.kind === 'submit' && e.user.id !== home.me?.id && e.user.avatar)
        .map((e) => [e.user.id, e.user]),
    ).values(),
  ].slice(0, 3)
  return (
    <p className="audience public">
      {contributors.length > 0 && (
        <span className="portraits" aria-hidden="true">
          {contributors.map((user) => (
            <Avatar user={user} key={user.id} size={24} />
          ))}
        </span>
      )}
      {t('发布给擅长使用 AI 的人', 'Share with people who use AI to help')}
    </p>
  )
}

export function Composer({ input, visible }) {
  const { t, home, auth, menu, open, run, busy, go, notify } = useApp()
  const [body, write] = useState(''),
    [priv, protect] = useState(false),
    [files, attach] = useState([])
  const [edit, setEdit] = useState(''),
    [options, setOptions] = useState({})
  const [dragging, setDragging] = useState(false)
  const [writing, setWriting] = useState(false)
  const [gaze, setGaze] = useState(0)
  function look(e) {
    if (e.pointerType !== 'mouse' || priv || writing || dragging) return
    const { left, width } = e.currentTarget.getBoundingClientRect()
    setGaze(Math.round(((e.clientX - left) / width - 0.5) * 8))
  }
  const expression = priv ? 'private' : dragging ? 'attentive' : writing ? 'writing' : 'idle'
  const picker = useRef()
  const { links = {}, meta = {}, reward = {} } = options
  const Visibility = priv ? LockKeyhole : Globe
  const toggle = (name) => open(menu === name ? '' : name)
  const addFiles = useFiles(files, attach)
  function publish() {
    const text = body.trim()
    if (text.length < 2) {
      input.current.focus()
      if (text) notify(t('请至少写两个字', 'Write at least two characters'))
      return
    }
    if (!auth()) return
    run(async () => {
      const p = await api('posts', {
        body: text,
        title: meta.title?.trim() || autoTitle(text),
        private: priv,
        tags: (meta.tags || '')
          .split(/[,，]/)
          .map((x) => x.trim())
          .filter(Boolean),
        ...links,
        files: await Promise.all(files.map(readFile)),
        mode: reward.mode || 'free',
        price: Number(reward.price || 0),
        terms: reward.terms,
      })
      write('')
      setOptions({})
      attach([])
      protect(false)
      go('post/' + p.id)
    })
  }
  function keydown(e) {
    if (
      e.key === 'Enter' &&
      !e.nativeEvent.isComposing &&
      e.keyCode !== 229 &&
      !e.shiftKey &&
      (e.ctrlKey || e.metaKey)
    ) {
      e.preventDefault()
      publish()
    }
  }
  return (
    <>
      {visible && (
        <Sky
          suggest={(title) => {
            const next = body ? body + '\n' + title : title
            if (next.length > 8000) return notify(t('内容过长', 'Request too long'))
            write(next)
            input.current.focus()
          }}
        />
      )}
      <div className="intro" onPointerMove={look} onPointerLeave={() => setGaze(0)}>
        <Flight />
        <OwQ hero expression={expression} gaze={gaze} />
        <h1>{t('今天想一起做什么？', 'What can we do together?')}</h1>
      </div>
      <div
        className={'composer' + (dragging ? ' dragging' : '')}
        onClick={(e) => {
          if (e.target === e.currentTarget) input.current.focus()
        }}
        onPointerMove={look}
        onPointerLeave={() => setGaze(0)}
        onDragOver={(e) => {
          if (!e.dataTransfer.types.includes('Files')) return
          e.preventDefault()
          setDragging(true)
        }}
        onDragLeave={(e) => {
          if (!e.currentTarget.contains(e.relatedTarget)) setDragging(false)
        }}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          setDragging(false)
          addFiles(e.dataTransfer.files)
        }}
      >
        {dragging && (
          <div className="drop-target">
            <Paperclip size={19} />
            {t('松开添加附件，最多 8 个，合计 2 MiB', 'Drop up to 8 files, 2 MiB combined')}
          </div>
        )}
        <div className="attachments wrap">
          <Files files={files} setFiles={attach} />
          {(links.link || links.repo) && (
            <button onClick={() => setEdit('links')}>
              <Link2 size={15} />
              <span>{[links.link, links.repo].filter(Boolean).join(' · ')}</span>
            </button>
          )}
          {(meta.title || meta.tags) && (
            <button onClick={() => setEdit('meta')}>
              <Tags size={15} />
              <span>{[meta.title, meta.tags].filter(Boolean).join(' · ')}</span>
            </button>
          )}
        </div>
        <textarea
          ref={input}
          rows={2}
          name="body"
          value={body}
          onChange={(e) => write(e.target.value)}
          onPaste={(e) => {
            const file = e.clipboardData?.files?.[0]
            if (file && !e.clipboardData.getData('text/plain')) {
              e.preventDefault()
              addFiles(e.clipboardData.files)
            }
          }}
          onKeyDown={keydown}
          onFocus={() => {
            setWriting(true)
            setGaze(0)
          }}
          onBlur={() => setWriting(false)}
          aria-keyshortcuts="/"
          disabled={busy}
          maxLength={8000}
          aria-describedby="audience"
          aria-label={t('需求描述', 'Your request')}
          placeholder={t('写下你需要的帮助…', 'Describe what you need help with…')}
        />
        <div className="actions row">
          <input
            hidden
            ref={picker}
            multiple
            type="file"
            onChange={(e) => {
              addFiles(e.target.files)
              e.target.value = ''
            }}
          />
          <div className="dropdown">
            <button
              className="add"
              title={t('添加附件、链接或标签', 'Add files, links or tags')}
              aria-expanded={menu === 'extra'}
              onClick={() => toggle('extra')}
            >
              <Plus size={21} />
            </button>
            {menu === 'extra' && (
              <div className="menu extra" onClick={() => open('')}>
                <button onClick={() => picker.current.click()}>
                  <Paperclip size={16} />
                  {t('上传附件', 'Upload file')}
                  <small>≤ 2 MiB</small>
                </button>
                <button onClick={() => setEdit('links')}>
                  <Link2 size={16} />
                  {t('链接或 GitHub', 'Link or GitHub')}
                </button>
                <button onClick={() => setEdit('meta')}>
                  <Tags size={16} />
                  {t('标题与标签', 'Title and tags')}
                </button>
              </div>
            )}
          </div>
          <button
            className={'bounty' + (reward.mode ? ' active' : '')}
            onClick={() => setEdit('reward')}
          >
            <Coins size={18} />
            {reward.mode ? '$' + reward.price : t('添加悬赏', 'Bounty')}
          </button>
          <div className="dropdown end">
            <button
              className={priv ? 'visibility private' : 'visibility'}
              onClick={() => toggle('privacy')}
              aria-expanded={menu === 'privacy'}
            >
              <Visibility size={16} />
              {priv ? t('私有', 'Private') : t('公开', 'Public')}
              <ChevronDown size={14} />
            </button>
            {menu === 'privacy' && (
              <div className="menu privacy" onClick={() => open('')}>
                <button onClick={() => protect(false)}>
                  <Globe size={16} />
                  {t('公开，所有人可见', 'Public · Everyone')}
                  {!priv && <Check size={15} className="end" />}
                </button>
                <button onClick={() => protect(true)}>
                  <LockKeyhole size={16} />
                  {t('私有，仅邀请成员', 'Private · Invite only')}
                  {priv && <Check size={15} className="end" />}
                </button>
              </div>
            )}
          </div>
          <button
            className="send"
            aria-keyshortcuts="Control+Enter Meta+Enter"
            disabled={busy}
            title={t('发布需求', 'Post request')}
            onClick={publish}
          >
            <ArrowUp size={22} />
          </button>
        </div>
      </div>
      <div className="context" aria-live="polite">
        <div id="audience">
          <Audience priv={priv} />
        </div>
        <span className="keyboard-note">
          {t(
            'Ctrl / ⌘ + Enter 公开发布 · Enter 换行',
            'Ctrl / ⌘ + Enter to post publicly · Enter for a new line',
          )}
        </span>
      </div>
      {priv && (links.link || links.repo) && (
        <small>{t('外部链接需单独设置访问权限。', 'Protect external links at the source.')}</small>
      )}
      {!priv && (home.ai || home.decision) && (
        <small>
          {t(
            '公开文本可能由 AI 自动分类、翻译或总结。',
            'AI may classify, translate or summarize public text.',
          )}
        </small>
      )}
      {edit && (
        <Options
          kind={edit}
          details={options[edit] || {}}
          dismiss={() => setEdit('')}
          save={(v) => {
            setOptions({ ...options, [edit]: v })
            setEdit('')
          }}
        />
      )}
    </>
  )
}
