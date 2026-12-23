/**
 * Finds the labels in a backup without parsing it. A backup with many pictures can be larger than
 * the longest string of a browser (512 MiB in Chrome), so `JSON.parse` on the whole file is no
 * option. This only follows strings and brackets; errors show when the parts are parsed.
 */
import { DocumentError } from './migrate'

/** In bytes, `end` is exclusive. */
export interface ByteRange {
  start: number
  end: number
}

export interface ScannedFile {
  /** Pieces of the file that together are the same file with an empty list of labels. */
  head: Blob[]
  /** One range for each entry of the top-level property `labels`, without the commas. */
  labels: ByteRange[]
}

const QUOTE = 0x22
const COMMA = 0x2c
const COLON = 0x3a
const BACKSLASH = 0x5c
const OPEN = new Set([0x5b, 0x7b])
const CLOSE = new Set([0x5d, 0x7d])
const OPEN_ARRAY = 0x5b
const OPEN_OBJECT = 0x7b
const BYTE_ORDER_MARK = [0xef, 0xbb, 0xbf]
const LABELS_KEY = '"labels"'

const invalid = () => new DocumentError('invalid', 'Not a Metka file')
const isSpace = (byte: number) => byte === 0x20 || byte === 0x0a || byte === 0x0d || byte === 0x09

/** @throws {DocumentError} if the file cannot be a JSON object. */
export async function scanBackup(file: Blob): Promise<ScannedFile> {
  const labels: ByteRange[] = []
  /** Inside the brackets of the list of labels. */
  let list: ByteRange | undefined
  let isInList = false
  let entryStart = 0
  let isEntryEmpty = true

  let depth = 0
  let isInString = false
  let isEscaped = false
  /** The text since the last `{` or `,` of the top level. Only as long as it may be `LABELS_KEY`. */
  let key = ''
  let isInKey = false

  /** Offset of the chunk in the file. */
  let offset = 0

  const endEntry = (end: number) => {
    if (isEntryEmpty) throw invalid()
    labels.push({ start: entryStart, end })
  }

  const scanChunk = (chunk: Uint8Array) => {
    let nextBackslash = -1
    const findBackslash = (from: number) => {
      if (nextBackslash < from) {
        const found = chunk.indexOf(BACKSLASH, from)
        nextBackslash = found === -1 ? Infinity : found
      }
      return nextBackslash
    }

    let index = 0
    while (index < chunk.length) {
      if (isInString) {
        const from = index
        if (isEscaped) {
          isEscaped = false
          index++
        }
        // Pictures are long strings; searching is much faster than looking at every byte.
        for (;;) {
          const quote = chunk.indexOf(QUOTE, index)
          const backslash = findBackslash(index)
          if (backslash < (quote === -1 ? chunk.length : quote)) {
            index = backslash + 2
            if (index <= chunk.length) continue
            isEscaped = true
            index = chunk.length
          } else if (quote === -1) {
            index = chunk.length
          } else {
            index = quote + 1
            isInString = false
          }
          break
        }
        if (isInKey && key.length <= LABELS_KEY.length) {
          key += String.fromCharCode(...chunk.subarray(from, Math.min(index, from + 10)))
        }
        continue
      }

      const byte = chunk[index] ?? 0
      const position = offset + index
      index++
      if (isSpace(byte)) continue
      if (depth === 0 && byte !== OPEN_OBJECT) {
        if (BYTE_ORDER_MARK[position] === byte) continue
        throw invalid()
      }
      if (isInList && depth === 2) {
        if (byte === COMMA) {
          endEntry(position)
          entryStart = position + 1
          isEntryEmpty = true
          continue
        }
        if (CLOSE.has(byte)) {
          // `[]` has no entry, but `[1,]` lacks one.
          if (labels.length > 0 || !isEntryEmpty) endEntry(position)
          if (list) list.end = position
          isInList = false
        } else {
          isEntryEmpty = false
        }
      }

      if (byte === QUOTE) {
        isInString = true
        if (isInKey) key += '"'
      } else if (OPEN.has(byte)) {
        depth++
        if (depth === 1) {
          isInKey = true
        } else if (depth === 2 && byte === OPEN_ARRAY && key === LABELS_KEY) {
          if (list) throw invalid()
          list = { start: position + 1, end: position + 1 }
          isInList = true
          entryStart = position + 1
          isEntryEmpty = true
        }
      } else if (CLOSE.has(byte)) {
        depth--
      } else if (depth === 1 && byte === COLON) {
        isInKey = false
      } else if (depth === 1 && byte === COMMA) {
        key = ''
        isInKey = true
      }
    }
    offset += chunk.length
  }

  const reader = file.stream().getReader()
  try {
    for (;;) {
      // oxlint-disable-next-line no-await-in-loop -- one after the other
      const { done, value } = await reader.read()
      if (done) break
      scanChunk(value)
    }
  } finally {
    // Also when it stops early, for example at the first byte of a video.
    void reader.cancel()
  }
  if (depth !== 0 || isInString) throw invalid()
  const head = list ? [file.slice(0, list.start), file.slice(list.end, file.size)] : [file]
  return { head, labels }
}
