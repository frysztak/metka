import { paraglideVitePlugin } from '@inlang/paraglide-js'
import tailwindcss from '@tailwindcss/vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import { paraglideOptions } from './paraglide.config.ts'

export default defineConfig({
  server: { port: 3000 },
  resolve: { tsconfigPaths: true },
  optimizeDeps: {
    // Pre-bundle the dependencies of all client code, not just of the first page visited. A
    // dependency discovered later is bundled separately, which briefly loads React twice and
    // breaks the page ("Invalid hook call") until Vite reloads it.
    entries: ['src/**/*.tsx', 'src/lib/**/*.ts', '!src/**/*.{test,d}.ts'],
    include: ['react/compiler-runtime'],
  },
  environments: {
    ssr: { build: { rolldownOptions: { external: [/^bun(:|$)/] } } },
  },
  plugins: [
    paraglideVitePlugin(paraglideOptions),
    tailwindcss(),
    tanstackStart({
      // Only the empty document is prerendered (dist/client/_shell.html); every route renders in
      // the browser. The same shell is precached by the service worker.
      spa: { enabled: true, prerender: { outputPath: '/_shell.html' } },
    }),
    // React Compiler through oxc's native port (oxc-transform-react), no Babel involved.
    react({ compiler: true }),
  ],
})
