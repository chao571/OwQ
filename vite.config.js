import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [
    react(),
    {
      name: 'owq-editor-assets',
      generateBundle() {
        for (const file of [
          'js/lute/lute.min.js',
          'js/i18n/zh_CN.js',
          'js/i18n/en_US.js',
          'css/content-theme/light.css',
        ]) {
          const path = 'dist/' + file
          this.emitFile({
            type: 'asset',
            fileName: 'vditor/' + path,
            source: readFileSync('node_modules/vditor/' + path),
          })
        }
      },
    },
  ],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'goopui', test: /[\\/]node_modules[\\/]@goopui[\\/]/ }] },
      },
    },
  },
})
