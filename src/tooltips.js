// Delegate to the document so lazy editors, portals and dialogs share one hint.
const tip = document.createElement('div')
tip.className = 'owq-tooltip'
tip.setAttribute('aria-hidden', 'true')
if ('showPopover' in tip) tip.popover = 'manual'
let anchor
let label
let pinned = false

function hide() {
  if (!anchor) return
  if (anchor.getAttribute('title') === '') anchor.title = label
  pinned = false
  anchor = null
  observer.disconnect()
  tip.remove()
}

function place() {
  const box = anchor.getBoundingClientRect()
  const { width, height } = tip.getBoundingClientRect()
  const x = Math.max(8, Math.min(innerWidth - width - 8, box.left + (box.width - width) / 2))
  const top = box.top - height - 9
  tip.style.left = x + 'px'
  tip.style.top = Math.max(8, Math.min(innerHeight - height - 8, top >= 8 ? top : box.bottom + 9)) + 'px'
}

const observer = new MutationObserver(() => {
  if (!anchor?.isConnected || !anchor.hasAttribute('title')) return hide()
  if (!anchor.title) return
  show(anchor)
})

function show(el) {
  hide()
  if (!(el instanceof HTMLElement) || !el.title) return
  anchor = el
  label = el.title
  // An empty title suppresses inherited native hints as well.
  el.title = ''
  tip.textContent = label
  const host = el.closest('dialog') || document.body
  host.append(tip)
  tip.showPopover?.()
  place()
  observer.observe(el, { attributes: true, attributeFilter: ['title'] })
  for (let node = el.parentElement; node; node = node.parentElement)
    observer.observe(node, { childList: true })
}

document.addEventListener(
  'pointerover',
  (event) => {
    if (event.pointerType !== 'mouse') return
    const el = event.target.closest('[title]')
    if (el !== anchor) show(el)
  },
  true,
)
// A hint can outlive its hover when the page moves under a still pointer: drop it on the next move.
document.addEventListener(
  'pointermove',
  (event) => {
    if (event.pointerType === 'mouse' && anchor && !pinned && !anchor.contains(event.target)) hide()
  },
  true,
)
document.addEventListener(
  'pointerout',
  (event) => {
    if (!pinned && anchor && !anchor.contains(event.relatedTarget)) hide()
  },
  true,
)
// A touch tap on an informational label should not open its surrounding card.
// Leave links and action buttons on their normal single-tap path.
let pendingTap
document.addEventListener(
  'pointerdown',
  (event) => {
    pendingTap = null
    const el = event.target.closest('[title]')
    if (
      event.pointerType !== 'mouse' &&
      event.isPrimary &&
      el &&
      !el.closest('a, button, input, textarea, select, summary, [contenteditable=true], [role=button]')
    ) {
      pendingTap = { el, closing: pinned && anchor === el }
    }
    hide()
  },
  true,
)
document.addEventListener(
  'pointercancel',
  () => {
    pendingTap = null
  },
  true,
)
document.addEventListener(
  'click',
  (event) => {
    const tap = pendingTap
    pendingTap = null
    if (!tap || !event.detail || !tap.el.contains(event.target)) return
    event.stopPropagation()
    if (!tap.closing) {
      show(tap.el)
      pinned = true
    }
  },
  true,
)
document.addEventListener(
  'scroll',
  () => {
    if (anchor) !pinned && anchor.matches(':hover') ? place() : hide()
  },
  true,
)
window.addEventListener('resize', hide)
window.addEventListener('blur', hide)
document.addEventListener('keydown', hide, true)
