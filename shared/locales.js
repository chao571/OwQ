export const languages = {
  zh: { name: '简体中文', tag: 'zh-CN', editor: 'zh_CN' },
  'zh-TW': { name: '繁體中文', tag: 'zh-TW', editor: 'zh_TW' },
  en: { name: 'English', tag: 'en', editor: 'en_US' },
  ja: { name: '日本語', tag: 'ja', editor: 'ja_JP' },
  ko: { name: '한국어', tag: 'ko', editor: 'ko_KR' },
  es: { name: 'Español', tag: 'es', editor: 'es_ES' },
  fr: { name: 'Français', tag: 'fr', editor: 'fr_FR' },
}
export function matchLanguage(value) {
  try {
    const { language, script, region } = new Intl.Locale(value.replaceAll('_', '-'))
    if (language === 'zh')
      return script === 'Hant' || (!script && ['HK', 'TW', 'MO'].includes(region)) ? 'zh-TW' : 'zh'
    return Object.hasOwn(languages, language) ? language : null
  } catch {
    return null
  }
}
export function systemLanguage(browser) {
  for (const value of [...(browser.languages || []), browser.language]) {
    const key = matchLanguage(value)
    if (key) return key
  }
  return 'en'
}
