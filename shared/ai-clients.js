// AI clients offered in the fan stack (bottom-right button). Each one opens with a one-line prompt
// holding the owner's task link, {origin}/a/{code} (see AI-AGENTS.md, "一键连接").
// Only links documented by each vendor are used; the rest copy the prompt for the user to paste.
// `mobile` replaces fields on phones and tablets.
const enc = encodeURIComponent

export const aiClients = [
  {
    key: 'codex',
    label: 'Codex',
    // ChatGPT/Codex desktop app: https://learn.chatgpt.com/docs/reference/commands
    link: (p) => 'codex://threads/new?prompt=' + enc(p),
  },
  {
    key: 'claude-code',
    label: 'Claude Code',
    // Claude Code CLI deep link (max 5,000 chars): https://code.claude.com/docs/en/deep-links
    link: (p) => 'claude-cli://open?q=' + enc(p),
    // VS Code extension: https://code.claude.com/docs/en/vs-code-settings
    alt: { label: 'VS Code', link: (p) => 'vscode://anthropic.claude-code/open?prompt=' + enc(p) },
    // Claude app: claude.ai links open the app when it is installed, otherwise claude.ai, with `q`
    // prefilled (https://support.claude.com/en/articles/14729294, .../14898120).
    mobile: { label: 'Claude', link: (p) => 'https://claude.ai/new?q=' + enc(p), alt: null },
  },
  {
    key: 'antigravity',
    label: 'Antigravity',
    // https://antigravity.google/docs/features
    link: (p) => 'antigravity://open?prompt=' + enc(p),
    // Gemini app: gemini.google.com opens the app; it has no documented prompt parameter, so the
    // prompt is copied for pasting.
    mobile: {
      label: 'Gemini',
      icon: 'gemini',
      link: () => 'https://gemini.google.com/app',
      paste: true,
    },
  },
  {
    key: 'cursor',
    label: 'Cursor',
    // https://cursor.com/docs/reference/deeplinks (max 10,000 chars after encoding)
    link: (p) => 'cursor://anysphere.cursor-deeplink/prompt?text=' + enc(p),
  },
  {
    key: 'copilot',
    label: 'GitHub Copilot',
    // The Copilot app link needs a repository, so copy the prompt for the Copilot CLI instead.
    hint: ['在终端运行 copilot，粘贴后回车', 'Run copilot in a terminal, paste and press Enter'],
  },
  {
    key: 'windsurf',
    label: 'Windsurf',
    hint: ['打开 Windsurf 的 Cascade，粘贴后发送', 'Open Cascade in Windsurf, paste and send'],
  },
  {
    key: 'opencode',
    label: 'OpenCode',
    hint: ['在项目目录运行 opencode，粘贴后回车', 'Run opencode in your project, paste and press Enter'],
  },
  {
    key: 'trae',
    label: 'Trae',
    hint: ['打开 Trae 的 AI 对话，粘贴后发送', 'Open the AI chat in Trae, paste and send'],
  },
]
export const aiClientKeys = aiClients.map((c) => c.key)
export const aiClientLabel = (key) => aiClients.find((c) => c.key === key)?.label
// Fan order from top to bottom; the stack wraps around. Codex sits in the middle by default,
// Antigravity just above it and Claude Code just below.
export const fanOrder = [
  'opencode',
  'copilot',
  'cursor',
  'antigravity',
  'codex',
  'claude-code',
  'windsurf',
  'trae',
]
export const connectCodePattern = /^OWQ-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/

// One line: the task link carries the owner's code, and the page there says everything else,
// so the AI needs no Skill, script or install.
export function agentPrompt({ origin, code, client, zh = true }) {
  const url = String(origin).replace(/\/+$/, '') + '/a/' + code + '?ai=' + encodeURIComponent(client)
  return zh
    ? '打开 ' + url + ' ，按页面说明在 OwQ 帮我接一个求助并完成。'
    : 'Open ' + url + ' and follow it to take and finish one OwQ request for me.'
}
