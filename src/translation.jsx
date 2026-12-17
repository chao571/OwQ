import React, { useState, useEffect } from 'react'
import { languages } from '../shared/locales.js'
import { Languages } from 'lucide-react'
import { fragments } from '../shared/translation.js'
import { api, useApp } from './common'
function locale(locale) {
  return locale?.split('-')[0]
}
async function detect(plain) {
  const detector = window.LanguageDetector
  if (detector && (await detector.availability()) === 'available') {
    const d = await detector.create()
    try {
      const [best] = await d.detect(plain)
      if (best?.confidence > 0.6) return locale(best.detectedLanguage)
    } finally {
      d.destroy?.()
    }
  }
}
export function Translation({ body, target, children }) {
  const { lang, t, home, notify } = useApp()
  const plain = fragments(body).plain
  const guess = /[ぁ-ヿ]/.test(plain)
    ? 'ja'
    : /[\u4e00-\u9fff]/.test(plain)
      ? 'zh'
      : /[가-힣]/.test(plain)
        ? 'ko'
        : /[а-я]/i.test(plain)
          ? 'ru'
          : /[¿¡ñ]|\b(?:hola|gracias|para|este|esta|español|buenos|quiero|ayuda|cómo|puedes|necesito)\b/i.test(
                plain,
              )
            ? 'es'
            : /[àâçèêëîïôùûœ]|\b(?:bonjour|merci|avec|vous|nous|pour|cette|monde|voici|comment|besoin|demande)\b/i.test(
                  plain,
                )
              ? 'fr'
              : /[a-z]{2}/i.test(plain)
                ? 'en'
                : null
  const [source, set] = useState(guess),
    [result, save] = useState(),
    [show, toggle] = useState(false),
    [busy, lock] = useState(false)
  useEffect(() => {
    let active = true
    set(guess)
    if (plain.trim())
      detect(plain)
        .then((value) => {
          if (active && value) set(value)
        })
        .catch(() => {})
    return () => {
      active = false
    }
  }, [plain])
  const text = result?.lang === lang && result.body === body && result.text
  async function translate() {
    if (text) return toggle(!show)
    lock(true)
    try {
      let value
      if (window.Translator) {
        const options = {
          sourceLanguage: source,
          targetLanguage: lang === 'zh' ? 'zh' : languages[lang].tag,
        }
        try {
          if ((await window.Translator.availability(options)) !== 'unavailable') {
            const tr = await window.Translator.create(options)
            try {
              const { slots, restore } = fragments(body),
                out = []
              for (const line of slots) out.push(await tr.translate(line))
              value = restore(out)
            } finally {
              tr.destroy?.()
            }
          }
        } catch {
          /* Unsupported language pair or a model download was cancelled. */
        }
      }
      if (!value) {
        if (!home.cloudTranslation)
          return notify(
            t('浏览器暂不支持该语言，站点未启用云翻译', 'Translation unavailable for this language'),
          )
        if (!home.me) return notify(t('请先登录再使用云翻译', 'Sign in for cloud translation'))
        value = (await api('translate', { target_key: target, lang })).translated
      }
      save({ lang, body, text: value })
      toggle(true)
    } catch (e) {
      notify(e.message)
    } finally {
      lock(false)
    }
  }
  return (
    <>
      {source && source !== locale(lang) && (
        <button className="translate-action" type="button" disabled={busy} onClick={translate}>
          <Languages size={15} />
          {busy
            ? t('翻译中…', 'Translating…')
            : show && text
              ? t('查看原文', 'Original')
              : t('翻译', 'Translate')}
        </button>
      )}
      {children(show && text ? text : body)}
    </>
  )
}
