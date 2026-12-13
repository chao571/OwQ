import React from 'react'
import { Pause, Play } from 'lucide-react'
import { useApp } from './common'

const examples = [
  ['帮我画一张旅行海报', 'Design a travel poster'],
  ['一起做个小游戏？', 'Build a little game?'],
  ['想修复一张老照片', 'Restore an old photo'],
  ['给播客配一段开场曲', 'Compose a podcast intro'],
]

export function Bubbles({ suggest }) {
  const { t, home, go } = useApp()
  return (
    <div className="bubbles">
      {examples.map(([zh, en], i) => {
        const post = home.bubbles?.[i]
        const title = post?.title || t(zh, en)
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
      title={paused ? t('继续动效', 'Play animations') : t('暂停动效', 'Pause animations')}
    >
      <Icon size={15} fill="currentColor" />
    </button>
  )
}
