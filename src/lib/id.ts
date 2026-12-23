const ALPHABET = '0123456789abcdefghijklmnopqrstuvwxyz'

/**
 * Random id with ~103 bits of entropy. Not `crypto.randomUUID()`: browsers offer that only in secure
 * contexts, and Metka may be opened over plain HTTP in a home network.
 */
export function createId(): string {
  let id = ''
  while (id.length < 20) {
    for (const byte of crypto.getRandomValues(new Uint8Array(32))) {
      // 252 = 7 * 36; larger values would favour some characters.
      if (byte < 252 && id.length < 20) id += ALPHABET.charAt(byte % 36)
    }
  }
  return id
}
