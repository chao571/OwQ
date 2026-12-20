// Only approved provider/family pairs may add labels. Routing suffixes are not models.
const families = [
  ['ChatGPT', 'openai', /^GPT[- ](?:\d|Image)/i],
  ['Claude', 'anthropic', /^Claude (?:Opus|Sonnet|Haiku|Fable|Mythos) /],
  ['Gemini', 'google', /^(Gemini |Nano Banana )/],
  ['DeepSeek', 'deepseek', /^DeepSeek [VR]/],
  ['Qwen', 'qwen', /^Qwen(?:\d| Image)/],
  ['Kimi', 'moonshotai', /^Kimi K/],
  ['Grok', 'x-ai', /^Grok /],
  ['Llama', 'meta-llama', /^Llama \d/],
  ['Midjourney', 'midjourney', /^(Midjourney|Niji) /],
  ['Stable Diffusion', 'stability-ai', /^(Stable Diffusion|SDXL) /],
  ['FLUX', 'black-forest-labs', /^FLUX[. ]\d/],
  ['Sora', 'openai', /^Sora /],
  ['Veo', 'google', /^Veo /],
  ['NovelAI', 'novelai', /^NovelAI /],
  ['Seedance', 'bytedance', /^Seedance /],
]
export function recentModels(rows) {
  const names = {}
  for (const row of rows
    .filter((r) => Number.isFinite(r?.created))
    .sort((a, b) => b.created - a.created)) {
    if (typeof row.id !== 'string' || row.id.includes(':') || typeof row.name !== 'string') continue
    const provider = row.id.split('/')[0]
    const label = row.name
      .replace(/^[^:]+:\s*/, '')
      .trim()
      .replace(/ \(?\d{4}\)?$/, '')
    if (
      !/^[A-Za-z0-9][A-Za-z0-9 .+-]{1,39}$/.test(label) ||
      /guard|healthcare|cyber|moderation/i.test(label)
    )
      continue
    const family = families.find(([, id, re]) => id === provider && re.test(label))?.[0]
    if (!family) continue
    const list = (names[family] ??= [])
    if (list.length < 8 && !list.includes(label)) list.push(label)
  }
  return names
}
export async function fetchModels(request = fetch) {
  const rows = []
  // Keep at most one response body in memory on the Worker.
  for (const path of ['models', 'images/models', 'videos/models']) {
    const response = await request('https://openrouter.ai/api/v1/' + path, {
      signal: AbortSignal.timeout(12000),
      redirect: 'error',
    })
    if (!response.ok) throw Error('Model feed HTTP ' + response.status)
    const { data } = await response.json()
    if (!Array.isArray(data) || !data.length) throw Error('Empty model feed')
    for (const { id, name, created } of data) rows.push({ id, name, created })
  }
  const result = recentModels(rows)
  if (!result.ChatGPT || !result.Claude || !result.Gemini) throw Error('Incomplete model feed')
  return result
}
