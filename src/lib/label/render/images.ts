/** Decoded pictures of image elements, and creating elements from files. */
import { createElement } from '../document'
import { type ImageElement, type LabelDefinition, type LabelDocument, LIMITS } from '../schema'
import { getCanvasSize } from '../size'
import { MIN_ELEMENT_SIZE, roundMm } from '../geometry'

/** `null`: the picture is broken. */
const cache = new Map<string, ImageBitmap | null>()
const pending = new Map<string, Promise<void>>()
/** Decoded pictures are large; this covers a label being edited plus a page of thumbnails. */
const MAX_CACHED = 60
/** Pictures of labels that are being loaded or shown, with the number of their users. */
const retained = new Map<string, number>()

function getSources(document: LabelDocument): string[] {
  return document.elements.flatMap((element) =>
    element.type === 'image' && !element.hidden ? [element.src] : [],
  )
}

/** `undefined` while not loaded, `null` if it cannot be decoded. */
export function getLoadedImage(src: string): ImageBitmap | null | undefined {
  return cache.get(src)
}

async function decode(src: string): Promise<void> {
  let bitmap: ImageBitmap | null = null
  try {
    bitmap = await createImageBitmap(await (await fetch(src)).blob())
  } catch {
    // Remembered as broken; `getRenderIssues` reports it.
  }
  // Evicted bitmaps are left to the garbage collector, as another label may be drawing them.
  for (const oldest of cache.keys()) {
    if (cache.size < MAX_CACHED) break
    if (!retained.has(oldest)) cache.delete(oldest)
  }
  cache.set(src, bitmap)
}

/**
 * Keeps the decoded pictures of a document until the returned function is called. Hold on to them for
 * as long as the document is shown or drawn: otherwise loading other labels may drop them.
 */
export function retainImages(document: LabelDocument): () => void {
  const sources = new Set(getSources(document))
  for (const src of sources) retained.set(src, (retained.get(src) ?? 0) + 1)
  let isReleased = false
  return () => {
    if (isReleased) return
    isReleased = true
    // Nothing is dropped here, only when room is needed for the next picture.
    for (const src of sources) {
      const users = (retained.get(src) ?? 1) - 1
      if (users === 0) retained.delete(src)
      else retained.set(src, users)
    }
  }
}

export async function ensureImagesLoaded(document: LabelDocument): Promise<void> {
  const release = retainImages(document)
  try {
    await loadImages(document)
  } finally {
    release()
  }
}

async function loadImages(document: LabelDocument): Promise<void> {
  await Promise.all(
    getSources(document).map((src) => {
      const loaded = cache.get(src)
      if (loaded !== undefined) {
        // Most recently used last.
        cache.delete(src)
        cache.set(src, loaded)
        return undefined
      }
      let promise = pending.get(src)
      if (!promise) {
        promise = decode(src).finally(() => pending.delete(src))
        pending.set(src, promise)
      }
      return promise
    }),
  )
}

export function areImagesLoaded(document: LabelDocument): boolean {
  return getSources(document).every((src) => cache.has(src))
}

/** Enough for a 100 mm wide label at 300 dpi. */
const MAX_IMAGE_SIDE = 1200

async function loadFile(file: Blob): Promise<HTMLImageElement> {
  const url = URL.createObjectURL(file)
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    return image
  } finally {
    URL.revokeObjectURL(url)
  }
}

/**
 * Creates an image element from a picked, dropped or pasted file of any format the browser can show
 * (SVG included). The picture is scaled down if needed and embedded. Rejects if it is not an image.
 */
export async function imageElementFromFile(
  file: Blob,
  label: LabelDefinition,
): Promise<ImageElement> {
  const image = await loadFile(file)
  // An SVG without dimensions reports 0.
  const width = image.naturalWidth || MAX_IMAGE_SIDE
  const height = image.naturalHeight || MAX_IMAGE_SIDE
  let side = Math.min(MAX_IMAGE_SIDE, Math.max(width, height))
  let src = ''
  for (let attempt = 0; attempt < 4; attempt++, side *= 0.7) {
    const scale = side / Math.max(width, height)
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(width * scale))
    canvas.height = Math.max(1, Math.round(height * scale))
    const context = canvas.getContext('2d')
    if (!context) throw new Error('Canvas is not available')
    context.imageSmoothingQuality = 'high'
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    src = canvas.toDataURL('image/png')
    if (src.length <= LIMITS.imageDataUrlLength) break
    // Photographs: JPEG has no transparency, but those rarely need it.
    context.fillStyle = '#fff'
    context.fillRect(0, 0, canvas.width, canvas.height)
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    src = canvas.toDataURL('image/jpeg', 0.85)
    if (src.length <= LIMITS.imageDataUrlLength) break
  }
  const canvasSize = getCanvasSize(label)
  const fit = Math.min((canvasSize.width * 0.6) / width, (canvasSize.height * 0.6) / height)
  return createElement('image', {
    src,
    // A very long and thin picture must still be possible to grab.
    width: Math.max(MIN_ELEMENT_SIZE, roundMm(width * fit)),
    height: Math.max(MIN_ELEMENT_SIZE, roundMm(height * fit)),
  })
}
