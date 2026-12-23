/** Offers a file to the user. The extension is added to `name`. */
export function downloadFile(content: Blob | string, name: string, extension: string): void {
  const url = URL.createObjectURL(content instanceof Blob ? content : new Blob([content]))
  const link = document.createElement('a')
  link.href = url
  link.download = `${toFileName(name)}.${extension}`
  link.click()
  // The browser may still be reading it right after the click.
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

/** Removes characters that Windows, macOS or Linux do not allow in file names. */
export function toFileName(name: string): string {
  return (
    name
      // oxlint-disable-next-line no-control-regex
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, ' ')
      .replace(/\s+/g, ' ')
      .replace(/^[. ]+|[. ]+$/g, '')
      .slice(0, 100) || 'label'
  )
}
