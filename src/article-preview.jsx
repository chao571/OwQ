import React, { useState, useEffect } from 'react'
import { PanelsTopLeft } from 'lucide-react'
import { useApp } from './common'
import { Markdown } from './text'
import { LinkCard, DraftPreview } from './link-card'
function Photo({ file }) {
  const [url, set] = useState()
  useEffect(() => {
    const src = URL.createObjectURL(file)
    set(src)
    return () => URL.revokeObjectURL(src)
  }, [file])
  return url ? <img src={url} alt={file.name} /> : null
}
export function ArticlePreview({
  value,
  title,
  links = [],
  files = [],
  models = [],
  local,
  expanded = false,
}) {
  const { t } = useApp()
  if (!title && !value.trim() && !files.length && !links.some((row) => row.url))
    return (
      <div className="preview-empty">
        <PanelsTopLeft size={32} />
        {t('输入正文后，排版效果会显示在这里', 'Start writing to preview')}
      </div>
    )
  return (
    <DraftPreview.Provider value={expanded ? 'expanded' : 'inline'}>
      <div className="preview-article">
        {title && <h2>{title}</h2>}
        {models.length > 0 && <small>{models.map((m) => '#' + m).join('  ')}</small>}
        <Markdown body={value} local={!!local} />
        {files.map((f, i) => (
          <Photo key={i} file={f} />
        ))}
        {links.map((row, i) => row.url && <LinkCard key={i} item={row} local={!!local} />)}
      </div>
    </DraftPreview.Provider>
  )
}
