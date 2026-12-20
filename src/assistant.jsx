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
        node.style.setProperty('--foot', Math.round(overlap) + 'px')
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
