import React, { useLayoutEffect, useRef, useImperativeHandle } from 'react'
import { attachCard, attachGoop, attachMenuHighlight, attachInput, TABS_FEEL } from '@goopui/core'
import { useApp } from './common'

// Keep the controls native. goopUI owns only the aria-hidden drawing layers.
const gel = {
  preset: 'playful',
  splash: 'off',
  hitEffect: 'none',
  reach: 18,
  idle: false,
  taffyLength: 52,
  dripCount: 1,
  dripSize: 6,
  dripLength: 9,
  fallDistance: 14,
  softness: 3.4,
  squish: 0.12,
}
const effects = {
  button: (el) => attachGoop(el, gel),
  ink: (el) => attachGoop(el, { ...gel, restingDrips: [{ x: 0.68, length: 1.4, size: 1.05 }] }),
  rim: (el) =>
    attachGoop(el, {
      ...gel,
      interactive: false,
      keyboard: false,
      taffy: false,
      squish: 0,
      clickGoop: 0,
      reach: 0,
      maxDrips: 2,
      pointerReaction: 0,
      flowToCursor: 0,
      scrollSlosh: 0,
      idle: true,
      restingDrips: [
        { x: 0.115, length: 1.3, size: 1.35 },
        { x: 0.159, length: 4, size: 1.5 },
        { x: 0.76, length: 1.8, size: 1.2 },
      ],
    }),
  card: (el) => attachCard(el, { swell: 1.35 }),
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
  useImperativeHandle(ref, () => host.current, [Tag])
  const active = !paused && !props.disabled && !props.inert && !props.hidden
  useLayoutEffect(() => {
    if (!active) return
    const el = host.current
    const handle = effects[effect](el)
    if (effect !== 'rim') return () => handle.destroy()
    // A single drop on the first edit of a draft. Never animate individual keystrokes.
    const field = el.querySelector('textarea')
    const start = () => handle.drip(el.clientWidth * 0.63)
    field.addEventListener('input', start, { once: true })
    return () => {
      field.removeEventListener('input', start)
      handle.destroy()
    }
  }, [effect, Tag, active])
  return (
    <Tag
      {...props}
      {...(effect === 'tabs' ? slide : effect === 'menu' ? menuEvents : {})}
      data-fluid={effect}
      ref={host}
    >
      {typeof children === 'string' ? <span data-goop-label="">{children}</span> : children}
    </Tag>
  )
}
