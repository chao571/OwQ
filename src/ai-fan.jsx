import { enableTicks, tick } from './ticks'
import React, { useState, useRef, useEffect, useLayoutEffect } from 'react'
import { createPortal } from 'react-dom'
import { ChevronsUpDown, Copy, X } from 'lucide-react'
import { aiClients, fanOrder, agentPrompt } from '../shared/ai-clients.js'
import { api, useApp } from './common'
import { Fluid } from './fluid'
import { read, store } from './session'

// public/ai-icons.webp: 4 x 3 tiles, same layout as pillow.webp. Tile 0 is the general AI mark (unused),
// tile 5 the Gemini app (phones only).
const tiles = [
  'ai',
  'codex',
  'claude-code',
  'antigravity',
  'cursor',
  'gemini',
  'copilot',
  'windsurf',
  'opencode',
  'trae',
]
export function AiIcon({ name }) {
  const index = tiles.indexOf(name)
  return (
    <span
      className="ai-icon"
      aria-hidden="true"
      style={{ backgroundPosition: ((index % 4) * 100) / 3 + '% ' + Math.floor(index / 4) * 50 + '%' }}
    />
  )
}

// Phones and tablets get the vendors' mobile apps where a client lists one.
const mobile =
  typeof navigator !== 'undefined' &&
  (/Android|iPhone|iPad|iPod/i.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1))
const byKey = Object.fromEntries(
  aiClients.map((c) => [
    c.key,
    { ...c, ...(mobile && c.mobile), icon: (mobile && c.mobile?.icon) || c.key },
  ]),
)
const n = fanOrder.length
const STEP = 64
// Offset of item i from the centre, wrapped so the stack loops.
const offset = (i, pos) => {
  const k = ((((i - pos + n / 2) % n) + n) % n) - n / 2
  return k
}
function look(k, compact) {
  const a = Math.abs(k)
  const opacity =
    a <= 1 ? 1 - a * 0.04 : a <= 2 ? 0.96 - (a - 1) * 0.56 : Math.max(0, 0.4 - (a - 2) * 0.34)
  return {
    transform:
      'translate(' +
      -(k * k) * 7 +
      'px,' +
      k * STEP +
      'px) rotate(' +
      k * 3 +
      'deg) scale(' +
      (1 - Math.min(a, 3) * 0.07) +
      ')',
    opacity: compact ? Math.max(0, 1 - a * 0.55) : opacity,
    zIndex: 10 - Math.round(a),
    pointerEvents: a > (compact ? 1.5 : 3.2) ? 'none' : undefined,
    visibility: a > (compact ? 1.5 : 3.4) ? 'hidden' : undefined,
  }
}

// The note sits beside the fan, left of the labels, when there is room; otherwise above it.
const EXPLAIN = 300
const explainBeside = (fan) => !fan.compact && fan.x - 220 - 16 >= 240
function explainPlace(fan) {
  if (explainBeside(fan))
    return {
      right: innerWidth - fan.x + 220,
      top: fan.y,
      width: Math.min(EXPLAIN, fan.x - 220 - 16),
      transform: 'translateY(-50%)',
    }
  const lift = (fan.compact ? 1.5 : 3.3) * STEP + 30
  return {
    right: Math.max(12, innerWidth - fan.x - 30),
    bottom: Math.max(12, innerHeight - fan.y + lift),
    width: Math.min(EXPLAIN, innerWidth - 24),
  }
}

// The AI button on a request opens the same fan, bound to that request.
export function askAi(post, title) {
  dispatchEvent(new CustomEvent('owq:ai', { detail: { post, title } }))
}
export function AiButton({ post, label }) {
  const { t, home, auth } = useApp()
  const saved = read('owq:ai')
  const icon = (byKey[saved] || byKey.codex).icon
  return (
    <button
      type="button"
      className="ai-ask"
      aria-haspopup="dialog"
      title={t('让 AI 来做', 'Let AI do this request')}
      onClick={(e) => {
        e.stopPropagation()
        if (!home.me) return auth()
        askAi(post.id, post.title)
      }}
    >
      <AiIcon name={icon} />
      {label ?? 'AI'}
    </button>
  )
}

