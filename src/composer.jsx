import React, { useState, useRef, useEffect } from 'react'
import {
  ArrowUp,
  Globe,
  LockKeyhole,
  Coins,
  SlidersHorizontal,
  Sparkles,
  Pause,
  Play,
} from 'lucide-react'
import { api, headline, useApp, useDraft, split, read, write } from './common'
import { FaceSwitch } from './face'
import { useFiles } from './files'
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
}
export function Composer() {
  const { t, act, go, home, toast } = useApp()
  const [d, change] = useDraft('owq:request:' + (home.me?.id || 'guest'), empty)
  const [panel, show] = useState('')
  const [writing, focus] = useState(false)
  const [drag, dragging] = useState(false)
  const [paused, pause] = useState(() => read('owq:paused', false))
  const f = useFiles(),
    input = useRef()
  useEffect(() => {
    const key = (e) => {
      if (
        e.key === '/' &&
        !e.target.closest('input,textarea,select') &&
        !document.querySelector('.overlay')
      ) {
        e.preventDefault()
        input.current.focus()
      }
    }
    document.addEventListener('keydown', key)
    return () => document.removeEventListener('keydown', key)
  }, [])
  const field = (name) => ({ value: d[name], onChange: (e) => change({ [name]: e.target.value }) })
  const toggle = (key) => show(panel === key ? '' : key)
  const submit = () => {
    if (!d.body.trim()) return input.current.focus()
    if (d.price && (!d.terms.trim() || +d.price < 1 || !Number.isInteger(+d.price))) {
      show('budget')
      return toast(t('请填写正整数预算和验收说明', 'Add a whole-number budget and acceptance criteria'))
    }
    const key = d.key || crypto.getRandomValues(new Uint32Array(4)).join('-')
    const body = d.body.trim()
    change({ key })
    act(async () => {
      const { id } = await api(
        'posts',
        {
          ...d,
          body,
          title: d.title.trim() || (headline(body) || body).slice(0, 110),
          price: Number(d.price),
          tags: split(d.tags),
        },
        f.files,
        key,
      )
      change(null)
      f.clear()
      go('/post/' + id, { published: true })
    })
  }
  const examples = [
    [
      t('修复一张老照片', 'Restore a photo'),
      t(
        '帮我修复这张老照片，保留原本的色调和人物表情。',
        'Help restore this photo while keeping its original colours and expressions.',
      ),
    ],
    [
      t('做一个小工具', 'Build a tool'),
      t('我想做一个离线也能用的番茄钟，', 'I’d like a focus timer that also works offline. '),
    ],
    [
      t('设计一张海报', 'Design a poster'),
      t('帮我为周末的活动设计一张海报，主题是', 'Design a poster for a weekend event about '),
    ],
  ]
  return (
    <section className="hero">
      <FaceSwitch
        expression={d.private ? 'private' : drag ? 'attentive' : writing ? 'writing' : 'idle'}
      />
      <h1>{t('今天想一起做什么？', 'What would you like to make happen?')}</h1>
      <p className="sub">
        {t(
          '写下任何想法，交给全球擅长使用 AI 的人一起实现',
          'Your request. Human creativity. AI possibilities.',
        )}
      </p>
      <div
        className={'composer ' + (drag ? 'drag' : '')}
        {...f.handlers}
        onDragEnter={() => dragging(true)}
        onDragLeave={() => dragging(false)}
        onDrop={(e) => {
          dragging(false)
          f.handlers.onDrop(e)
        }}
      >
        <textarea
          ref={input}
          {...field('body')}
          onFocus={() => focus(true)}
          onBlur={() => focus(false)}
          maxLength={12000}
          placeholder={t('写下你需要的帮助…', 'Describe what you need…')}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.nativeEvent.isComposing) submit()
          }}
        />
        {f.list}
        {panel === 'more' && (
          <div className="fields">
            <input placeholder={t('自定标题', 'Title')} maxLength={120} {...field('title')} />
            <input placeholder={t('标签，用逗号分隔', 'Tags, comma-separated')} {...field('tags')} />
            <input placeholder="https://" {...field('link')} />
            {home.github && <input placeholder="GitHub · owner/repo" {...field('repo')} />}
          </div>
        )}
        {panel === 'budget' && (
          <div className="fields">
            <div className="row">
              <select aria-label={t('币种', 'Currency')} {...field('currency')}>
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
                  change({ price: '', terms: '' })
                  show('')
                }}
              >
                {t('免费', 'Free')}
              </button>
            </div>
            <input {...field('terms')} placeholder={t('一句话验收说明', 'Acceptance criteria')} />
            <small>
              {t(
                '双方站外自主结算，平台不经手资金。',
                'Settle directly off-site. OwQ does not handle money.',
              )}
            </small>
          </div>
        )}
        <div className="row actions">
          {f.picker}
          <button title={t('标题与标签', 'Title and tags')} onClick={() => toggle('more')}>
            <SlidersHorizontal size={17} />
          </button>
          <button onClick={() => toggle('budget')}>
            <Coins size={17} />
            {d.price ? (d.currency === 'USD' ? '$' : '¥') + d.price : t('添加悬赏', 'Budget')}
          </button>
          {home.ai && !d.private && (
            <button
              title={t('发送给 AI 润色', 'Send to AI for polishing')}
              onClick={() =>
                act(async () => change({ body: (await api('polish', { body: d.body })).text }))
              }
            >
              <Sparkles size={17} />
            </button>
          )}
          <button className="push" onClick={() => change({ private: !d.private })}>
            {d.private ? <LockKeyhole size={16} /> : <Globe size={16} />}
            {d.private ? t('私有', 'Private') : t('公开', 'Public')}
          </button>
          <button className="primary send" aria-label={t('发布需求', 'Post request')} onClick={submit}>
            <ArrowUp size={21} />
          </button>
        </div>
      </div>
      <div className="examples row wrap">
        {d.private ? (
          <small>{t('仅你和受邀成员可见', 'Only you and invited members can see this')}</small>
        ) : d.body || f.files.length ? (
          <small>
            {t(
              '文字草稿保存在此浏览器，附件刷新后需重新选择',
              'Draft saved on this device. Reattach files after refreshing.',
            )}
          </small>
        ) : (
          <>
            <small>{t('示例', 'Examples')}</small>
            {examples.map(([name, body]) => (
              <button
                key={name}
                className="chip"
                onClick={() => {
                  change({ body })
                  input.current.focus()
                }}
              >
                {name}
              </button>
            ))}
          </>
        )}
      </div>
      <button
        className="motion"
        aria-pressed={paused}
        title={paused ? t('播放动效', 'Play animations') : t('暂停动效', 'Pause animations')}
        onClick={() => {
          pause(!paused)
          write('owq:paused', !paused)
        }}
      >
        {paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
    </section>
  )
}
