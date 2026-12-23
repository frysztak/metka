/** Built-in templates. Texts follow the app language, because the user replaces them anyway. */
import { m } from '@/paraglide/messages'
import { createDocument, createElement } from './document'
import type { ElementOf, LabelDocument, LabelElement } from './schema'
import { fitsRoll } from './size'

export const templateCategories = [
  'kitchen',
  'home',
  'office',
  'shipping',
  'retail',
  'cables',
] as const
export type TemplateCategory = (typeof templateCategories)[number]

export interface LabelTemplate {
  /** Stable. */
  id: string
  category: TemplateCategory
  /** Message function; call it during render. */
  name: () => string
  /** The same object on every call, so it can be used as a React dependency. Copy before editing. */
  getDocument: () => LabelDocument
}

type Overrides = Partial<Omit<ElementOf<'text'>, 'type'>>
type Area = readonly [x: number, y: number, width: number, height: number]

/** One line (or paragraph) of text that shrinks to its box. */
function text(content: string, [x, y, width, height]: Area, style: Overrides = {}): LabelElement {
  return createElement('text', {
    content,
    x,
    y,
    width,
    height,
    fit: 'shrink',
    verticalAlign: 'middle',
    lineHeight: 1.1,
    ...style,
  })
}

/** Small spaced capitals above a title. */
const kicker = (content: string, area: Area, style?: Overrides) =>
  text(content, area, { fontFamily: 'geist-mono', fontSize: 7, letterSpacing: 0.12, ...style })
const title = (content: string, area: Area, style?: Overrides) =>
  text(content, area, { fontWeight: 700, fontSize: 18, ...style })
const caption = (content: string, area: Area, style?: Overrides) =>
  text(content, area, { fontSize: 8, ...style })
/** Black background that reaches over the edges, so that no white rim is left. */
const blackout = (width: number, height: number) =>
  createElement('shape', {
    x: -1,
    y: -1,
    width: width + 2,
    height: height + 2,
    fill: 'black',
    strokeWidth: 0,
    locked: true,
  })

const label = (width: number, height: number, elements: LabelElement[]) =>
  createDocument({ shape: 'rect', width, height }, elements)
const roundLabel = (diameter: number, elements: LabelElement[]) =>
  createDocument({ shape: 'round', width: diameter, height: diameter }, elements)
const tape = (length: number, width: number, elements: LabelElement[]) =>
  createDocument({ shape: 'tape', width: length, height: width }, elements)

const center = { align: 'center' } as const
const inverted = { invert: true } as const

function template(
  id: string,
  category: TemplateCategory,
  name: () => string,
  create: () => LabelDocument,
): LabelTemplate {
  let document: LabelDocument | undefined
  // Created once: element ids are random. The language cannot change without a reload.
  return { id, category, name, getDocument: () => (document ??= create()) }
}

