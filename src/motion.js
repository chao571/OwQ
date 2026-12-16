import { useRef, useEffect } from 'react'

const clamp = (n, limit) => Math.max(-limit, Math.min(n, limit))

// Capture on the stationary button, stretch only the face inside it.
export function usePull(disabled) {
  const drag = useRef(null)
  function release(e) {
    const d = drag.current
    if (!d || d.id !== e.pointerId) return
    d.id = null
    const node = e.currentTarget
    delete node.dataset.pulling
    node.style.removeProperty('--pull')
  }
  return {
    onPointerDown(e) {
      if (!e.isPrimary || e.button !== 0) return
      drag.current = null
      if (disabled || matchMedia('(prefers-reduced-motion: reduce)').matches) return
      e.currentTarget.setPointerCapture(e.pointerId)
      drag.current = { id: e.pointerId, x: e.clientX, y: e.clientY }
    },
    onPointerMove(e) {
      const d = drag.current
      if (!d || d.id !== e.pointerId) return
      const dx = e.clientX - d.x,
        dy = e.clientY - d.y
      if (!d.moved && Math.hypot(dx, dy) < 5) return
      d.moved = true
      const x = 32 * Math.tanh(dx / 74),
        y = 16 * Math.tanh(dy / 48)
      const stretch = Math.abs(x) / 245 - Math.abs(y) / 170
      e.currentTarget.dataset.pulling = 'true'
      e.currentTarget.style.setProperty(
        '--pull',
        `translate(${x}px,${y}px) rotate(${x / 6}deg) scale(${1 + stretch},${1 / (1 + stretch)})`,
      )
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onClickCapture(e) {
      if (e.detail && drag.current?.moved) {
        e.preventDefault()
        e.stopPropagation()
      }
      drag.current = null
    },
  }
}

// Touch scrolling stays native. Only a deliberate horizontal drag takes over a link.
export function useRailDrag(viewport, loop, animate) {
  const pointer = useRef(null),
    frame = useRef(0)
  useEffect(() => () => cancelAnimationFrame(frame.current), [animate, loop])
  function move(el, dx) {
    const width = el.firstElementChild.offsetWidth
    const next = el.scrollLeft + dx
    el.scrollLeft = loop && width ? ((next % width) + width) % width : next
  }
  function release(e) {
    const p = pointer.current
    if (!p || p.id !== e.pointerId) return
    p.id = null
    const el = viewport.current
    delete el.dataset.dragging
    if (!p.moved || !animate || e.type !== 'pointerup' || performance.now() - p.last > 90) return
    let last = performance.now(),
      v = p.v
    function coast(now) {
      const dt = clamp(now - last, 36)
      last = now
      v *= Math.exp(-dt / 135)
      move(el, v * dt)
      if (Math.abs(v) > 0.06) frame.current = requestAnimationFrame(coast)
    }
    frame.current = requestAnimationFrame(coast)
  }
  return {
    onDragStart: (e) => e.preventDefault(),
    onPointerDown(e) {
      if (e.button !== 0 || !e.isPrimary) return
      cancelAnimationFrame(frame.current)
      pointer.current =
        e.pointerType === 'touch'
          ? null
          : { id: e.pointerId, x: e.clientX, last: performance.now(), v: 0 }
    },
    onPointerMove(e) {
      const p = pointer.current
      if (!p || p.id !== e.pointerId) return
      if (!e.buttons) return release(e)
      const dx = p.x - e.clientX,
        el = e.currentTarget
      if (!p.moved) {
        if (Math.abs(dx) < 6) return
        p.moved = true
        el.setPointerCapture(p.id)
        el.dataset.dragging = 'true'
        el.querySelector('a:focus')?.blur()
      }
      const now = performance.now()
      p.v = 0.4 * p.v + 0.6 * clamp(dx / Math.max(8, now - p.last), 1.8)
      p.x = e.clientX
      p.last = now
      move(el, dx)
    },
    onPointerUp: release,
    onPointerCancel: release,
    onLostPointerCapture: release,
    onClickCapture(e) {
      if (e.detail && pointer.current?.moved) {
        e.preventDefault()
        e.stopPropagation()
      }
      pointer.current = null
    },
  }
}

function selectAdjacent(e) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return
  const options = [...e.currentTarget.querySelectorAll('button')]
  const index = options.indexOf(e.target)
  if (index < 0) return
  e.preventDefault()
  const next = { Home: 0, End: options.length - 1, ArrowLeft: index - 1, ArrowRight: index + 1 }[e.key]
  const button = options[(next + options.length) % options.length]
  button.focus()
  button.click()
}

// Move only the thumb during a swipe. Keep the actual filter and draft until release.
export function useSegments() {
  const drag = useRef(null)
  function finish(e) {
    if (drag.current?.id !== e.pointerId) return
    const host = e.currentTarget
    if (e.type === 'lostpointercapture' && e.target !== host) return
    drag.current = null
    const option = host.querySelector('[data-highlighted]')
    option?.removeAttribute('data-highlighted')
    host.style.removeProperty('--tracking')
    delete host.dataset.sliding
    if (e.type === 'pointerup' && option) {
      option.focus({ preventScroll: true })
      if (!option.matches('[aria-pressed=true]')) option.click()
    }
  }
  return {
    onKeyDown: selectAdjacent,
    onPointerDown(e) {
      if (e.isPrimary && e.button === 0) drag.current = { id: e.pointerId, x: e.clientX }
    },
    onPointerMove(e) {
      const g = drag.current
      if (!g || g.id !== e.pointerId) return
      if (!e.buttons) return finish(e)
      const host = e.currentTarget
      if (!g.dragging) {
        if (Math.abs(e.clientX - g.x) < 7) return
        host.setPointerCapture(e.pointerId)
        g.dragging = true
      }
      const options = host.children
      const first = options[0].getBoundingClientRect()
      const pos = Math.min(options.length - 1, Math.max(0, (e.clientX - first.left) / first.width - 0.5))
      const outside = e.clientY < first.top - 30 || e.clientY > first.bottom + 30
      const target = outside ? null : options[Math.round(pos)]
      const previous = host.querySelector('[data-highlighted]')
      if (target !== previous) {
        previous?.removeAttribute('data-highlighted')
        target?.setAttribute('data-highlighted', '')
      }
      if (outside) {
        delete host.dataset.sliding
        host.style.removeProperty('--tracking')
      } else {
        host.dataset.sliding = 'true'
        host.style.setProperty('--tracking', String(pos))
      }
    },
    onPointerUp: finish,
    onLostPointerCapture: finish,
    onPointerCancel: finish,
  }
}
