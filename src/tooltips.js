// Delegate to the document so lazy editors, portals and dialogs share one hint.
const tip = document.createElement('div')
tip.className = 'owq-tooltip'
tip.setAttribute('aria-hidden', 'true')
if ('showPopover' in tip) tip.popover = 'manual'
let anchor
let label

function hide() {
  if (!anchor) return
  if (anchor.getAttribute('title') === '') anchor.title = label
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
document.addEventListener(
  'pointerout',
  (event) => {
    if (anchor && !anchor.contains(event.relatedTarget)) hide()
  },
  true,
)
document.addEventListener('pointerdown', hide, true)
document.addEventListener(
  'scroll',
  () => {
    if (anchor) anchor.matches(':hover') ? place() : hide()
  },
  true,
)
window.addEventListener('resize', hide)
window.addEventListener('blur', hide)
document.addEventListener('keydown', hide, true)
