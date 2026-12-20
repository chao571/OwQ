import React, { useLayoutEffect, useRef, useImperativeHandle } from 'react'
import { attachMenuHighlight, attachInput, TABS_FEEL } from '@goopui/core'
import { useApp } from './common'

// Keep the controls native. goopUI owns only the aria-hidden drawing layers.
const effects = {
  field: (el) => attachInput(el, el.querySelector('textarea,input'), { ripple: 1.3 }),
  // Preserve aria-pressed on filter buttons, use the same physics as goopUI tabs.
  tabs: (el) =>
    attachMenuHighlight(el, {
      feel: TABS_FEEL,
      followPointer: false,
      pop: false,
      find: (node) =>
        node.querySelector('[data-highlighted]') || node.querySelector('button[aria-pressed=true]'),
    }),
  menu: (el) => attachMenuHighlight(el),
}

function highlight(e) {
  for (const item of e.currentTarget.querySelectorAll('a,button')) {
    item.toggleAttribute('data-highlighted', item.contains(e.target))
  }
}
function clearHighlight(e) {
  e.currentTarget.querySelector('[data-highlighted]')?.removeAttribute('data-highlighted')
}
const menuEvents = {
  onPointerOver: highlight,
  onPointerLeave: clearHighlight,
  onFocus: highlight,
  onBlur: clearHighlight,
}

// Preview a horizontal slide without fetching a new feed or hiding a draft mid-gesture.
function useSlide() {
  const gesture = useRef()
  function finish(e) {
    if (!gesture.current || gesture.current.id !== e.pointerId) return
    if (e.type === 'lostpointercapture' && e.target !== e.currentTarget) return
    gesture.current = null
    const target = e.currentTarget.querySelector('[data-highlighted]')
    clearHighlight(e)
    if (e.type === 'pointerup' && target) {
      target.focus({ preventScroll: true })
      if (!target.matches('[aria-pressed=true]')) target.click()
    }
  }
  return {
    onPointerDown(e) {
      if (e.isPrimary && e.button === 0) gesture.current = { id: e.pointerId, x: e.clientX }
    },
    onPointerMove(e) {
      const g = gesture.current
      if (!g || g.id !== e.pointerId) return
      if (!e.buttons) return finish(e)
      const host = e.currentTarget
      if (!g.dragging) {
        if (Math.abs(e.clientX - g.x) < 7) return
        host.setPointerCapture(g.id)
        g.dragging = true
      }
      const box = host.getBoundingClientRect()
      const choices = host.querySelectorAll('button')
      const i = Math.floor(((e.clientX - box.left) / box.width) * choices.length)
      const target = choices[Math.max(0, Math.min(choices.length - 1, i))]
      if (e.clientY < box.top - 30 || e.clientY > box.bottom + 30) return clearHighlight(e)
      if (target.hasAttribute('data-highlighted')) return
      clearHighlight(e)
      target.setAttribute('data-highlighted', '')
    },
    onPointerUp: finish,
    onLostPointerCapture: finish,
    onPointerCancel: finish,
  }
}
export function Fluid({ as: Tag = 'button', effect = 'button', children, ref, ...props }) {
  const { paused } = useApp()
  const slide = useSlide()
  const host = useRef()
  // Touch browsers can synthesize a click on release even after a long press.
  // Only filter the card's own navigation. Child actions and keyboard clicks stay native.
  const touchStart = useRef(null)
  const cardEvents =
    effect === 'card' && (Tag === 'a' || props.onClick)
      ? {
          onPointerDownCapture(e) {
            if (e.isPrimary && !e.button && !e.target.closest('button,input,textarea,select')) {
              const el = e.currentTarget
              const bounds = el.getBoundingClientRect()
              el.style.setProperty('--press-x', e.clientX - bounds.left + 'px')
              el.style.setProperty('--press-y', e.clientY - bounds.top + 'px')
              el.dataset.pressing = 'true'
            }
            touchStart.current = e.pointerType === 'touch' ? performance.now() : null
            props.onPointerDownCapture?.(e)
          },
          onPointerUpCapture(e) {
            delete e.currentTarget.dataset.pressing
            props.onPointerUpCapture?.(e)
          },
          onPointerCancelCapture(e) {
            delete e.currentTarget.dataset.pressing
            props.onPointerCancelCapture?.(e)
          },
          onPointerLeave(e) {
            delete e.currentTarget.dataset.pressing
            props.onPointerLeave?.(e)
          },
          onClick(e) {
            const start = touchStart.current
            touchStart.current = null
            if (start !== null && e.detail && performance.now() - start >= 500) {
              if (e.target.closest('button,input,textarea,select')) return
              e.preventDefault()
              e.stopPropagation()
              return
            }
            props.onClick?.(e)
          },
        }
      : null
  useImperativeHandle(ref, () => host.current, [Tag])
  const active = !paused && !props.disabled && !props.inert && !props.hidden
  useLayoutEffect(() => {
    if (!active || !effects[effect]) return
    const el = host.current
    const handle = effects[effect](el)
    return () => handle.destroy()
  }, [effect, Tag, active])
  return (
    <Tag
      {...props}
      {...cardEvents}
      {...(effect === 'tabs' ? slide : effect === 'menu' ? menuEvents : {})}
      data-fluid={effect}
      ref={host}
    >
      {typeof children === 'string' ? <span data-goop-label="">{children}</span> : children}
    </Tag>
  )
}