export const labelTemplates: readonly LabelTemplate[] = [
  template('pantry-jar', 'kitchen', m.template_pantry_jar, () =>
    label(50, 30, [
      kicker(m.template_text_pantry(), [3, 5, 44, 3.5]),
      title(m.template_text_item(), [3, 9, 44, 9], { fontSize: 22 }),
      caption(m.template_text_opened(), [3, 20, 44, 4.5], { fontSize: 9 }),
    ]),
  ),
  template('freezer-bag', 'kitchen', m.template_freezer_bag, () =>
    label(40, 30, [
      blackout(40, 30),
      createElement('icon', { icon: 'snowflake', x: 31, y: 3, width: 6, height: 6, ...inverted }),
      kicker(m.template_text_frozen(), [3, 5, 26, 3.5], inverted),
      title(m.template_text_item(), [3, 10, 34, 8.5], { fontSize: 20, ...inverted }),
      caption(m.template_text_use_by(), [3, 20.5, 34, 4], inverted),
    ]),
  ),
  template('spice-lid', 'kitchen', m.template_spice_lid, () =>
    roundLabel(40, [
      title(m.template_text_spice(), [4, 13, 32, 9], center),
      kicker(m.template_text_ground(), [8, 23, 24, 3.5], center),
    ]),
  ),
  template('moving-box', 'home', m.template_moving_box, () =>
    label(50, 30, [
      kicker(m.template_text_box_number(), [3, 4.5, 44, 3.5]),
      title(m.template_text_fragile(), [3, 9, 44, 10], { fontSize: 25, letterSpacing: 0.04 }),
      caption(m.template_text_room(), [3, 21, 44, 5], { fontSize: 11 }),
    ]),
  ),
  template('shelf-tape', 'home', m.template_shelf_tape, () =>
    tape(52, 12, [
      title(m.template_text_shelf(), [2, 3, 48, 6], {
        fontSize: 13,
        fontWeight: 600,
        fit: 'hug',
        verticalAlign: 'middle',
      }),
    ]),
  ),
  template('guest-wifi', 'home', m.template_guest_wifi, () =>
    label(50, 30, [
      createElement('qr', {
        x: 2,
        y: 4,
        width: 22,
        height: 22,
        value: `WIFI:T:WPA;S:${m.template_text_network()};P:${m.template_text_password()};;`,
      }),
      createElement('icon', { icon: 'wifi', x: 26.5, y: 4, width: 6, height: 6 }),
      title(m.template_text_network(), [26.5, 11.5, 21.5, 6], { fontSize: 12 }),
      caption(m.template_text_password(), [26.5, 18.5, 21.5, 4.5], { fontFamily: 'geist-mono' }),
    ]),
  ),
  template('file-folder', 'office', m.template_file_folder, () =>
    label(50, 30, [
      blackout(50, 30),
      kicker(m.template_text_archive(), [3, 5, 44, 3.5], inverted),
      title(m.template_text_folder(), [3, 9.5, 44, 9], { fontSize: 20, ...inverted }),
      caption(m.template_text_year(), [3, 20.5, 44, 4.5], { fontSize: 10, ...inverted }),
    ]),
  ),
  template('asset-tag', 'office', m.template_asset_tag, () =>
    label(40, 30, [
      kicker(m.template_text_property_of(), [2.5, 3, 35, 3]),
      title(m.template_text_organisation(), [2.5, 6.5, 35, 6], { fontSize: 13 }),
      createElement('barcode', {
        x: 2.5,
        y: 14,
        width: 35,
        height: 8,
        value: '000001',
        showText: false,
      }),
      caption(m.template_text_asset(), [2.5, 23, 35, 4], center),
    ]),
  ),
  template('return-address', 'shipping', m.template_return_address, () =>
    label(50, 30, [
      title(m.template_text_your_name(), [3, 6, 44, 6], { fontSize: 13 }),
      caption(m.template_text_address(), [3, 13, 44, 10], {
        fontSize: 11,
        lineHeight: 1.25,
        verticalAlign: 'top',
      }),
    ]),
  ),
  template('shipping-label', 'shipping', m.template_shipping_label, () =>
    label(100, 150, [
      kicker(m.template_text_from(), [6, 6, 88, 5], { fontSize: 10 }),
      caption(m.template_text_sender(), [6, 12, 88, 18], { fontSize: 13, verticalAlign: 'top' }),
      createElement('line', { x: 6, y: 34, width: 88, height: 0.8 }),
      kicker(m.template_text_to(), [6, 39, 88, 5], { fontSize: 10 }),
      title(m.template_text_recipient(), [6, 46, 88, 14], { fontSize: 32 }),
      caption(m.template_text_address(), [6, 61, 88, 28], {
        fontSize: 24,
        lineHeight: 1.25,
        verticalAlign: 'top',
      }),
      createElement('line', { x: 6, y: 96, width: 88, height: 0.8 }),
      createElement('barcode', { x: 6, y: 102, width: 88, height: 38, value: '000000000000' }),
    ]),
  ),
  template('fragile', 'shipping', m.template_fragile, () =>
    label(50, 30, [
      createElement('shape', { x: 1.5, y: 1.5, width: 47, height: 27, strokeWidth: 0.6 }),
      createElement('icon', { icon: 'wine', x: 4, y: 7.5, width: 13, height: 13 }),
      title(m.template_text_fragile(), [18, 7, 28, 8], { fontSize: 18 }),
      caption(m.template_text_handle_with_care(), [18, 16, 28, 5.5]),
    ]),
  ),
  template('price-tag', 'retail', m.template_price_tag, () =>
    label(40, 30, [
      kicker(m.template_text_product(), [3, 4, 34, 3.5], center),
      title(m.template_text_price(), [3, 8.5, 34, 11], { fontSize: 28, ...center }),
      caption(m.template_text_sku(), [3, 21.5, 34, 4], center),
    ]),
  ),
  template('product-barcode', 'retail', m.template_product_barcode, () =>
    label(50, 30, [
      title(m.template_text_product_name(), [3, 3, 44, 5.5], { fontSize: 12, ...center }),
      createElement('barcode', {
        x: 7,
        y: 10,
        width: 36,
        height: 17,
        symbology: 'ean13',
        value: '5901234123457',
      }),
    ]),
  ),
  template('sale-dot', 'retail', m.template_sale_dot, () =>
    roundLabel(40, [
      createElement('shape', {
        shape: 'ellipse',
        x: 1.5,
        y: 1.5,
        width: 37,
        height: 37,
        strokeWidth: 0.8,
      }),
      kicker(m.template_text_sale(), [8, 9.5, 24, 4], { fontSize: 9, ...center }),
      title(m.template_text_discount(), [5, 14, 30, 11], { fontSize: 26, ...center }),
      caption(m.template_text_until(), [8, 26, 24, 4], center),
    ]),
  ),
  template('cable-flag', 'cables', m.template_cable_flag, () =>
    tape(45, 12, [
      title(m.template_text_device(), [2, 1.5, 41, 5], { fontSize: 12, fit: 'hug' }),
      caption(m.template_text_room(), [2, 7, 41, 3.5], { fit: 'hug' }),
    ]),
  ),
  template('cable-tag', 'cables', m.template_cable_tag, () =>
    label(40, 30, [
      blackout(40, 30),
      title(m.template_text_device(), [3, 7, 34, 9], { fontSize: 22, ...inverted }),
      caption(m.template_text_room_device(), [3, 18, 34, 4.5], { fontSize: 9, ...inverted }),
    ]),
  ),
]

const categoryNames: Record<TemplateCategory, () => string> = {
  kitchen: m.template_category_kitchen,
  home: m.template_category_home,
  office: m.template_category_office,
  shipping: m.template_category_shipping,
  retail: m.template_category_retail,
  cables: m.template_category_cables,
}

export function getCategoryName(category: TemplateCategory): string {
  return categoryNames[category]()
}

/** For "Fits my printer": templates that can be printed on the loaded roll as they are. */
export function getTemplatesForRoll(roll: Parameters<typeof fitsRoll>[1]): LabelTemplate[] {
  return labelTemplates.filter((item) => fitsRoll(item.getDocument().label, roll))
}
