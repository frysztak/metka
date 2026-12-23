/** Icons for labels: a curated part of Lucide (ISC licence), stored in documents by id. */
import {
  AlarmClock,
  Apple,
  Archive,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Baby,
  Ban,
  Bath,
  Battery,
  Bed,
  Beef,
  Bike,
  Bluetooth,
  Book,
  BookOpen,
  Box,
  Boxes,
  Cable,
  Calendar,
  Camera,
  Car,
  Carrot,
  Cat,
  Check,
  ChefHat,
  Clock,
  Cloud,
  Coffee,
  Cookie,
  CookingPot,
  Cross,
  CupSoda,
  Dog,
  DollarSign,
  DoorOpen,
  Droplet,
  Dumbbell,
  Egg,
  Euro,
  FileText,
  Fish,
  Flame,
  Flower2,
  Folder,
  Footprints,
  Fuel,
  Gamepad2,
  Gift,
  Globe,
  Hammer,
  HardDrive,
  Headphones,
  Heart,
  House,
  IceCreamCone,
  Info,
  Key,
  Laptop,
  Leaf,
  Lightbulb,
  Lock,
  Mail,
  MapPin,
  Milk,
  MilkOff,
  Monitor,
  Moon,
  Music,
  Network,
  Nut,
  NutOff,
  OctagonAlert,
  Package,
  PackageOpen,
  Paintbrush,
  PawPrint,
  Percent,
  Phone,
  Pill,
  Plane,
  Plug,
  Printer,
  Recycle,
  Refrigerator,
  Router,
  Ruler,
  Salad,
  Scissors,
  Screwdriver,
  Server,
  Shield,
  Shirt,
  ShoppingBag,
  ShoppingCart,
  Smartphone,
  Snowflake,
  Sofa,
  Soup,
  Sprout,
  Star,
  Sun,
  Syringe,
  Tag,
  Thermometer,
  Trash2,
  TreePine,
  TriangleAlert,
  Truck,
  Tv,
  Umbrella,
  Usb,
  User,
  Users,
  Utensils,
  WashingMachine,
  Wheat,
  WheatOff,
  Wifi,
  Wine,
  Wrench,
  X,
  Zap,
} from 'lucide'

type IconNode = typeof Star

export const iconGroups = [
  'symbols',
  'kitchen',
  'home',
  'tech',
  'shipping',
  'people',
  'nature',
] as const
export type IconGroup = (typeof iconGroups)[number]

