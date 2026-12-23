/** Renders favicon and PWA icons into `public/`. Needs `rsvg-convert` (librsvg) on the PATH. */
import { $ } from 'bun'
import { join } from 'node:path'

const publicDir = join(import.meta.dir, '../public')

// The mark from docs/design/Home.dc.html.
const mark = (ink: string, paper: string) =>
  `<g transform="rotate(-14 16 16)"><path fill="${paper}" fill-rule="evenodd" d="M12.6 9.5H24a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H12.6a2 2 0 0 1-1.5-.7l-4-4.5a2 2 0 0 1 0-2.6l4-4.5a2 2 0 0 1 1.5-.7zM11.5 14.6a1.4 1.4 0 1 0 0 2.8 1.4 1.4 0 0 0 0-2.8z"/><path fill="none" stroke="${ink}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" d="M15.3 19.6v-3.4a1.6 1.6 0 0 1 3.2 0v3.4m0-3.4a1.6 1.6 0 0 1 3.2 0v3.4"/></g>`
const svg = (body: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">${body}</svg>\n`

const rounded = svg(
  `<rect width="32" height="32" rx="8" fill="#18181b"/>${mark('#18181b', '#ffffff')}`,
)
// Full bleed; the mark already sits inside the central 80% that a maskable icon guarantees.
const square = svg(`<rect width="32" height="32" fill="#18181b"/>${mark('#18181b', '#ffffff')}`)

async function png(source: string, size: number, name: string) {
  const file = join(publicDir, name)
  await $`rsvg-convert --width ${size} --height ${size} --output ${file} < ${Buffer.from(source)}`
}

await Bun.write(join(publicDir, 'favicon.svg'), rounded)
await png(rounded, 192, 'icon-192.png')
await png(rounded, 512, 'icon-512.png')
await png(square, 512, 'icon-maskable-512.png')
await png(square, 180, 'apple-touch-icon.png')
