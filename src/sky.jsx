import React from 'react'
import { useApp } from './common'
import {
  Camera,
  CodeXml,
  Languages,
  Music2,
  Palette,
  Telescope,
  Pause,
  Play,
  Lightbulb,
} from 'lucide-react'

// The examples are local writing prompts. They have no authors or activity counts.
const examples = [
  [Palette, '帮我画一张旅行海报', 'Design a travel poster'],
  [CodeXml, '一起做个小游戏？', 'Build a little game?'],
  [Music2, '给播客配一段开场曲', 'Compose a podcast intro'],
  [Languages, '帮我翻译一篇短文', 'Translate a short story'],
  [Camera, '想修复一张老照片', 'Restore an old photo'],
  [Telescope, '求一份观星攻略', 'Plan a stargazing trip'],
]
const topics = [
  /设计|画|图|插画|美术|art\b|design|illustrat|poster/i,
  /代码|软件|游戏|网站|开发|code|app|game|web|python/i,
  /音|曲|播客|music|audio|podcast/i,
  /翻译|语言|短文|traduc|translat|writ/i,
  /摄|照片|视频|photo|video/i,
  /星|宇宙|旅行|travel|space/i,
]
export function Sky({ suggest }) {
  const { t, home, go } = useApp()
  return (
    <div className="sky">
      <div className="gleams" aria-hidden="true">
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
        <i />
      </div>
      {examples.map(([Illustration, zh, en], i) => {
        const post = home.bubbles?.[i]
        const title = post?.title || t(zh, en)
        const Icon = post
          ? examples[topics.findIndex((re) => re.test(title))]?.[0] || Lightbulb
          : Illustration
        const hint = post ? t('查看公开需求', 'Open request') : t('使用示例', 'Use example')
        return (
          <button
            className={'float-slot slot-' + i}
            key={post?.id || 'sample-' + i}
            onClick={() => (post ? go('post/' + post.id) : suggest(title))}
            title={hint + ' · ' + title}
            aria-label={hint + ' · ' + title}
          >
            <span className="question">
              <Icon size={21} aria-hidden="true" />
              <span>{title}</span>
            </span>
          </button>
        )
      })}
    </div>
  )
}
export function Motion() {
  const { t } = useApp()
  const [paused, pause] = React.useState(() => {
    try {
      return localStorage.getItem('owq-motion') === 'paused'
    } catch {
      return false
    }
  })
  function toggle() {
    pause(!paused)
    try {
      localStorage.setItem('owq-motion', paused ? 'playing' : 'paused')
    } catch {
      /* Session only */
    }
  }
  const Icon = paused ? Play : Pause
  return (
    <button
      className="motion"
      aria-pressed={paused}
      onClick={toggle}
      title={paused ? t('继续漂浮', 'Play animation') : t('暂停漂浮', 'Pause animation')}
    >
      <Icon size={15} fill="currentColor" />
    </button>
  )
}

export function Flight() {
  return (
    <svg className="flight" viewBox="0 0 254 100" fill="none" aria-hidden="true">
      <path
        d="M2 74c46 26 120 13 131-19 8-25-34-20-25 1 8 21 55 15 96-19"
        stroke="#82aaf1"
        strokeDasharray="5 7"
        strokeLinecap="round"
      />
      <g stroke="#5084dc" strokeWidth="2.4" strokeLinejoin="round">
        <path d="M192 28l55-18-19 51-14-17-8 6-1-14Z" fill="#f6fcff" />
        <path d="M205 36l42-26-33 34-8 6Z" fill="#94cfff" />
        <path d="M214 44l33-34-19 51Z" fill="#c3e6ff" />
      </g>
    </svg>
  )
}
