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
import baloo2 from '@fontsource-variable/baloo-2/files/baloo-2-latin-wght-normal.woff2?url'
import baloo2Ext from '@fontsource-variable/baloo-2/files/baloo-2-latin-ext-wght-normal.woff2?url'
import cherryBombOne from '@fontsource/cherry-bomb-one/files/cherry-bomb-one-latin-400-normal.woff2?url'
import cherryBombOneExt from '@fontsource/cherry-bomb-one/files/cherry-bomb-one-latin-ext-400-normal.woff2?url'
import bangers from '@fontsource/bangers/files/bangers-latin-400-normal.woff2?url'
import bangersExt from '@fontsource/bangers/files/bangers-latin-ext-400-normal.woff2?url'
import amaticSc from '@fontsource/amatic-sc/files/amatic-sc-latin-400-normal.woff2?url'
import amaticScExt from '@fontsource/amatic-sc/files/amatic-sc-latin-ext-400-normal.woff2?url'
import pacifico from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url'
import pacificoExt from '@fontsource/pacifico/files/pacifico-latin-ext-400-normal.woff2?url'
import dancingScript from '@fontsource-variable/dancing-script/files/dancing-script-latin-wght-normal.woff2?url'
import dancingScriptExt from '@fontsource-variable/dancing-script/files/dancing-script-latin-ext-wght-normal.woff2?url'
import shrikhand from '@fontsource/shrikhand/files/shrikhand-latin-400-normal.woff2?url'
import shrikhandExt from '@fontsource/shrikhand/files/shrikhand-latin-ext-400-normal.woff2?url'
import abrilFatface from '@fontsource/abril-fatface/files/abril-fatface-latin-400-normal.woff2?url'
import abrilFatfaceExt from '@fontsource/abril-fatface/files/abril-fatface-latin-ext-400-normal.woff2?url'
import limelight from '@fontsource/limelight/files/limelight-latin-400-normal.woff2?url'
import limelightExt from '@fontsource/limelight/files/limelight-latin-ext-400-normal.woff2?url'
import sancreek from '@fontsource/sancreek/files/sancreek-latin-400-normal.woff2?url'
import sancreekExt from '@fontsource/sancreek/files/sancreek-latin-ext-400-normal.woff2?url'
import grenzeGotisch from '@fontsource-variable/grenze-gotisch/files/grenze-gotisch-latin-wght-normal.woff2?url'
import grenzeGotischExt from '@fontsource-variable/grenze-gotisch/files/grenze-gotisch-latin-ext-wght-normal.woff2?url'
import bigShouldersStencil from '@fontsource-variable/big-shoulders-stencil/files/big-shoulders-stencil-latin-wght-normal.woff2?url'
import bigShouldersStencilExt from '@fontsource-variable/big-shoulders-stencil/files/big-shoulders-stencil-latin-ext-wght-normal.woff2?url'
import cutiveMono from '@fontsource/cutive-mono/files/cutive-mono-latin-400-normal.woff2?url'
import cutiveMonoExt from '@fontsource/cutive-mono/files/cutive-mono-latin-ext-400-normal.woff2?url'
import pressStart2p from '@fontsource/press-start-2p/files/press-start-2p-latin-400-normal.woff2?url'
import pressStart2pExt from '@fontsource/press-start-2p/files/press-start-2p-latin-ext-400-normal.woff2?url'
import audiowide from '@fontsource/audiowide/files/audiowide-latin-400-normal.woff2?url'
import audiowideExt from '@fontsource/audiowide/files/audiowide-latin-ext-400-normal.woff2?url'
import bungeeShade from '@fontsource/bungee-shade/files/bungee-shade-latin-400-normal.woff2?url'
import bungeeShadeExt from '@fontsource/bungee-shade/files/bungee-shade-latin-ext-400-normal.woff2?url'
import nosifer from '@fontsource/nosifer/files/nosifer-latin-400-normal.woff2?url'
import nosiferExt from '@fontsource/nosifer/files/nosifer-latin-ext-400-normal.woff2?url'
import type { FontId } from '../schema'

/** The files of `src/styles/label-fonts.css`. Characters are looked up in this order. */
export const outlineFonts: Record<FontId, readonly string[]> = {
  geist: [geist, geistExt],
  'geist-mono': [mono, monoExt],
  'source-serif': [serif, serifExt],
  'roboto-condensed': [roboto, robotoExt],
  nunito: [nunito, nunitoExt],
  caveat: [caveat, caveatExt],
  'baloo-2': [baloo2, baloo2Ext],
  'cherry-bomb-one': [cherryBombOne, cherryBombOneExt],
  bangers: [bangers, bangersExt],
  'amatic-sc': [amaticSc, amaticScExt],
  pacifico: [pacifico, pacificoExt],
  'dancing-script': [dancingScript, dancingScriptExt],
  shrikhand: [shrikhand, shrikhandExt],
  'abril-fatface': [abrilFatface, abrilFatfaceExt],
  limelight: [limelight, limelightExt],
  sancreek: [sancreek, sancreekExt],
  'grenze-gotisch': [grenzeGotisch, grenzeGotischExt],
  'big-shoulders-stencil': [bigShouldersStencil, bigShouldersStencilExt],
  'cutive-mono': [cutiveMono, cutiveMonoExt],
  'press-start-2p': [pressStart2p, pressStart2pExt],
  audiowide: [audiowide, audiowideExt],
  'bungee-shade': [bungeeShade, bungeeShadeExt],
  nosifer: [nosifer, nosiferExt],
}