export function AiLauncher() {
  const { t, lang, home, auth, notify } = useApp()
  const zh = String(lang || '').startsWith('zh')
  const [current, setCurrent] = useState(() => (byKey[read('owq:ai')] ? read('owq:ai') : 'codex'))
  const [fan, setFan] = useState(null) // { x, y } of the button centre while open
  const [pos, setPos] = useState(fanOrder.indexOf(current))
  const [dragging, setDragging] = useState(false)
  const [note, setNote] = useState(null)
  const button = useRef()
  const layer = useRef()
  const code = useRef(null)
  const drag = useRef(null)
  const lastCentre = useRef(null)
  // The request the fan is for: set by the AI button on a request, null for the bottom-right one.
  const target = useRef(null)
  const [task, setTask] = useState(null)
  // The short introduction shows the first time someone opens the fan, then never again.
  const [intro, setIntro] = useState(false)

  function prefetch() {
    // Fetch the one-time code when the fan opens, so the click can open the client and copy
    // the prompt while the browser still treats it as a user gesture.
    if (!home.me || code.current) return
    const post = target.current?.post
    code.current = api('agent/link', post ? { post } : {}).catch((e) => ({ error: e.message }))
  }
  function aim(next) {
    if (target.current?.post !== next?.post) code.current = null
    target.current = next
    setTask(next)
  }
  useEffect(() => {
    const onAsk = (e) => {
      aim(e.detail || null)
      open()
    }
    addEventListener('owq:ai', onAsk)
    return () => removeEventListener('owq:ai', onAsk)
  })
  function open() {
    enableTicks()
    const r = button.current.getBoundingClientRect()
    const compact = mobile || innerWidth <= 760 || innerHeight < 470
    const margin = Math.min(innerHeight / 2, (compact ? 1 : 3) * STEP + 40)
    const y = Math.min(Math.max(r.top + r.height / 2, margin), innerHeight - margin)
    setPos(fanOrder.indexOf(current))
    setNote(null)
    setFan({ x: r.left + r.width / 2, y, compact })
    const first = !read('owq:ai-intro')
    setIntro(first)
    if (first) store('owq:ai-intro', 1)
    prefetch()
  }
  function close(focus = true) {
    setFan(null)
    setDragging(false)
    drag.current = null
    if (focus) requestAnimationFrame(() => button.current?.focus({ preventScroll: true }))
  }
  const centre = fanOrder[((Math.round(pos) % n) + n) % n]

  useEffect(() => {
    if (!fan) return
    const el = layer.current
    // Wheel needs a non-passive listener so the page behind does not scroll.
    let last = 0,
      direction = 0
    const onWheel = (e) => {
      if (e.ctrlKey || !e.deltaY) return
      e.preventDefault()
      const now = performance.now(),
        step = Math.sign(e.deltaY)
      // Discrete wheels send line/page units or large pixel steps. Group fine
      // trackpad deltas until a pause or direction change.
      const fine = e.deltaMode === 0 && Math.abs(e.deltaY) < 48
      const tail = fine && direction === step && now - last < 130
      last = now
      direction = step
      if (!tail) setPos((p) => Math.round(p) + step)
    }
    const onResize = () => close(false)
    const escape = (e) => {
      if (e.key === 'Escape' && !e.isComposing) {
        e.preventDefault()
        e.stopPropagation()
        close()
      }
    }
    addEventListener('keydown', escape, true)
    el.addEventListener('wheel', onWheel, { passive: false })
    addEventListener('resize', onResize)
    return () => {
      el.removeEventListener('wheel', onWheel)
      removeEventListener('resize', onResize)
      removeEventListener('keydown', escape, true)
    }
  }, [fan])

  // Safari only lets a page write the clipboard inside the click itself, so hand it a
  // promise there; other browsers fall back to writeText.
  function copy(text) {
    try {
      if (window.ClipboardItem && navigator.clipboard?.write) {
        return navigator.clipboard
          .write([
            new ClipboardItem({ 'text/plain': text.then((v) => new Blob([v], { type: 'text/plain' })) }),
          ])
          .then(
            () => true,
            () =>
              text
                .then((v) => navigator.clipboard.writeText(v))
                .then(
                  () => true,
                  () => false,
                ),
          )
      }
    } catch {}
    return text
      .then((v) => navigator.clipboard?.writeText(v))
      .then(
        () => !!navigator.clipboard,
        () => false,
      )
  }
  async function launch(key) {
    const c = byKey[key]
    if (!home.me) {
      close(false)
      auth()
      return
    }
    prefetch()
    const pending = code.current
    code.current = null
    const built = pending.then((data) => {
      if (!data || data.error)
        throw Error(
          data?.error || t('暂时拿不到连接码，请稍后再试', 'Could not get a connect code, try again'),
        )
      const prompt = agentPrompt({
        origin: data.origin || location.origin,
        code: data.code,
        client: key,
        zh,
      })
      return { data, prompt, text: prompt }
    })
    // Copy before opening the app: once it takes focus the page can no longer write the clipboard.
    const copying = copy(built.then((b) => b.text))
    let b
    try {
      b = await built
    } catch (e) {
      notify(e.message)
      return
    }
    store('owq:ai', key)
    setCurrent(key)
    close()
    if (c.link) location.href = c.link(b.prompt)
    const copied = await copying
    setNote({ key, text: b.text, prompt: b.prompt, copied: !!copied })
  }

  function pick(key, k, e) {
    if (drag.current?.moved) return e.preventDefault()
    if (Math.abs(k) > 1.5) return setPos((p) => Math.round(p + k))
    launch(key)
  }
  function onKey(e) {
    if (e.key === 'Escape') close()
    else if (e.key === 'ArrowUp') setPos((p) => Math.round(p) - 1)
    else if (e.key === 'ArrowDown') setPos((p) => Math.round(p) + 1)
    else if (e.key === 'Enter' || e.key === ' ') launch(centre)
    else if (e.key === 'Tab') close()
    else return
    e.preventDefault()
  }
  useLayoutEffect(() => {
    if (fan && lastCentre.current && lastCentre.current !== centre) tick()
    lastCentre.current = fan ? centre : null
    if (!fan) return
    layer.current?.querySelector('.ai-fan-item[data-centre]')?.focus({ preventScroll: true })
  }, [fan, centre])

  const stack = fan && (
    <div
      className="ai-fan"
      ref={layer}
      style={{ '--x': fan.x + 'px' }}
      role="dialog"
      aria-label={t('选择 AI 客户端', 'Choose an AI client')}
      onKeyDown={onKey}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return
        const face = document.querySelector('.face-switch')
        const r = face?.getBoundingClientRect()
        if (
          r &&
          e.clientX >= r.left &&
          e.clientX <= r.right &&
          e.clientY >= r.top &&
          e.clientY <= r.bottom
        )
          face.click()
        else close()
      }}
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) return
        if (!e.isPrimary || e.button) return
        drag.current = { id: e.pointerId, y: e.clientY, pos, moved: false }
      }}
      onPointerMove={(e) => {
        const d = drag.current
        if (!d || d.id !== e.pointerId || !e.buttons) return
        const dy = e.clientY - d.y
        if (!d.moved && Math.abs(dy) < 6) return
        if (!d.moved) {
          d.moved = true
          e.currentTarget.setPointerCapture(e.pointerId)
          setDragging(true)
        }
        setPos(d.pos - dy / STEP)
      }}
      onPointerUp={(e) => {
        const d = drag.current
        if (!d || d.id !== e.pointerId) return
        setDragging(false)
        setPos((p) => Math.round(p))
        // Let the click that follows a drag see `moved`, then clear it.
        setTimeout(() => (drag.current = null))
      }}
      onPointerCancel={() => {
        drag.current = null
        setDragging(false)
        setPos((p) => Math.round(p))
      }}
    >
      {intro && (
        <div
          className="ai-fan-explain"
          role="note"
          data-side={explainBeside(fan) ? 'beside' : 'above'}
          style={explainPlace(fan)}
        >
          <strong>{t('交给 AI 做', 'Hand it to an AI')}</strong>
          <span>
            {t(
              '选一个 AI 客户端，它会打开这个求助，读一页说明就开始做，做完用你的名义交上去。',
              'Pick an AI client. It opens the request, reads one page of instructions, does the work and submits it in your name.',
            )}
          </span>
        </div>
      )}
      <div
        className="ai-fan-stack"
        data-dragging={dragging || undefined}
        style={{ left: fan.x, top: fan.y }}
      >
        {fanOrder.map((key, i) => {
          const k = offset(i, pos)
          const c = byKey[key]
          const near = Math.abs(k) <= 1.5
          return (
            <button
              key={key}
              type="button"
              className="ai-fan-item"
              data-centre={key === centre && Math.abs(k) < 0.5 ? '' : undefined}
              tabIndex={key === centre ? 0 : -1}
              aria-label={c.label}
              aria-hidden={near ? undefined : true}
              style={look(k, fan.compact)}
              onClick={(e) => pick(key, k, e)}
            >
              <span
                className="ai-fan-label"
                style={{ opacity: Math.max(0, 1 - Math.max(0, Math.abs(k) - 1) * 1.6) }}
              >
                {c.label}
              </span>
              <AiIcon name={c.icon} />
            </button>
          )
        })}
      </div>
    </div>
  )

  const c = note && byKey[note.key]
  return (
    <>
      <Fluid
        ref={button}
        className="ai-launch"
        aria-label={t('交给 AI：', 'Work with AI: ') + byKey[current].label}
        aria-haspopup="dialog"
        aria-expanded={!!fan}
        title={byKey[current].label}
        onPointerEnter={prefetch}
        onClick={() => {
          if (fan) return close()
          aim(null)
          open()
        }}
      >
        <AiIcon name={byKey[current].icon} />
        <ChevronsUpDown size={15} aria-hidden="true" />
      </Fluid>
      {stack && createPortal(stack, document.body)}
      {note &&
        createPortal(
          <div className="ai-note" role="status">
            <button
              type="button"
              className="ai-note-close"
              aria-label={t('关闭', 'Close')}
              onClick={() => setNote(null)}
            >
              <X size={14} />
            </button>
            <div className="ai-note-head">
              <AiIcon name={c.icon} />
              <strong>
                {c.link && !c.paste
                  ? t('正在打开 ', 'Opening ') + c.label
                  : note.copied
                    ? t('提示词已复制', 'Prompt copied')
                    : t('复制下面的提示词', 'Copy the prompt below')}
              </strong>
            </div>
            <p>
              {c.paste
                ? (note.copied
                    ? t(
                        '提示词已复制，在 {0} 里粘贴后发送。',
                        'The prompt is copied; paste it in {0} and send.',
                      )
                    : t('在 {0} 里粘贴后发送。', 'Paste it in {0} and send.')
                  ).replace('{0}', c.label)
                : c.link
                  ? (note.copied
                      ? t(
                          '提示词已填好，在 {0} 里确认后发送。没打开的话，提示词也已复制，可以直接粘贴过去。',
                          'The prompt is filled in; review it in {0} and send. If nothing opened, it is also copied, so paste it there.',
                        )
                      : t(
                          '提示词已填好，在 {0} 里确认后发送。没打开的话，可以直接粘贴过去。',
                          'The prompt is filled in; review it in {0} and send. If nothing opened, paste it there.',
                        )
                    ).replace('{0}', c.label)
                  : t(...c.hint)}
              {note.key === 'claude-code' &&
                !mobile &&
                t(
                  ' 第一次用链接前，先在终端运行一次 claude 并发送任意一句话。',
                  ' Before the first link, run claude in a terminal once and send any message.',
                )}
            </p>
            {!note.copied && (
              <textarea readOnly value={note.text} rows={4} onFocus={(e) => e.target.select()} />
            )}
            <div className="ai-note-actions">
              <button
                type="button"
                onClick={() =>
                  navigator.clipboard?.writeText(note.text).then(
                    () => notify(t('已复制', 'Copied')),
                    () => notify(t('复制失败，请手动选择文字', 'Copy failed, select the text manually')),
                  )
                }
              >
                <Copy size={14} />
                {t('复制提示词', 'Copy prompt')}
              </button>
              {c.alt && <a href={c.alt.link(note.prompt)}>{t('改用 ', 'Use ') + c.alt.label}</a>}
            </div>
            <small>
              {t(
                '链接 30 分钟内打开有效，只对应这个求助。AI 交的成果直接用你的名义发出。',
                'Open the link within 30 minutes; it covers this one request. The result goes out in your name.',
              )}
            </small>
          </div>,
          document.body,
        )}
    </>
  )
}
