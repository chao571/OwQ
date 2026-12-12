import React from 'react'
import { Paperclip, X } from 'lucide-react'
import { useApp } from './common'

export function useFiles(files, setFiles) {
  const { t, notify } = useApp()
  return (added) => {
    const next = [...files, ...added]
    if (next.length > 8 || next.some((f) => !f.size) || next.reduce((n, f) => n + f.size, 0) > 2097152)
      return notify(t('最多 8 个非空文件，合计不超过 2 MiB', 'Up to 8 non-empty files, 2 MiB combined'))
    setFiles(next)
  }
}

export function Files({ files, setFiles }) {
  const { t } = useApp()
  return files.map((file, i) => (
    <button
      type="button"
      key={i}
      onClick={() => setFiles(files.filter((_, j) => j !== i))}
      title={t('移除附件', 'Remove attachment') + ' · ' + file.name}
    >
      <Paperclip size={14} />
      <span>{file.name}</span>
      <X size={14} />
    </button>
  ))
}
