import { defineConfig, loadEnv } from 'vite'
import { readFileSync } from 'node:fs'
import { check } from './config.mjs'

export default defineConfig(({ mode, command }) => {
  const env = loadEnv(mode, process.cwd(), 'VITE_')
  const issue = check(env.VITE_SUPABASE_URL, env.VITE_SUPABASE_PUBLISHABLE_KEY)
  if (command === 'build' && mode !== 'lan' && issue) throw Error(issue)
  return {
    build: { assetsInlineLimit: 0 },
    define: {
      'import.meta.env.VITE_SUPABASE_URL': JSON.stringify(issue ? '' : env.VITE_SUPABASE_URL),
      'import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY': JSON.stringify(
        issue ? '' : env.VITE_SUPABASE_PUBLISHABLE_KEY,
      ),
      __CONFIG_ERROR__: JSON.stringify(issue),
    },
    plugins: [
      {
        name: 'sanek-page-policy',
        apply: 'build',
        transformIndexHtml(html) {
          if (mode === 'lan') return html
          const origin = new URL(env.VITE_SUPABASE_URL).origin
          const policy = [
            "default-src 'none'",
            "base-uri 'none'",
            "manifest-src 'self'",
            "object-src 'none'",
            "frame-src 'none'",
            "form-action 'self'",
            "script-src 'self'",
            "script-src-attr 'none'",
            "style-src 'self'",
            "font-src 'self'",
            "img-src 'self' data: blob:",
            'media-src blob:',
            "worker-src 'self'",
            "connect-src 'self' " + origin + ' ' + origin.replace('https:', 'wss:'),
          ].join('; ')
          return html.replace(
            '<head>',
            '<head><meta http-equiv="Content-Security-Policy" content="' + policy + '">',
          )
        },
      },
      {
        name: 'license-notices',
        transformIndexHtml: {
          order: 'post',
          handler(html) {
            return html.replace('<title>', '<link rel="manifest" href="./sanek.webmanifest"><title>')
          },
        },
        apply: 'build',
        generateBundle(_, bundle) {
          for (const fileName of ['sanek.webmanifest', '192.png', '512.png'])
            this.emitFile({ type: 'asset', fileName, source: readFileSync(fileName) })
          const files = [
            './',
            './index.html',
            './sanek.webmanifest',
            './192.png',
            './512.png',
            ...Object.keys(bundle)
              .filter((x) => x.startsWith('assets/'))
              .map((x) => './' + x),
          ]
          this.emitFile({
            type: 'asset',
            fileName: 'sw.js',
            source: readFileSync('worker.js', 'utf8')
              .replace('FILES_HERE', JSON.stringify(files))
              .replace('VERSION_HERE', String(Date.now())),
          })

          const libs = ['@fontsource-variable/manrope', 'lucide', '@supabase/supabase-js']
          const source = libs
            .map((name) => name + '\n' + readFileSync('node_modules/' + name + '/LICENSE', 'utf8'))
            .join('\n\n')
          this.emitFile({ type: 'asset', fileName: 'licenses.txt', source })
        },
      },
    ],
  }
})
