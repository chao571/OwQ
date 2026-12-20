function motionAllowed() {
  if (typeof window === 'undefined') return false
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const shell = document.querySelector('.shell')
  return !shell || shell.dataset.motion !== 'paused'
}

export function captureCard(el) {
  if (!el || !motionAllowed()) return
  const rect = el.getBoundingClientRect()
  if (rect.width < 40 || rect.height < 30) return
  const cs = getComputedStyle(el)
  const radius = parseFloat(cs.borderTopLeftRadius) || 26

  return { rect, radius, shadow: cs.boxShadow, ts: performance.now() }
}

const flight = { duration: 470, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' }

export function playCardExpand(threadEl, selected, paused, data) {
  if (!threadEl || paused || !motionAllowed()) return

  // Direct visits have no source card to expand from.
  if (!data && matchMedia('(min-width: 1000px)').matches) {
    threadEl.animate(
      [
        { opacity: 0, transform: 'translateY(10px)' },
        { opacity: 1, transform: 'none' },
      ],
      { duration: 260, fill: 'backwards', easing: 'cubic-bezier(.2,.7,.2,1)' },
    )
    return
  }
  const brief = threadEl.querySelector('.brief')
  const responses = threadEl.querySelector('.thread-responses')
  const heading = threadEl.closest('.sheet')?.querySelector(':scope > h1')
  const hero = selected ? responses : brief
  const side = selected ? brief : responses

  if (!data || performance.now() - data.ts > 850 || !hero) {
    if (hero) {
      hero.animate(
        [
          { opacity: 0, transform: 'translateY(14px) scale(0.988)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 360, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' },
      )
    }
    if (side) {
      side.animate(
        [
          { opacity: 0, transform: 'translateY(18px) scale(0.988)' },
          { opacity: 1, transform: 'translateY(0) scale(1)' },
        ],
        { duration: 380, delay: 55, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'backwards' },
      )
    }
    return
  }

  // Measure after the scroll reset and the split layout have committed.
  const target = hero.getBoundingClientRect()
  if (target.width < 40 || target.height < 30) {
    return
  }

  const targetRadius = parseFloat(getComputedStyle(hero).borderTopLeftRadius) || 29
  const dx = data.rect.left - target.left
  const dy = data.rect.top - target.top
  const s = data.rect.width / target.width
  const fromR = Math.min(data.radius / s, 54)

  // The panel owns its shadow throughout. Only its contents are clipped.

  hero.dataset.arriving = ''
  const flightAnimation = hero.animate(
    [
      {
        transformOrigin: 'top left',
        transform: `translate3d(${dx}px,${dy}px,0) scale(${s})`,
        height: data.rect.height / s + 'px',
        borderRadius: fromR + 'px',
        boxShadow: data.shadow,
      },
      {
        transformOrigin: 'top left',
        transform: 'translate3d(0,0,0) scale(1)',
        height: target.height + 'px',
        borderRadius: targetRadius + 'px',
        boxShadow: getComputedStyle(hero).boxShadow,
      },
    ],
    flight,
  )
  const settled = () => {
    if (hero.hasAttribute('data-arriving')) {
      delete hero.dataset.arriving
      threadEl.dispatchEvent(new Event('arrived'))
    }
  }
  flightAnimation.onfinish = flightAnimation.oncancel = settled

  // A split thread has two companion panels, each with sticky controls.
  for (const panel of threadEl.querySelectorAll(':scope > :is(.brief, .thread-responses)')) {
    if (panel === hero) continue
    panel.animate([{ opacity: 0 }, { opacity: 1 }], {
      duration: 300,
      delay: 160,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      fill: 'backwards',
    })
  }

  if (heading) {
    heading.animate(
      [
        { opacity: 0, transform: 'translateY(-8px)' },
        { opacity: 1, transform: 'translateY(0)' },
      ],
      {
        duration: 300,
        delay: 35,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      },
    )
  }
  return () => {
    flightAnimation.cancel()
    settled()
  }
}
