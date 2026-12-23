import { createPrivateKey, X509Certificate } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { createSecureContext } from 'node:tls'
import { StartupError } from '@/server/startup-error'

const CERTIFICATE = /-----BEGIN (?:X509 |TRUSTED )?CERTIFICATE-----/
const PRIVATE_KEY = /-----BEGIN (?:[A-Z]+ )*PRIVATE KEY-----/
const ENCRYPTED = /BEGIN ENCRYPTED|Proc-Type: 4,ENCRYPTED/

const readErrors: Record<string, string> = {
  ENOENT: 'the file does not exist',
  EACCES: `the file is not readable for uid:gid ${process.getuid?.()}:${process.getgid?.()}, which Metka runs as`,
  EISDIR: 'this is a directory, not a file',
}

const describe = (error: unknown) => (error instanceof Error ? error.message : String(error))

function read(variable: string, path: string): string {
  try {
    return readFileSync(path, 'utf8')
  } catch (error) {
    const code = error instanceof Error && 'code' in error ? String(error.code) : ''
    throw new StartupError(`${variable}=${path}: ${readErrors[code] ?? describe(error)}`)
  }
}

/** Runs `parse` and names the file if that fails. */
function check<T>(variable: string, path: string, problem: string, parse: () => T): T {
  try {
    return parse()
  } catch (error) {
    throw new StartupError(`${variable}=${path}: ${problem} (${describe(error)})`)
  }
}

/**
 * Reads and checks the files for HTTPS, because the errors of `Bun.serve` do not name them.
 * @throws {StartupError} with one line that names the variable, the path and the reason.
 */
export function loadTls(certFile: string, keyFile: string): { cert: string; key: string } {
  const cert = read('TLS_CERT_FILE', certFile)
  const key = read('TLS_KEY_FILE', keyFile)
  if (!CERTIFICATE.test(cert)) {
    throw new StartupError(`TLS_CERT_FILE=${certFile}: this is not a PEM certificate`)
  }
  if (!PRIVATE_KEY.test(key)) {
    throw new StartupError(`TLS_KEY_FILE=${keyFile}: this is not a PEM private key`)
  }
  if (ENCRYPTED.test(key)) {
    throw new StartupError(
      `TLS_KEY_FILE=${keyFile}: the key is protected by a passphrase, which is not supported`,
    )
  }
  const certificate = check('TLS_CERT_FILE', certFile, 'the certificate is damaged', () => {
    return new X509Certificate(cert)
  })
  const privateKey = check('TLS_KEY_FILE', keyFile, 'the key is damaged', () =>
    createPrivateKey(key),
  )
  if (!certificate.checkPrivateKey(privateKey)) {
    throw new StartupError(
      `TLS_KEY_FILE=${keyFile}: the key does not belong to the certificate TLS_CERT_FILE=${certFile}`,
    )
  }
  // The rest of the chain, and whatever else the server would refuse.
  check('TLS_CERT_FILE', certFile, 'the certificate cannot be used', () =>
    createSecureContext({ cert, key }),
  )
  return { cert, key }
}
