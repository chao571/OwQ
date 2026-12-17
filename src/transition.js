let pending = null
let failsafe = null

function motionAllowed() {
  if (typeof window === 'undefined') return false
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return false
  const shell = document.querySelector('.shell')
  return !shell || shell.dataset.motion !== 'paused'
}

export function clearCardBridge() {
  clearTimeout(failsafe)
  failsafe = null
  if (pending?.bridge) {
    const node = pending.bridge
    node.getAnimations().forEach((a) => a.cancel())
    node.remove()
  }
  pending = null
}

export function captureCard(el) {
  clearCardBridge()
  if (!el || !motionAllowed()) return
  const rect = el.getBoundingClientRect()
  if (rect.width < 40 || rect.height < 30) return
  const cs = getComputedStyle(el)
  const radius = parseFloat(cs.borderTopLeftRadius) || 26

  const bridge = document.createElement('div')
  bridge.className = 'card-expand-bridge'
  bridge.setAttribute('aria-hidden', 'true')
  Object.assign(bridge.style, {
    position: 'fixed',
    left: rect.left + 'px',
    top: rect.top + 'px',
    width: rect.width + 'px',
    height: rect.height + 'px',
    borderRadius: radius + 'px',
    backgroundColor: cs.backgroundColor,
    backgroundImage: cs.backgroundImage,
    boxShadow: cs.boxShadow,
    border: cs.border,
    pointerEvents: 'none',
    zIndex: '60',
    margin: '0',
    willChange: 'transform, opacity, border-radius',
    transformOrigin: 'center center',
  })
  document.body.appendChild(bridge)

  bridge.animate(
    [
      { transform: 'scale(1)', opacity: 0.96 },
      { transform: 'scale(1.018)', opacity: 0.98 },
    ],
    { duration: 150, easing: 'cubic-bezier(0.22, 1, 0.36, 1)', fill: 'forwards' },
  )

  pending = { rect, radius, bridge, ts: performance.now() }
  failsafe = setTimeout(() => {
    if (!pending?.bridge) return
    const node = pending.bridge
    pending = null
    const fade = node.animate([{ opacity: 0.9 }, { opacity: 0 }], {
      duration: 180,
      easing: 'ease-out',
      fill: 'forwards',
    })
    fade.onfinish = () => node.remove()
  }, 850)
}

export function playCardExpand(threadEl, selected, paused) {
  const data = pending
  clearTimeout(failsafe)
  failsafe = null
  pending = null

  if (!threadEl) {
    data?.bridge?.remove()
    return
  }
  if (paused || !motionAllowed()) {
    data?.bridge?.remove()
    return
  }

  const brief = threadEl.querySelector('.brief')
  const responses = threadEl.querySelector('.thread-responses')
  const heading = threadEl.closest('.sheet')?.querySelector(':scope > h1')
  const hero = selected ? responses : brief
  const side = selected ? brief : responses

  if (!data || performance.now() - data.ts > 850 || !hero) {
    data?.bridge?.remove()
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

  const target = hero.getBoundingClientRect()
  if (target.width < 40 || target.height < 30) {
    data.bridge?.remove()
    return
  }

  const targetRadius = parseFloat(getComputedStyle(hero).borderTopLeftRadius) || 29
  const dx = data.rect.left - target.left
  const dy = data.rect.top - target.top
  const s = Math.max(0.44, Math.min(1.08, data.rect.width / target.width))
  const scaledH = target.height * s
  const clipBottom = Math.max(0, (scaledH - data.rect.height) / s)
  const fromR = Math.min(data.radius / s, 54)

  // Isotropic scale + clip-path keeps typography crisp with zero aspect-ratio stretching.
  hero.animate(
    [
      {
        transformOrigin: 'top left',
        transform: `translate(${dx}px, ${dy}px) scale(${s})`,
        clipPath: `inset(0px 0px ${clipBottom}px 0px round ${fromR}px)`,
        opacity: 0.9,
      },
      {
        transformOrigin: 'top left',
        transform: 'translate(0px, 0px) scale(1)',
        clipPath: `inset(0px 0px 0px 0px round ${targetRadius}px)`,
        opacity: 1,
      },
    ],
    {
      duration: 470,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
    },
  )

  if (data.bridge) {
    const node = data.bridge
    node.getAnimations().forEach((a) => a.cancel())
    const bdx = target.left - data.rect.left
    const bdy = target.top - data.rect.top
    const bsx = target.width / Math.max(1, data.rect.width)
    const bsy = Math.min(target.height, window.innerHeight * 0.85) / Math.max(1, data.rect.height)
    const anim = node.animate(
      [
        {
          transformOrigin: 'top left',
          transform: 'translate(0px, 0px) scale(1, 1)',
          opacity: 0.92,
          borderRadius: data.radius + 'px',
        },
        {
          transformOrigin: 'top left',
          transform: `translate(${bdx}px, ${bdy}px) scale(${bsx}, ${bsy})`,
          opacity: 0,
          borderRadius: targetRadius + 'px',
        },
      ],
      {
        duration: 280,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      },
    )
    anim.onfinish = () => node.remove()
    anim.oncancel = () => node.remove()
  }

  if (side) {
    side.animate(
      [
        { opacity: 0, transform: 'translateY(24px) scale(0.982)' },
        { opacity: 1, transform: 'translateY(0) scale(1)' },
      ],
      {
        duration: 440,
        delay: 90,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'backwards',
      },
    )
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
}
