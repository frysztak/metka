# Printing

Talks to thermal label printers straight from the browser, over Web Bluetooth (BLE GATT) or WebUSB.
No dependencies, and no DOM needed except for the two device APIs. Everything public is exported from `index.ts`.

**Nothing here has been tested on a real printer yet.** See [What is confirmed](#what-is-confirmed).

## Architecture

```
RGBA image ─ rasterize ─► Bitmap1 ─► PrinterConnection.print() ─► PrintJob
                                       │                            │ prepareBitmap (rotate, align to head)
                                       │                            │ driver.encode() → segments
                                       │ status, link state         ▼
                                       └──────────────────────── Transport.write() → chunks → printer
```

| Part            | Files                                       | Knows about                                                   |
| --------------- | ------------------------------------------- | ------------------------------------------------------------- |
| Raster          | `bitmap.ts`, `dither.ts`, `test-pattern.ts` | dots only                                                     |
| Drivers         | `drivers/`                                  | one printer's bytes and capabilities, no I/O                  |
| Transports      | `transport/`                                | moving bytes, chunk size, pacing, link state                  |
| Connection, job | `connection.ts`, `job.ts`                   | copies, progress, pausing, cancelling, errors                 |
| Discovery       | `discovery.ts`, `drivers/registry.ts`       | browser choosers, which driver fits a device                  |
| Decoder         | `decoder.ts`                                | the reverse of the drivers, for tests and the virtual printer |

Errors are `PrintError`s with a `code`; `message` is English and meant for logs, not for the UI.

## Usage

```ts
const registry = createDefaultRegistry()

// In a click handler:
const found = await requestBluetoothPrinter(registry) // PrintError "chooser-cancelled", ...
const driver = found.certain ? found.matches[0].driver : await askForModel(found.matches)
const connection = new PrinterConnection(found.createTransport(driver), driver)
await connection.connect()

const bitmap = rasterize(ctx.getImageData(0, 0, canvas.width, canvas.height)) // at driver.capabilities.dpi
const job = connection.print({
  bitmap,
  copies: 3,
  label: { widthMm: 50, heightMm: 30 },
  settings: { density: 6, speed: 'normal', mediaType: 'gap' },
})
job.subscribe(() => render(job.getSnapshot())) // fits useSyncExternalStore
const result = await job.done // never rejects

if (result.error?.code === 'disconnected') {
  await connection.connect()
  connection.print({ bitmap, copies: result.remainingCopies })
}
```

- Most units advertise a serial number (`Q199E…`), not a model, so `certain` is often `false`. Ask and remember the answer.
- To persist a printer, store `kind`, `id`, the driver id and, for `generic-escpos`, its `DriverConfig`. After a reload,
  look for the `id` in `listPermittedPrinters()`. Chrome hides Bluetooth devices there behind a flag, so be ready to show the chooser again.
- For labels that differ from copy to copy (serial numbers) pass the first one as `bitmap` and the others through
  `renderCopy`. Printing the remaining copies later must continue the numbering.
- Out of labels and an open cover are not errors: the job is `paused` with a `pauseReason` and continues by itself.
  Offer `job.resume()` as well, in case the printer's report is wrong or never cleared.
- `disconnected` does not count the copy in progress. If the link broke at the very end, that label may have come out anyway.
- "Print anyway" is `ignoreMediaMismatch: true`. For "Fit to 40 × 30 mm", render the design again at that size.

### Virtual printer

```ts
const transport = new VirtualTransport({
  loadedLabel: { widthMm: 40, heightMm: 30 },
  latencyMs: 20,
  printMs: 800,
})
const connection = new PrinterConnection(transport, virtualPrinter)
transport.onPage(({ bitmap }) => show(bitmapToRgba(bitmap))) // what would have been printed
transport.simulate({ paperOut: true }) // coverOpen, batteryPercent, loadedLabel; also simulateDisconnect()
```

It accepts any driver. Label size detection only works with `virtualPrinter`; no real driver has it.

## Adding a driver

1. Create `drivers/<vendor>-<family>.ts` exporting a `PrinterDriver`. `encode` is a generator of `EncodedSegment`s;
   `encodeRaster` in `drivers/commands.ts` covers `GS v 0`. Announce image data with a `raster-header` segment, or
   pausing and cancelling will corrupt it. Everything that ejects the label is `finish`.
2. If the printer reports its status, implement `createStatusParser` and `statusQueries`, and set `capabilities.reports`.
   **Do not probe opcodes you have no documentation for**; that has bricked Phomemo printers.
3. Register it in `createDefaultRegistry`. The device choosers pick up its names, services and USB ids from there.
4. Teach `decoder.ts` its commands. The round-trip test covers registered drivers automatically.
5. Cite a source for each protocol fact, mark guesses `UNVERIFIED`, and set `verification` honestly.

A new kind of connection extends `BaseTransport` (`open`, `close`, `writeChunk`).

## What is confirmed

"Reference" is [phomemo-tools](https://github.com/vivier/phomemo-tools), "others" are independent projects cited in the code.

|                                                                    | Status                                                                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| M110–M221 commands, media types, speed 1–5, density 1–15           | Reference, incl. captures of the vendor software                                                                                                              |
| M220: whole label in a single raster block                         | Reference (issue 13)                                                                                                                                          |
| 203 dpi (M220)                                                     | Reference and manual                                                                                                                                          |
| M220 head: 576 dots                                                | Others; measured on the M221. The manual only says 20–75 mm                                                                                                   |
| M220 roll position                                                 | **Depends on the hardware revision**: older right, newer center (default)                                                                                     |
| M220 longest label                                                 | UNVERIFIED; one report of nothing beyond 100 mm over USB                                                                                                      |
| M421 head width                                                    | UNVERIFIED guess (832 dots)                                                                                                                                   |
| BLE service `ff00`, write `ff02`, notify `ff03`; 128 bytes / 20 ms | Others, reported working on an M220. Not in the reference                                                                                                     |
| Pauses between M-family commands                                   | Others                                                                                                                                                        |
| Status frames, "page printed" (`1A 0F 0C`)                         | Others, observed on an M02 Pro. UNVERIFIED on the M220                                                                                                        |
| Cover open = `1A 05 99`                                            | UNVERIFIED: two sources agree, a third says the opposite                                                                                                      |
| M02 / T02 commands                                                 | Reference; M02 Pro also verified by others                                                                                                                    |
| M02S head width                                                    | UNVERIFIED, assumed equal to the M02 Pro                                                                                                                      |
| D30 image                                                          | Reference and others; density (`ESC 7`) and maximum width UNVERIFIED                                                                                          |
| USB ids                                                            | `0493:b002` M02, `0493:8760` M110: reference. `0483:5740` M110/M220: `lsusb` dumps, shared with other devices                                                 |
| Status replies over USB                                            | UNVERIFIED                                                                                                                                                    |
| Bluetooth drops inside an image                                    | UNVERIFIED: the image is completed with zeros after reconnecting. No source says what the printers do; if it was dropped, the footer may feed one blank label |
| Generic ESC/POS                                                    | Standard commands; UNVERIFIED on any device                                                                                                                   |

### First print on a real M220

1. Print a ruler over the whole head:
   `connection.print({ bitmap: createTestPattern(576, 240, 203), settings: { headAlignment: "left" } })`
2. Read off which millimetres are on the label. On a 40 mm roll, about 16–56 means `center`, about 32–72 means `right`.
   Correct small offsets with `offsetXMm`.
3. Open the cover, take out the roll and watch `connection.getSnapshot().status` after `refreshStatus()`.

## Tests

```sh
bun test src/lib/printing
```
