import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
export default defineConfig({
  plugins: [react()],
  // Scale authored sizes without changing viewport units, breakpoints or JS coordinates.
  css: {
    postcss: {
      plugins: [
        {
          postcssPlugin: 'owq-desktop-size',
          Once(root) {
            if (!/[/\\]src[/\\][^/\\]+\.css$/.test(root.source.input.file || '')) return
            root.walkDecls((decl) => {
              if (decl.prop === 'font-size' && decl.parent.selector === ':root') return
              // The fan uses a fixed 64px step for both drag and placement.
              if (decl.parent.selector?.startsWith('.ai-fan-item')) return
              if (
                ['top', 'min-height'].includes(decl.prop) &&
                decl.parent.selector?.includes('[data-follow')
              )
                return
              decl.value = decl.value.replace(/url\([^)]*\)|(\d*\.?\d+)px\b/g, (value, n) =>
                Number(n) > 1 ? Number((n / 14).toFixed(7)) + 'rem' : value,
              )
            })
          },
        },
      ],
    },
  },
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: { groups: [{ name: 'goopui', test: /[\\/]node_modules[\\/]@goopui[\\/]/ }] },
      },
    },
  },
})
