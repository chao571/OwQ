// Resolve the preference before first paint, including on public task links.
;(() => {
  const root = document.documentElement
  const system = matchMedia('(prefers-color-scheme: dark)')
  const bar = document.querySelector('meta[name="theme-color"]')
  function apply(choice) {
    const mode = ['light', 'dark'].includes(choice) ? choice : 'system'
    const dark = mode === 'system' ? system.matches : mode === 'dark'
    root.dataset.appearance = mode
    root.dataset.theme = dark ? 'dark' : 'light'
    root.style.colorScheme = root.dataset.theme
    bar.content = dark ? '#101115' : '#fcfbf7'
  }
  let saved
  try {
    saved = localStorage.getItem('owq-theme')
  } catch {}
  apply(saved)
  system.addEventListener('change', () => apply(root.dataset.appearance))
  window.addEventListener('storage', (e) => {
    if (e.key === 'owq-theme' || e.key === null) apply(e.newValue)
  })
  window.addEventListener('owq-appearance', (e) => {
    apply(e.detail)
    try {
      localStorage.setItem('owq-theme', root.dataset.appearance)
    } catch {}
  })
})()