/** Ids are Lucide's names (kebab case), so https://lucide.dev shows them. Never rename one. */
const nodes = {
  symbols: {
    star: Star,
    heart: Heart,
    check: Check,
    x: X,
    'triangle-alert': TriangleAlert,
    'octagon-alert': OctagonAlert,
    info: Info,
    ban: Ban,
    recycle: Recycle,
    'trash-2': Trash2,
    'arrow-up': ArrowUp,
    'arrow-down': ArrowDown,
    'arrow-left': ArrowLeft,
    'arrow-right': ArrowRight,
    key: Key,
    lock: Lock,
    shield: Shield,
    clock: Clock,
    'alarm-clock': AlarmClock,
    calendar: Calendar,
    tag: Tag,
    percent: Percent,
    'dollar-sign': DollarSign,
    euro: Euro,
    gift: Gift,
  },
  kitchen: {
    utensils: Utensils,
    'chef-hat': ChefHat,
    'cooking-pot': CookingPot,
    refrigerator: Refrigerator,
    snowflake: Snowflake,
    flame: Flame,
    thermometer: Thermometer,
    coffee: Coffee,
    'cup-soda': CupSoda,
    wine: Wine,
    milk: Milk,
    egg: Egg,
    fish: Fish,
    beef: Beef,
    apple: Apple,
    carrot: Carrot,
    salad: Salad,
    soup: Soup,
    wheat: Wheat,
    nut: Nut,
    cookie: Cookie,
    'ice-cream-cone': IceCreamCone,
    'milk-off': MilkOff,
    'wheat-off': WheatOff,
    'nut-off': NutOff,
  },
  home: {
    house: House,
    'door-open': DoorOpen,
    bed: Bed,
    bath: Bath,
    sofa: Sofa,
    'washing-machine': WashingMachine,
    lightbulb: Lightbulb,
    droplet: Droplet,
    wrench: Wrench,
    hammer: Hammer,
    screwdriver: Screwdriver,
    scissors: Scissors,
    ruler: Ruler,
    paintbrush: Paintbrush,
    folder: Folder,
    'file-text': FileText,
    archive: Archive,
    book: Book,
    'book-open': BookOpen,
    umbrella: Umbrella,
    shirt: Shirt,
  },
  tech: {
    zap: Zap,
    plug: Plug,
    cable: Cable,
    battery: Battery,
    wifi: Wifi,
    router: Router,
    usb: Usb,
    bluetooth: Bluetooth,
    network: Network,
    server: Server,
    'hard-drive': HardDrive,
    monitor: Monitor,
    laptop: Laptop,
    smartphone: Smartphone,
    printer: Printer,
    tv: Tv,
    headphones: Headphones,
    camera: Camera,
    'gamepad-2': Gamepad2,
  },
  shipping: {
    package: Package,
    'package-open': PackageOpen,
    box: Box,
    boxes: Boxes,
    truck: Truck,
    plane: Plane,
    'map-pin': MapPin,
    mail: Mail,
    phone: Phone,
    globe: Globe,
    'shopping-cart': ShoppingCart,
    'shopping-bag': ShoppingBag,
    car: Car,
    bike: Bike,
    fuel: Fuel,
  },
  people: {
    user: User,
    users: Users,
    baby: Baby,
    footprints: Footprints,
    cross: Cross,
    pill: Pill,
    syringe: Syringe,
    dumbbell: Dumbbell,
    music: Music,
  },
  nature: {
    dog: Dog,
    cat: Cat,
    'paw-print': PawPrint,
    leaf: Leaf,
    sprout: Sprout,
    'flower-2': Flower2,
    'tree-pine': TreePine,
    sun: Sun,
    moon: Moon,
    cloud: Cloud,
  },
} satisfies Record<IconGroup, Record<string, IconNode>>

type KeyOf<T> = T extends unknown ? keyof T : never
export type IconId = KeyOf<(typeof nodes)[IconGroup]> & string

export interface LabelIcon {
  id: IconId
  group: IconGroup
}

export const iconCatalogue: readonly LabelIcon[] = iconGroups.flatMap((group) =>
  // The keys are exactly the ids, which `Object.keys` does not tell.
  (Object.keys(nodes[group]) as IconId[]).map((id) => ({ id, group })),
)

/** Side of the square grid the paths are drawn on. */
export const ICON_GRID = 24

const byId = new Map<string, IconNode>(iconGroups.flatMap((group) => Object.entries(nodes[group])))
const cache = new Map<string, readonly string[]>()

/** SVG path data to be stroked with round caps and joins, or `null` for an unknown id. */
export function getIconPaths(id: string): readonly string[] | null {
  const node = byId.get(id)
  if (!node) return null
  let paths = cache.get(id)
  if (!paths) {
    paths = node.map(([tag, attributes]) => toPath(tag, attributes))
    cache.set(id, paths)
  }
  return paths
}

function toPath(tag: string, attributes: Record<string, string | number | undefined>): string {
  const number = (name: string) => Number(attributes[name] ?? 0)
  switch (tag) {
    case 'path':
      return String(attributes.d)
    case 'line':
      return `M${number('x1')} ${number('y1')}L${number('x2')} ${number('y2')}`
    case 'polyline':
      return `M${String(attributes.points)}`
    case 'circle': {
      const r = number('r')
      const arc = (dx: number) => `a${r} ${r} 0 1 0 ${dx} 0`
      return `M${number('cx') - r} ${number('cy')}${arc(2 * r)}${arc(-2 * r)}z`
    }
    case 'rect': {
      const [w, h] = [number('width'), number('height')]
      const r = Math.min(number('rx') || number('ry'), w / 2, h / 2)
      const corner = (dx: number, dy: number) => `a${r} ${r} 0 0 1 ${dx} ${dy}`
      return (
        `M${number('x') + r} ${number('y')}h${w - 2 * r}${corner(r, r)}v${h - 2 * r}${corner(-r, r)}` +
        `h${2 * r - w}${corner(-r, -r)}v${2 * r - h}${corner(r, -r)}z`
      )
    }
    default:
      throw new Error(`Unsupported icon node <${tag}>`)
  }
}
