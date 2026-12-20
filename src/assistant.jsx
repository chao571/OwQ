import React from 'react'
import { AiLauncher } from './ai-fan'
import './assistant.css'

// The bottom-right corner holds the AI client button; it opens the fan stack upwards and downwards.
export function Assistant() {
  return (
    <aside className="owq-helper">
      <AiLauncher />
    </aside>
  )
}
