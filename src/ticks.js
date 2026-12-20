// Unlock audio from the opening click. A wheel event alone cannot start Web Audio on Safari.
let audio
export function enableTicks() {
  try {
    audio ??= new (window.AudioContext || window.webkitAudioContext)()
    if (audio.state !== 'running') audio.resume().catch(() => {})
  } catch {
    /* Audio may be disabled. */
  }
}
// A short mechanical impact with two rapidly damped resonances. Reuse
// the waveform so fast scrolling keeps the same timbre and attack.
let clickBuffer
export function tick() {
  if (!audio || audio.state === 'closed') return
  if (!clickBuffer) {
    const rate = audio.sampleRate
    clickBuffer = audio.createBuffer(1, Math.ceil(rate * 0.024), rate)
    const samples = clickBuffer.getChannelData(0)
    let previous = 0
    for (let i = 0; i < samples.length; i++) {
      const t = i / rate
      const phase = t * 2 * Math.PI
      const noise = Math.random() - 0.5
      const impact = (noise - previous) * Math.exp(-t / 0.0011)
      previous = noise
      samples[i] =
        Math.min(1, t / 0.00018) *
        (0.13 * impact +
          0.095 * Math.sin(phase * 1530) * Math.exp(-t / 0.0036) +
          0.055 * Math.sin(phase * 3290) * Math.exp(-t / 0.0018))
    }
  }
  const source = audio.createBufferSource()
  source.buffer = clickBuffer
  source.connect(audio.destination)
  source.start()
}
