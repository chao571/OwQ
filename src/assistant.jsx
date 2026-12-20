import React, { useEffect, useRef } from 'react'
import { AiLauncher } from './ai-fan'
import './assistant.css'

// The bottom-right corner holds the AI client button; it opens the fan stack upwards and downwards.
// When the footer scrolls into view the button rises above it, so it never covers the footer's buttons.
export function Assistant() {
  const box = useRef(null)
  useEffect(() => {
    let frame
    function lift() {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => {
        const node = box.current
        const foot = document.querySelector('.shell > .foot')
        if (!node) return
        const tools = foot?.querySelector('.footer-tools')
        const top = tools?.getBoundingClientRect().top
        const bottom = window.visualViewport?.height ?? innerHeight
        const overlap = top === undefined || !tools.offsetParent ? 0 : Math.max(0, bottom - top + 8)
        // Probe the original position, never the shifted button, to avoid oscillation.
        let liftBy = 0
        let compact = false
        if (innerWidth <= 1180 && node.offsetHeight && getComputedStyle(node).position === 'fixed') {
          const y = bottom - overlap - 14 - node.offsetHeight / 2
          const x = innerWidth - 48
          for (const offset of [0, -20, 20]) {
            const under = document.elementsFromPoint(x, y + offset)
            const bar = innerWidth <= 760 && under.find((el) => el.matches('.brief > .interactions'))
            const action = bar || under.find(
              (el) => !node.contains(el) && el.matches('button, a, input, textarea, .thread-controls, .interactions'),
            )
            if (action) {
              const rect = action.getBoundingClientRect()
              if (bar || rect.height < 120) liftBy = Math.max(liftBy, y - rect.top + node.offsetHeight / 2 + 8)
            }
            compact ||= under.some((el) => el.matches('.Post-body, .site-embed, .request-card h3, .request-card p'))
          }
        }
        node.toggleAttribute('data-compact', compact)
        node.style.setProperty('--foot', Math.round(overlap + liftBy) + 'px')
        node.style.setProperty('--foot-height', (foot?.offsetHeight || 0) + 'px')
      })
    }
    lift()
    addEventListener('scroll', lift, { passive: true })
    addEventListener('resize', lift)
    const watch = new ResizeObserver(lift)
    watch.observe(document.body)
    return () => {
      cancelAnimationFrame(frame)
      removeEventListener('scroll', lift)
      removeEventListener('resize', lift)
      watch.disconnect()
    }
  }, [])
  return (
    <aside className="owq-helper" ref={box}>
      <AiLauncher />
    </aside>
  )
}
