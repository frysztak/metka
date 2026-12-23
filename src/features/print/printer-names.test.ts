import { afterAll, expect, test } from 'bun:test'
import { getLocale, overwriteGetLocale } from '@/paraglide/runtime'
import { getPrinterName } from './printer-names'

const original = getLocale
afterAll(() => overwriteGetLocale(original))

const auto = { nameIsAuto: true, driverId: 'virtual', transport: 'virtual' } as const

test('automatic names follow the language, typed ones do not', () => {
  overwriteGetLocale(() => 'pl')
  expect(getPrinterName({ ...auto, name: 'Virtual printer' })).toBe('Drukarka wirtualna')
  expect(getPrinterName({ ...auto, name: 'Virtual printer 2' })).toBe('Drukarka wirtualna 2')
  expect(
    getPrinterName({ ...auto, transport: 'system', driverId: null, name: 'System printer' }),
  ).toBe('Drukarka systemowa')
  expect(getPrinterName({ ...auto, nameIsAuto: false, name: 'Virtual printer' })).toBe(
    'Virtual printer',
  )
  const bluetooth = { ...auto, transport: 'bluetooth' } as const
  expect(
    getPrinterName({ ...bluetooth, driverId: 'generic-escpos', name: 'ESC/POS printer 3' }),
  ).toBe('Drukarka ESC/POS 3')
  expect(getPrinterName({ ...bluetooth, driverId: 'phomemo-m220', name: 'Phomemo M220 2' })).toBe(
    'Phomemo M220 2',
  )
  overwriteGetLocale(() => 'en')
  expect(getPrinterName({ ...auto, name: 'Drukarka wirtualna' })).toBe('Virtual printer')
})
