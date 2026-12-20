// The ready event already reconciles missed changes when a tab comes back.
export function visibleStream(path, subscribe) {
  let stream, dispose
  function stop() {
    stream?.close()
    dispose?.()
    stream = dispose = null
  }
  function sync() {
    if (document.hidden) return stop()
    if (stream) return
    stream = new EventSource(path)
    dispose = subscribe(stream)
  }
  document.addEventListener('visibilitychange', sync)
  window.addEventListener('pagehide', stop)
  window.addEventListener('pageshow', sync)
  sync()
  return () => {
    document.removeEventListener('visibilitychange', sync)
    window.removeEventListener('pagehide', stop)
    window.removeEventListener('pageshow', sync)
    stop()
  }
}
