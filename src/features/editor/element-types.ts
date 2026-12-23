import {
  BarcodeIcon,
  CalendarIcon,
  HashIcon,
  ImageIcon,
  type LucideIcon,
  QrCodeIcon,
  ShapesIcon,
  SlashIcon,
  StarIcon,
  TypeIcon,
} from 'lucide-react'
import type { ElementType } from '@/lib/label'
import type { ShortcutId } from './shortcuts'

export const elementIcons: Record<ElementType, LucideIcon> = {
  text: TypeIcon,
  barcode: BarcodeIcon,
  qr: QrCodeIcon,
  image: ImageIcon,
  shape: ShapesIcon,
  icon: StarIcon,
  date: CalendarIcon,
  serial: HashIcon,
  line: SlashIcon,
}

export const addShortcuts: Partial<Record<ElementType, ShortcutId>> = {
  text: 'add-text',
  barcode: 'add-barcode',
  qr: 'add-qr',
  image: 'add-image',
  shape: 'add-shape',
}
