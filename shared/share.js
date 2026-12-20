const hosts = {
  'pan.baidu.com': '百度网盘',
  'pan.quark.cn': '夸克网盘',
  'aliyundrive.com': '阿里云盘',
  'alipan.com': '阿里云盘',
  '123pan.com': '123云盘',
  '123pan.cn': '123云盘',
  '123684.com': '123云盘',
  '123865.com': '123云盘',
  '123912.com': '123云盘',
  '123592.com': '123云盘',
  '123pan.net': '123云盘',
  'lanzou.com': '蓝奏云',
  'lanzouy.com': '蓝奏云',
  'lanzoui.com': '蓝奏云',
  'drive.google.com': 'Google Drive',
  'docs.google.com': 'Google Drive',
  'dropbox.com': 'Dropbox',
  'cloud.189.cn': '天翼云盘',
  'weiyun.com': '微云',
  'pan.xunlei.com': '迅雷云盘',
}
export function drive(host) {
  if (/(^|\.)(lanzou[a-z]?|lan[a-z]ou[a-z]?|lanzn|lanzout)\.com$/.test(host)) return '蓝奏云'
  return Object.entries(hosts).find(([h]) => host === h || host.endsWith('.' + h))?.[1]
}
export function readShare(text) {
  const raw = /^https:\/\/[^\s<>"，。；、【】]+$/i.test(text)
    ? text
    : text.match(/https:\/\/[^\s<>"，。；、【】]+/i)?.[0].replace(/[.,;）)]+$/, '')
  if (!raw || raw.length > 2048) return
  try {
    const u = new URL(raw)
    if (!u.hostname.includes('.') || u.username || u.password || u.port || raw.includes('\\')) return
    const rest = text.replace(raw, '')
    const match = /(?:提取码|访问码|访问密码|口令|密码|passcode)\s*[:：]?\s*([a-z0-9_-]{1,80})/i
    const code = rest.match(match)?.[1] || u.searchParams.get('pwd') || ''
    const note = rest
      .replace(match, '')
      .replace(/(?:链接|地址)\s*[:：]?/g, '')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 160)
    return { url: u.href, note, access_code: code.slice(0, 80) }
  } catch {
    return
  }
}
export function driveShare(text) {
  if (
    text.length > 2300 ||
    text.includes(String.fromCharCode(96)) ||
    /~~~|\]\(|^\s*#|\n\s*\n/m.test(text) ||
    (text.match(/https?:\/\//gi) || []).length !== 1
  )
    return null
  const item = readShare(text)
  if (
    !item ||
    item.note.length >= 160 ||
    (!item.access_code && item.note && !/分享|链接|地址/.test(text))
  )
    return null
  return item && drive(new URL(item.url).hostname) && !item.note.includes('https://') ? item : null
}
