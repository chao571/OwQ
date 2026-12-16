import React, { useId, useRef } from 'react'
import { SmilePlus } from 'lucide-react'
import { positive, negative } from '../server/reactions'
import { api, useApp } from './common'

export function Reactions({ post, work }) {
  const { home, auth, run, busy, t } = useApp()
  const { reaction, counts = [] } = (work || post).votes
  const id = useId(),
    picker = useRef(),
    trigger = useRef()
  const locked =
    post.paused ||
    post.state === 'cancelled' ||
    home.me?.id === (work?.user || post.owner).id ||
    (work && post.pools.some((b) => b.state === 'settled' && b.winner === work.id))
  function choose(symbol) {
    picker.current?.hidePopover()
    if (locked || busy || !auth()) return
    run(() =>
      api('posts/' + post.id + '/vote', {
        id: work?.id || 0,
        emoji: reaction === symbol ? null : symbol,
      }),
    )
  }
  const [open, setOpen] = React.useState(false)
  function place() {
    const el = picker.current
    setOpen(el.matches(':popover-open'))
    if (!el.matches(':popover-open')) return
    const rect = trigger.current.getBoundingClientRect()
    const x = Math.max(8, Math.min(rect.left, innerWidth - el.offsetWidth - 8))
    const y =
      rect.bottom + el.offsetHeight + 12 <= innerHeight
        ? rect.bottom + 6
        : Math.max(8, rect.top - el.offsetHeight - 6)
    el.style.left = x + 'px'
    el.style.top = y + 'px'
  }
  React.useEffect(() => {
    const el = picker.current
    if (!el || !open) return
    const close = () => el.hidePopover()
    window.addEventListener('resize', close)
    window.addEventListener('scroll', close)
    return () => {
      window.removeEventListener('resize', close)
      window.removeEventListener('scroll', close)
    }
  }, [locked, open])
  if (locked && !counts.length) return null
  return (
    <div className="reactions" onClick={(e) => e.stopPropagation()}>
      {!locked && (
        <>
          <button
            type="button"
            ref={trigger}
            className="react-add"
            title={t('表情回应', 'React')}
            popoverTarget={id}
            disabled={busy}
          >
            <SmilePlus size={16} />
            {!counts.length && t('回应', 'React')}
          </button>
          <div id={id} className="reaction-picker" ref={picker} popover="auto" onToggle={place}>
            {[positive, negative].map((row, i) => (
              <div key={i} role="group" aria-label={i ? t('不赞同', 'Disagree') : t('赞同', 'Agree')}>
                <span>{i ? t('不赞同', 'Disagree') : t('赞同', 'Agree')}</span>
                {row.map((symbol) => (
                  <button
                    key={symbol}
                    type="button"
                    aria-pressed={reaction === symbol}
                    onClick={() => choose(symbol)}
                  >
                    {symbol}
                  </button>
                ))}
              </div>
            ))}
          </div>
        </>
      )}
      {counts.map(({ symbol, count }) => (
        <button
          key={symbol}
          className="react-chip"
          type="button"
          disabled={locked || busy}
          title={reaction === symbol ? t('撤回回应', 'Remove reaction') : symbol}
          aria-pressed={reaction === symbol}
          onClick={() => choose(symbol)}
        >
          {symbol} <span>{count}</span>
        </button>
      ))}
    </div>
  )
}
