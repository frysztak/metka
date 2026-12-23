import type { CompilerOptions } from '@inlang/paraglide-js'

/** Shared by the Vite plugin and `bun run i18n`, so both generate the same runtime. */
export const paraglideOptions = {
  project: './project.inlang',
  outdir: './src/paraglide',
  // Fixed on purpose. By default dev, build and the CLI each write a different layout into `outdir`,
  // so running a build or the tests would break a dev server that is already running.
  outputStructure: 'locale-modules',
  strategy: ['cookie', 'preferredLanguage', 'baseLocale'],
} satisfies CompilerOptions
