/** Apart from `outline.ts`, because only Vite understands these imports. */
import caveat from '@fontsource-variable/caveat/files/caveat-latin-wght-normal.woff2?url'
import caveatExt from '@fontsource-variable/caveat/files/caveat-latin-ext-wght-normal.woff2?url'
import geist from '@fontsource-variable/geist/files/geist-latin-wght-normal.woff2?url'
import geistExt from '@fontsource-variable/geist/files/geist-latin-ext-wght-normal.woff2?url'
import mono from '@fontsource-variable/geist-mono/files/geist-mono-latin-wght-normal.woff2?url'
import monoExt from '@fontsource-variable/geist-mono/files/geist-mono-latin-ext-wght-normal.woff2?url'
import nunito from '@fontsource-variable/nunito/files/nunito-latin-wght-normal.woff2?url'
import nunitoExt from '@fontsource-variable/nunito/files/nunito-latin-ext-wght-normal.woff2?url'
import roboto from '@fontsource-variable/roboto-condensed/files/roboto-condensed-latin-wght-normal.woff2?url'
import robotoExt from '@fontsource-variable/roboto-condensed/files/roboto-condensed-latin-ext-wght-normal.woff2?url'
import serif from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-wght-normal.woff2?url'
import serifExt from '@fontsource-variable/source-serif-4/files/source-serif-4-latin-ext-wght-normal.woff2?url'
import type { FontId } from '../schema'

/** The files of `src/styles/label-fonts.css`. Characters are looked up in this order. */
export const outlineFonts: Record<FontId, readonly string[]> = {
  geist: [geist, geistExt],
  'geist-mono': [mono, monoExt],
  'source-serif': [serif, serifExt],
  'roboto-condensed': [roboto, robotoExt],
  nunito: [nunito, nunitoExt],
  caveat: [caveat, caveatExt],
}
