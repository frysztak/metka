import type { EditorStore } from '../model/store'
import { getDocument, getShownDocument } from '../model/store'
import { getGridStep, type Insets, type View } from '../model/viewport'
import { getCanvasSize, type LabelDocument, type UnitSystem } from '@/lib/label'
import { retainImages } from '@/lib/label/render'
import { drawLabel } from './draw-label'
import { drawOverlay, type OverlayColors, readColors } from './draw-overlay'

export interface RendererElements {
  root: HTMLElement
  /** White label shape with its shadow, under the canvases. */
  paper: HTMLElement
  label: HTMLCanvasElement
  overlay: HTMLCanvasElement
}

export interface RendererOptions {
  units: UnitSystem
  locale: string
  dpi: number
  showRulers: boolean
  insets: Insets
}

const MONO_FONT_FACE = '10px "Geist Mono Variable"'

/** Draws the state of the editor once per frame, without React. */
export class CanvasRenderer {
  isTouch = false
  #options: RendererOptions
  #colors: OverlayColors
  #frame = 0
  #isDestroyed = false
  /** What the label canvas shows, to skip drawing it when only the overlay changed. */
  #drawn: { document: LabelDocument; view: View; key: string } | null = null
  /** Thumbnails elsewhere must not push out the pictures of this label. */
  #retained: { document: LabelDocument; release: () => void } | null = null
  readonly #store: EditorStore
  readonly #elements: RendererElements
  readonly #cleanups: (() => void)[] = []

  constructor(store: EditorStore, elements: RendererElements, options: RendererOptions) {
    this.#store = store
    this.#elements = elements
    this.#options = options
    this.#colors = readColors(elements.root)

    const resizeObserver = new ResizeObserver(() => this.#measure())
    resizeObserver.observe(elements.root)
    const themeObserver = new MutationObserver(() => {
      this.#colors = readColors(elements.root)
      this.requestDraw()
    })
    themeObserver.observe(document.documentElement, { attributeFilter: ['class'] })
    // Also fires when the zoom of the browser, and with it the pixel ratio, changes.
    window.addEventListener('resize', this.requestDraw)
    this.#cleanups.push(
      store.subscribe(this.requestDraw),
      () => resizeObserver.disconnect(),
      () => themeObserver.disconnect(),
      () => window.removeEventListener('resize', this.requestDraw),
    )
    // For the numbers on the rulers.
    void document.fonts.load(MONO_FONT_FACE).then(this.requestDraw, () => undefined)
  }

  destroy(): void {
    this.#isDestroyed = true
    cancelAnimationFrame(this.#frame)
    for (const cleanup of this.#cleanups) cleanup()
    this.#retained?.release()
  }

  setOptions(options: RendererOptions): void {
    this.#options = options
    this.#measure()
  }

  readonly requestDraw = (): void => {
    if (this.#frame !== 0 || this.#isDestroyed) return
    this.#frame = requestAnimationFrame(() => {
      this.#frame = 0
      this.#draw()
    })
  }

  #measure(): void {
    const { clientWidth: width, clientHeight: height } = this.#elements.root
    if (width === 0 || height === 0) return
    this.#store.setCanvasSize({ width, height }, this.#options.insets)
    // Right away: a canvas that is only stretched until the next frame would flicker.
    this.#draw()
  }

  #retainImages(document: LabelDocument): void {
    if (this.#retained?.document === document) return
    const previous = this.#retained
    this.#retained = { document, release: retainImages(document) }
    previous?.release()
  }

  #draw(): void {
    const state = this.#store.getState()
    this.#retainImages(getDocument(state))
    const { canvasSize, view, preview, resourceVersion } = state
    if (canvasSize.width === 0) return
    const shown = getShownDocument(state)
    const ratio = window.devicePixelRatio
    const { label, overlay } = this.#elements
    const width = Math.round(canvasSize.width * ratio)
    const height = Math.round(canvasSize.height * ratio)
    const { dpi } = this.#options

    const key = [width, height, ratio, dpi, preview, resourceVersion].join()
    const isDrawn =
      this.#drawn?.key === key && this.#drawn.document === shown && this.#drawn.view === view
    const context = label.getContext('2d')
    if (!isDrawn && context) {
      if (label.width !== width) label.width = width
      if (label.height !== height) label.height = height
      drawLabel(context, shown, { view, ratio, dpi, preview, resourceVersion })
      this.#placePaper(shown, view, ratio)
      this.#drawn = { document: shown, view, key }
    }

    const overlayContext = overlay.getContext('2d')
    if (!overlayContext) return
    if (overlay.width !== width) overlay.width = width
    if (overlay.height !== height) overlay.height = height
    overlayContext.setTransform(ratio, 0, 0, ratio, 0, 0)
    overlayContext.clearRect(0, 0, canvasSize.width, canvasSize.height)
    const { units, locale, showRulers } = this.#options
    drawOverlay(overlayContext, state, {
      colors: this.#colors,
      units,
      locale,
      showRulers,
      isTouch: this.isTouch,
    })
  }

  #placePaper({ label }: LabelDocument, view: View, ratio: number): void {
    const { paper, root } = this.#elements
    const { width, height } = getCanvasSize(label)
    const [x, y] = [Math.round(view.x * ratio) / ratio, Math.round(view.y * ratio) / ratio]
    paper.style.transform = `translate(${x}px, ${y}px)`
    paper.style.width = `${width * view.scale}px`
    paper.style.height = `${height * view.scale}px`
    const radius = Math.min(label.cornerRadius, width / 2, height / 2) * view.scale
    paper.style.borderRadius = label.shape === 'round' ? '50%' : `${radius}px`
    // Dots in the middle of their tiles, in line with the grid on the label.
    const step = getGridStep(view.scale) * view.scale
    root.style.backgroundSize = `${step}px ${step}px`
    root.style.backgroundPosition = `${x - step / 2}px ${y - step / 2}px`
  }
}
