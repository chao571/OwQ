import React, { useState } from 'react'
import { Cloud, Globe, Triangle } from 'lucide-react'
import { Git } from './common'
const paths = {
  百度网盘: 'M12 7C7-3-3 14 6 15c6 0 6-12 13-8 6 4 1 13-5 8L8 9M7 19h10',
  夸克网盘: 'M18 18a9 9 0 1 1 0.2-0.2M14 14l7 7',
  阿里云盘: 'M12 4a8 8 0 1 1-8 8M4 12a5 5 0 1 1 5 5M16 12a4 4 0 1 1-4-4',
  '123云盘': 'M2 9l3-2v10M8 9a2.5 2.5 0 1 1 5 1l-5 7h5M16 7h5l-4 5a3 3 0 1 1-1 5',
  蓝奏云: 'M7 19a5 5 0 1 1 0-10 6 6 0 0 1 12 1 4.5 4.5 0 0 1-1 9h-7l5-6H9',

  Google: 'M21 12h-9 M18.2 5.6a9 9 0 1 0 2.7 6.4',
  'Linux DO': 'M2 12a10 10 0 1 1 20 0 10 10 0 1 1-20 0M3 9h18M3 15h18',
  Gitee: 'M20 8V6Q20 3 17 3H7Q3 3 3 7V17Q3 21 7 21H17Q21 21 21 17V12H12V8H20',
  X: 'M3 3h5l13 18h-5zM3 21l7.5-9M14 10l6-7',
  哔哩哔哩: 'M6 3l4 4M18 3l-4 4M5 7h14q3 0 3 3v8q0 3-3 3H5q-3 0-3-3v-8q0-3 3-3M8 12v3m8-3v3',
  YouTube: 'M5 5h14q3 0 3 4v6q0 4-3 4H5q-3 0-3-4V9q0-4 3-4M10 9l5 3-5 3z',
  Figma:
    'M12 2h-3a3.4 3.4 0 0 0 0 6.8h6a3.4 3.4 0 1 0 0-6.8h-3v17a3.4 3.4 0 1 1-3.4-3.4H12M9 8.8a3.4 3.4 0 0 0 0 6.8M12 12.2a3.4 3.4 0 1 0 6.8 0 3.4 3.4 0 1 0-6.8 0',
}
export function RemoteImage(props) {
  return (
    <img
      {...props}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={(e) => {
        e.currentTarget.hidden = true
        props.onError?.(e)
      }}
    />
  )
}
export function PlatformIcon({ name, icon, kind }) {
  const [broken, set] = useState(false)
  if (name === 'GitHub') return <Git size={21} />
  if (name === 'Google Drive') return <Triangle size={21} />
  if (kind === 'drive' && !Object.hasOwn(paths, name)) return <Cloud size={21} />
  if (Object.hasOwn(paths, name))
    return (
      <svg
        width="21"
        height="21"
        viewBox="0 0 24 24"
        stroke="currentColor"
        fill="none"
        strokeWidth="2"
        strokeLinejoin="round"
        strokeLinecap="round"
        aria-hidden="true"
      >
        <path d={paths[name]} />
      </svg>
    )
  return icon && !broken ? (
    <RemoteImage src={icon} width="20" height="20" alt="" onError={() => set(true)} />
  ) : (
    <Globe size={20} />
  )
}
