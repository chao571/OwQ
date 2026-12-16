import { build } from 'vite'
await build()
process.env.DEMO = '1'
await import('./web.js')
