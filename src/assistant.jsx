import React from 'react'
import { Cushion } from './cushion'
import { FaceButton } from './face'
import { useApp } from './common'
import './assistant.css'

export function Assistant({ homePage, navigate }) {
  const { t } = useApp()
  const links = [
    ['recent', t('许愿', 'Wishes')],
    ['explore', t('探索', 'Explore')],
    ['gallery', t('成果展厅', 'Showcase')],
    ['mine', t('我的协作', 'Workspace')],
  ]
  return (
    <aside className="owq-helper">
      <FaceButton className="helper-face" shared={homePage} />
      <nav popover="auto" id="owq-tip" aria-label={t('快捷导航', 'Quick navigation')}>
        {links.map(([path, text], i) => (
          <button
            key={path}
            style={{ '--i': 3 - i }}
            onClick={(e) => {
              e.currentTarget.parentElement.hidePopover()
              navigate(path)
            }}
          >
            <Cushion name={path} />
            {text}
          </button>
        ))}
      </nav>
    </aside>
  )
}
