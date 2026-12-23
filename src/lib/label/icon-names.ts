/**
 * What icons are called, in both languages: people search in either, whatever the app is set to. Kept
 * here rather than in the messages because each entry is also a list of search words.
 */
import { getLocale } from '@/paraglide/runtime'
import type { IconId } from './icons'

interface IconText {
  en: string
  pl: string
  /** Further words to find it by, in both languages. */
  words: string
}

const texts: Record<IconId, IconText> = {
  star: { en: 'Star', pl: 'Gwiazda', words: 'favourite rating ulubione ocena' },
  heart: { en: 'Heart', pl: 'Serce', words: 'love favourite health miłość ulubione zdrowie' },
  check: { en: 'Check mark', pl: 'Znak wyboru', words: 'done ok yes tick gotowe ok tak ptaszek' },
  x: { en: 'Cross out', pl: 'Krzyżyk', words: 'no close delete wrong nie zamknij usuń źle' },
  'triangle-alert': {
    en: 'Warning',
    pl: 'Ostrzeżenie',
    words: 'danger caution attention triangle uwaga niebezpieczeństwo trójkąt',
  },
  'octagon-alert': {
    en: 'Stop warning',
    pl: 'Ostrzeżenie stop',
    words: 'danger caution attention uwaga niebezpieczeństwo zatrzymaj',
  },
  info: { en: 'Information', pl: 'Informacja', words: 'help note pomoc notatka' },
  ban: { en: 'Forbidden', pl: 'Zakaz', words: 'no prohibited not allowed nie wolno zabronione' },
  recycle: {
    en: 'Recycling',
    pl: 'Recykling',
    words: 'reuse waste sorting segregacja odpady śmieci',
  },
  'trash-2': {
    en: 'Trash bin',
    pl: 'Kosz na śmieci',
    words: 'rubbish garbage waste delete odpady usuń',
  },
  'arrow-up': { en: 'Arrow up', pl: 'Strzałka w górę', words: 'this side up tą stroną do góry' },
  'arrow-down': { en: 'Arrow down', pl: 'Strzałka w dół', words: '' },
  'arrow-left': { en: 'Arrow left', pl: 'Strzałka w lewo', words: '' },
  'arrow-right': { en: 'Arrow right', pl: 'Strzałka w prawo', words: '' },
  key: { en: 'Key', pl: 'Klucz', words: 'access dostęp' },
  lock: { en: 'Padlock', pl: 'Kłódka', words: 'locked private secure zamknięte prywatne' },
  shield: {
    en: 'Shield',
    pl: 'Tarcza',
    words: 'protection security warranty ochrona bezpieczeństwo gwarancja',
  },
  clock: { en: 'Clock', pl: 'Zegar', words: 'time hour czas godzina' },
  'alarm-clock': { en: 'Alarm clock', pl: 'Budzik', words: 'time reminder czas przypomnienie' },
  calendar: { en: 'Calendar', pl: 'Kalendarz', words: 'date day data dzień termin' },
  tag: { en: 'Tag', pl: 'Metka', words: 'label price etykieta cena zawieszka' },
  percent: {
    en: 'Percent',
    pl: 'Procent',
    words: 'sale discount promotion promocja rabat zniżka wyprzedaż',
  },
  'dollar-sign': { en: 'Dollar', pl: 'Dolar', words: 'money price currency pieniądze cena waluta' },
  euro: { en: 'Euro', pl: 'Euro', words: 'money price currency pieniądze cena waluta' },
  gift: { en: 'Gift', pl: 'Prezent', words: 'present birthday podarunek urodziny' },
  utensils: {
    en: 'Cutlery',
    pl: 'Sztućce',
    words: 'fork knife food meal restaurant widelec nóż jedzenie posiłek restauracja',
  },
  'chef-hat': { en: "Chef's hat", pl: 'Czapka kucharska', words: 'cook cooking kucharz gotowanie' },
  'cooking-pot': { en: 'Cooking pot', pl: 'Garnek', words: 'cook food gotowanie jedzenie' },
  refrigerator: { en: 'Fridge', pl: 'Lodówka', words: 'refrigerator cold food chłodne jedzenie' },
  snowflake: {
    en: 'Snowflake',
    pl: 'Śnieżynka',
    words: 'frozen freezer cold winter płatek śniegu mrożone zamrażarka zimno zima',
  },
  flame: {
    en: 'Flame',
    pl: 'Płomień',
    words: 'fire hot spicy flammable ogień gorące ostre łatwopalne',
  },
  thermometer: { en: 'Thermometer', pl: 'Termometr', words: 'temperature temperatura' },
  coffee: { en: 'Coffee', pl: 'Kawa', words: 'cup tea hot drink filiżanka herbata gorący napój' },
  'cup-soda': {
    en: 'Soft drink',
    pl: 'Napój',
    words: 'soda cola juice cup straw sok kubek słomka gazowany',
  },
  wine: { en: 'Wine', pl: 'Wino', words: 'glass alcohol kieliszek alkohol' },
  milk: { en: 'Milk', pl: 'Mleko', words: 'dairy bottle nabiał butelka' },
  egg: { en: 'Egg', pl: 'Jajko', words: 'eggs jaja' },
  fish: { en: 'Fish', pl: 'Ryba', words: 'seafood owoce morza ryby' },
  beef: { en: 'Meat', pl: 'Mięso', words: 'beef steak wołowina stek' },
  apple: { en: 'Apple', pl: 'Jabłko', words: 'fruit owoc owoce' },
  carrot: { en: 'Carrot', pl: 'Marchewka', words: 'vegetable vegetables warzywo warzywa' },
  salad: {
    en: 'Salad',
    pl: 'Sałatka',
    words: 'vegetables vegetarian healthy warzywa wegetariańskie zdrowe',
  },
  soup: { en: 'Soup', pl: 'Zupa', words: 'bowl hot meal miska obiad' },
  wheat: {
    en: 'Wheat',
    pl: 'Pszenica',
    words: 'gluten grain flour cereal bread zboże mąka kłos chleb',
  },
  nut: { en: 'Nut', pl: 'Orzech', words: 'nuts allergy orzechy alergia' },
  cookie: { en: 'Cookie', pl: 'Ciastko', words: 'biscuit sweets herbatnik słodycze' },
  'ice-cream-cone': {
    en: 'Ice cream',
    pl: 'Lody',
    words: 'dessert sweets frozen deser słodycze mrożone',
  },
  'milk-off': {
    en: 'Dairy-free',
    pl: 'Bez mleka',
    words: 'lactose free no milk allergy bez laktozy nabiału alergia',
  },
  'wheat-off': {
    en: 'Gluten-free',
    pl: 'Bez glutenu',
    words: 'no wheat allergy bez pszenicy alergia',
  },
  'nut-off': { en: 'Nut-free', pl: 'Bez orzechów', words: 'no nuts allergy alergia' },
  house: { en: 'House', pl: 'Dom', words: 'home building address budynek adres' },
  'door-open': { en: 'Door', pl: 'Drzwi', words: 'room entrance exit pokój wejście wyjście' },
  bed: { en: 'Bed', pl: 'Łóżko', words: 'bedroom sleep sypialnia sen' },
  bath: { en: 'Bath', pl: 'Wanna', words: 'bathroom łazienka kąpiel' },
  sofa: { en: 'Sofa', pl: 'Kanapa', words: 'couch living room furniture salon meble' },
  'washing-machine': { en: 'Washing machine', pl: 'Pralka', words: 'laundry pranie' },
  lightbulb: { en: 'Light bulb', pl: 'Żarówka', words: 'lamp idea light lampa pomysł światło' },
  droplet: { en: 'Drop', pl: 'Kropla', words: 'water liquid woda płyn' },
  wrench: { en: 'Spanner', pl: 'Klucz płaski', words: 'wrench tool repair narzędzie naprawa' },
  hammer: { en: 'Hammer', pl: 'Młotek', words: 'tool narzędzie' },
  screwdriver: { en: 'Screwdriver', pl: 'Śrubokręt', words: 'tool narzędzie wkrętak' },
  scissors: { en: 'Scissors', pl: 'Nożyczki', words: 'cut cięcie' },
  ruler: { en: 'Ruler', pl: 'Linijka', words: 'measure size miara rozmiar' },
  paintbrush: { en: 'Paintbrush', pl: 'Pędzel', words: 'paint art farba malowanie sztuka' },
  folder: { en: 'Folder', pl: 'Folder', words: 'files documents teczka pliki dokumenty' },
  'file-text': { en: 'Document', pl: 'Dokument', words: 'file paper text plik papier tekst' },
  archive: { en: 'Archive box', pl: 'Archiwum', words: 'storage documents pudło dokumenty' },
  book: { en: 'Book', pl: 'Książka', words: 'read library czytanie biblioteka' },
  'book-open': {
    en: 'Open book',
    pl: 'Otwarta książka',
    words: 'read manual school czytanie instrukcja szkoła',
  },
  umbrella: { en: 'Umbrella', pl: 'Parasol', words: 'keep dry rain chronić przed wilgocią deszcz' },
  shirt: { en: 'Shirt', pl: 'Koszulka', words: 'clothes t-shirt ubrania odzież' },
  zap: {
    en: 'Lightning bolt',
    pl: 'Błyskawica',
    words: 'electricity power voltage energy prąd elektryczność napięcie energia',
  },
  plug: { en: 'Plug', pl: 'Wtyczka', words: 'electricity power prąd zasilanie' },
  cable: { en: 'Cable', pl: 'Kabel', words: 'wire cord przewód' },
  battery: { en: 'Battery', pl: 'Bateria', words: 'power charge akumulator zasilanie' },
  wifi: {
    en: 'Wi-Fi',
    pl: 'Wi-Fi',
    words: 'wireless internet network bezprzewodowy internet sieć',
  },
  router: { en: 'Router', pl: 'Router', words: 'internet network internet sieć' },
  usb: { en: 'USB', pl: 'USB', words: 'cable port kabel złącze' },
  bluetooth: { en: 'Bluetooth', pl: 'Bluetooth', words: 'wireless bezprzewodowy' },
  network: { en: 'Network', pl: 'Sieć', words: 'connection połączenie' },
  server: { en: 'Server', pl: 'Serwer', words: 'computer rack komputer' },
  'hard-drive': {
    en: 'Hard drive',
    pl: 'Dysk',
    words: 'disk storage backup kopia zapasowa pamięć',
  },
  monitor: { en: 'Monitor', pl: 'Monitor', words: 'screen display computer ekran komputer' },
  laptop: { en: 'Laptop', pl: 'Laptop', words: 'computer notebook komputer' },
  smartphone: { en: 'Mobile phone', pl: 'Smartfon', words: 'smartphone cell telefon komórka' },
  printer: { en: 'Printer', pl: 'Drukarka', words: 'print druk' },
  tv: { en: 'Television', pl: 'Telewizor', words: 'tv screen telewizja ekran' },
  headphones: { en: 'Headphones', pl: 'Słuchawki', words: 'audio music muzyka' },
  camera: { en: 'Camera', pl: 'Aparat', words: 'photo picture zdjęcie fotografia' },
  'gamepad-2': {
    en: 'Game controller',
    pl: 'Kontroler do gier',
    words: 'gamepad console games play pad konsola gry zabawa',
  },
  package: { en: 'Parcel', pl: 'Paczka', words: 'package box delivery przesyłka pudełko dostawa' },
  'package-open': {
    en: 'Open parcel',
    pl: 'Otwarta paczka',
    words: 'package box unpack przesyłka pudełko rozpakować',
  },
  box: { en: 'Box', pl: 'Pudełko', words: 'cube package sześcian karton' },
  boxes: { en: 'Boxes', pl: 'Pudełka', words: 'stock warehouse storage kartony magazyn zapas' },
  truck: { en: 'Lorry', pl: 'Ciężarówka', words: 'truck delivery transport dostawa transport' },
  plane: { en: 'Plane', pl: 'Samolot', words: 'airplane air mail travel lotnicza podróż' },
  'map-pin': {
    en: 'Location pin',
    pl: 'Pinezka na mapie',
    words: 'map place address mapa miejsce adres lokalizacja',
  },
  mail: { en: 'Envelope', pl: 'Koperta', words: 'mail letter email poczta list' },
  phone: { en: 'Phone', pl: 'Telefon', words: 'call contact zadzwoń kontakt' },
  globe: {
    en: 'Globe',
    pl: 'Kula ziemska',
    words: 'world internet international website świat internet strona',
  },
  'shopping-cart': {
    en: 'Shopping trolley',
    pl: 'Wózek na zakupy',
    words: 'cart shop sklep koszyk',
  },
  'shopping-bag': { en: 'Shopping bag', pl: 'Torba na zakupy', words: 'shop sklep' },
  car: { en: 'Car', pl: 'Samochód', words: 'vehicle auto auto pojazd' },
  bike: { en: 'Bicycle', pl: 'Rower', words: 'bike cycling kolarstwo' },
  fuel: { en: 'Fuel', pl: 'Paliwo', words: 'petrol gas station benzyna stacja' },
  user: { en: 'Person', pl: 'Osoba', words: 'user name użytkownik imię' },
  users: {
    en: 'People',
    pl: 'Ludzie',
    words: 'users group family team osoby grupa rodzina zespół',
  },
  baby: { en: 'Baby', pl: 'Niemowlę', words: 'child kid dziecko' },
  footprints: { en: 'Footprints', pl: 'Ślady stóp', words: 'steps feet kroki stopy' },
  pill: { en: 'Pill', pl: 'Tabletka', words: 'medicine drug pharmacy lek lekarstwo apteka' },
  syringe: {
    en: 'Syringe',
    pl: 'Strzykawka',
    words: 'injection vaccine medicine zastrzyk szczepionka',
  },
  cross: {
    en: 'Medical cross',
    pl: 'Krzyż medyczny',
    words: 'first aid health pharmacy pierwsza pomoc apteczka zdrowie',
  },
  dumbbell: { en: 'Dumbbell', pl: 'Hantel', words: 'gym sport fitness siłownia' },
  music: { en: 'Music', pl: 'Muzyka', words: 'note sound nuta dźwięk' },
  dog: { en: 'Dog', pl: 'Pies', words: 'pet animal zwierzę' },
  cat: { en: 'Cat', pl: 'Kot', words: 'pet animal zwierzę' },
  'paw-print': { en: 'Paw print', pl: 'Łapa', words: 'pet animal dog cat zwierzę pies kot' },
  leaf: { en: 'Leaf', pl: 'Liść', words: 'plant eco vegan roślina ekologiczne wegańskie' },
  sprout: { en: 'Seedling', pl: 'Sadzonka', words: 'sprout plant garden roślina ogród kiełek' },
  'flower-2': { en: 'Flower', pl: 'Kwiat', words: 'plant garden roślina ogród' },
  'tree-pine': {
    en: 'Conifer',
    pl: 'Choinka',
    words: 'tree forest christmas pine drzewo las święta sosna',
  },
  sun: { en: 'Sun', pl: 'Słońce', words: 'summer weather day light lato pogoda dzień' },
  moon: { en: 'Moon', pl: 'Księżyc', words: 'night noc' },
  cloud: { en: 'Cloud', pl: 'Chmura', words: 'weather pogoda' },
}

const isKnown = (id: string): id is IconId => Object.hasOwn(texts, id)

/** `null` for an icon that this version does not have. Call it during render. */
export function getIconName(id: string): string | null {
  return isKnown(id) ? texts[id][getLocale()] : null
}

/** Everything an icon can be found by. */
export function getIconSearchText(id: IconId): string {
  const { en, pl, words } = texts[id]
  return `${en} ${pl} ${words} ${id.replaceAll('-', ' ')}`
}
