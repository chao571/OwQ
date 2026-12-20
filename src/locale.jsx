import React, { useState, useEffect } from 'react'
import { Globe, ChevronDown } from 'lucide-react'
import { languages, systemLanguage } from '../shared/locales.js'
import messages from './messages.json'
export function translateLabel(lang, zh, en = zh) {
  if (lang === 'zh' || !zh) return zh || en
  if (lang === 'en') return en
  const value = messages[zh.trim()]?.[lang]
  return value ? zh.replace(zh.trim(), () => value) : en
}
export function useLanguage(preferences, route) {
  const key = 'owq-language'
  const [choice, choose] = useState(() =>
    preferences[key] === 'auto' || Object.hasOwn(languages, preferences[key])
      ? preferences[key]
      : route || 'auto',
  )
  const [system, set] = useState(() => systemLanguage(navigator))
  useEffect(() => {
    const update = () => set(systemLanguage(navigator))
    window.addEventListener('languagechange', update)
    update()
    return () => window.removeEventListener('languagechange', update)
  }, [])
  const lang = choice === 'auto' ? system : choice
  const t = (zh, en) => translateLabel(lang, zh, en)
  t.locale = languages[lang].tag
  const picker = (
    <label className="language-picker">
      <Globe size={15} />
      <span aria-hidden="true">{languages[lang].name}</span>
      <ChevronDown size={13} />
      <select
        aria-label={t('界面语言', 'Language')}
        value={choice}
        onChange={(e) => {
          const next = e.target.value
          choose(next)
          try {
            preferences[key] = next
          } catch {}
        }}
      >
        <option value="auto">
          {t('跟随系统', 'System')} · {languages[system].name}
        </option>
        {Object.entries(languages).map(([k, l]) => (
          <option key={k} value={k} lang={l.tag}>
            {l.name}
          </option>
        ))}
      </select>
    </label>
  )
  return { lang, t, picker }
}
