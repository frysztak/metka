# Printing

Talks to thermal label printers straight from the browser, over Web Bluetooth (BLE GATT) or WebUSB.
No dependencies, and no DOM needed except for the two device APIs. Everything public is exported from `index.ts`.

**Only an M220 over USB has printed on real hardware so far.** See [What is confirmed](#what-is-confirmed).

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
  // Completes the interrupted label first; `job.getSnapshot().finishing` is the progress of that.
  connection.print({ bitmap, copies: result.remainingCopies })
}
```

- Most units advertise a serial number (`Q199E…`), not a model, so `certain` is often `false`. Ask and remember the answer.
- Over USB, call `found.identify?.(signal)` first if `certain` is `false`. It reads the model from the IEEE 1284 device ID
  (`GET_DEVICE_ID`, a standard request of the printer class) and returns the printer with better `matches`.
- To persist a printer, store `kind`, `id`, the driver id and, for `generic-escpos`, its `DriverConfig`. After a reload,
  look for the `id` in `listPermittedPrinters()`. Chrome hides Bluetooth devices there behind a flag, so be ready to show the chooser again.
- For labels that differ from copy to copy (serial numbers) pass the first one as `bitmap` and the others through
  `renderCopy`. Printing the remaining copies later must continue the numbering.
- Few printers tell when something changes. Call `connection.refreshStatus()` regularly to keep the status current; it does
  nothing during a job or after an interrupted label. The app does so every 5 s while its page is visible.
- The browser console (level "Verbose") shows what a printer sends, whenever that changes: `Phomemo M220 says: 1a 06 89`.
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

## After an interrupted label

`GS v 0` announces how many bytes of image follow. If the link ends before all of them have arrived, the
printer either **keeps** the image and takes whatever comes next for the rest of it (the next label
disappears in it), or it **discards** it. No source says which printer does what, and the browser does not
say how much of the data it had accepted was still on its way. So the app does not estimate:

1. While a page is under way, `connection.openPage` holds the size of its largest raster block. It stays after
   any end of the connection, wanted or not, until the page is known to be complete. That includes the
   32 s a dead Bluetooth link can go unnoticed after the last byte, unless the printer has reported the page
   as printed or the user disconnected at rest.
2. Every job starts with `finishOpenPage()`, or the app calls it because the user asked for it. It sends one full
   block of zeros plus 8 more for a header that was torn apart, then the footer of the driver, and waits for the
   printer, at most the time a label takes plus 3 s. The zeros complete whatever block the printer is in; the
   blocks after it are not sent.
3. No status is requested before that, because the query would end up in the image. Nothing is sent on
   connecting either: it may feed paper, so the app shows the interrupted label and a button instead.
4. The interrupted copy is printed again from its beginning.

**The assumption**: surplus zeros arrive outside of a command and are skipped, as no ESC/POS command starts with
`NUL`. UNVERIFIED on any printer.

| Printer                                                  | Kept the image                                                                                                                    | Discarded it                                                                                     |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| M110, M120, M220, M221, M421 (`1F F0 05 00 1F F0 03 00`) | One label comes out, white from where the data stopped. The feed ends at the next gap, so the next label is in place              | Only the feed to the next gap: up to one blank label (50 × 30 mm: about 33 mm of the roll)       |
| M220, alternative commands (`ESC J 32`)                  | The same label, then 4 mm of feed as after every label                                                                            | 4 mm of feed. The next label may start 4 mm too low, unless the printer looks for the gap itself |
| D30 (`ESC d 0`)                                          | The label comes out, white from where the data stopped                                                                            | Nothing is fed                                                                                   |
| M02, M02 Pro, M02S (`ESC d 2`), T02 (`ESC d 4`)          | The rest of the current block, at most 255 rows (32 mm at 203 dpi, 22 mm at 300 dpi), then 2 or 4 lines. Later blocks are missing | 2 or 4 lines of blank tape                                                                       |
| Generic ESC/POS (`ESC d 3`)                              | The rest of the current block, at most 255 rows, then 3 lines                                                                     | 3 blank lines                                                                                    |

Time to send the zeros over Bluetooth with the default pacing (128 bytes every 20 ms; the app shows about
a quarter more, because writing takes time, too):

|                           | 50 × 30 mm          | Longest label (300 mm) |
| ------------------------- | ------------------- | ---------------------- |
| M220, M221                | 17,280 bytes, 2.7 s | 172,656 bytes, 27 s    |
| M110, M120                | 11,520 bytes, 1.8 s | 115,104 bytes, 18 s    |
| M421                      | 24,960 bytes, 3.9 s | 249,392 bytes, 39 s    |
| D30                       | 3,600 bytes, 0.6 s  | 35,970 bytes, 5.6 s    |
| M02, T02, generic ESC/POS | 11,520 bytes, 1.8 s | 12,240 bytes, 1.9 s    |
| M02S, M02 Pro             | 18,360 bytes, 2.9 s | 18,360 bytes, 2.9 s    |

If a printer turns out to behave differently, turn off "Complete interrupted labels" in its advanced settings
(`connection.setFinishesInterrupted(false)`). The app then prints the outstanding labels right away. The first job after
that is never `confirmed`, because a printer that kept the image swallows its beginning.

To find out what a printer does: print a long label, switch Bluetooth off on the computer in the middle of it, connect
and print again. An extra blank label means it discards the image; a label that is white at the end means it keeps it.

The app remembers open pages per device in the browser (`features/print/open-pages.ts`).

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

|                                                                    | Status                                                                                                        |
| ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------- |
| M110–M221 commands, media types, speed 1–5, density 1–15           | Reference, incl. captures of the vendor software                                                              |
| M220: whole label in a single raster block                         | Reference (issue 13)                                                                                          |
| 203 dpi (M220)                                                     | Reference and manual                                                                                          |
| M220 head: 576 dots                                                | Others; measured on the M221. The manual only says 20–75 mm                                                   |
| M220 roll position                                                 | Right: ruler prints on a real M220, and others. A newer, centred design is only a rumour                      |
| M220 longest label                                                 | UNVERIFIED; one report of nothing beyond 100 mm over USB                                                      |
| M421 head width                                                    | UNVERIFIED guess (832 dots)                                                                                   |
| BLE service `ff00`, write `ff02`, notify `ff03`; 128 bytes / 20 ms | Others, reported working on an M220. Not in the reference                                                     |
| Pauses between M-family commands                                   | Others                                                                                                        |
| Status frames, "page printed" (`1A 0F 0C`)                         | Others, observed on an M02 Pro. UNVERIFIED on the M220                                                        |
| Cover open = `1A 05 99`                                            | UNVERIFIED: two sources agree, a third says the opposite                                                      |
| M02 / T02 commands                                                 | Reference; M02 Pro also verified by others                                                                    |
| M02S head width                                                    | UNVERIFIED, assumed equal to the M02 Pro                                                                      |
| D30 image                                                          | Reference and others; density (`ESC 7`) and maximum width UNVERIFIED                                          |
| USB ids                                                            | `0493:b002` M02, `0493:8760` M110: reference. `0483:5740` M110/M220: `lsusb` dumps, shared with other devices |
| Model in the USB device ID (`MDL:M220`)                            | Read from a real M220 on Linux; not yet through WebUSB. Other models UNVERIFIED                               |
| Status replies over USB                                            | UNVERIFIED                                                                                                    |
| Skipping stray `NUL` bytes, state after a lost link                | UNVERIFIED, no source for either. See [After an interrupted label](#after-an-interrupted-label)               |
| Generic ESC/POS                                                    | Standard commands; UNVERIFIED on any device                                                                   |

### First print on a real M220

1. Print a ruler over the whole head:
   `connection.print({ bitmap: createTestPattern(576, 240, 203), settings: { headAlignment: "left" } })`
2. Read off which millimetres are on the label. On a 40 mm roll, about 16–56 means `center`, about 32–72 means `right`.
   Correct small offsets with `offsetXMm`, and along the feed with `offsetYMm`. Print several labels first: a shift
   removes a constant error, not the variation from label to label.
3. Open the cover, take out the roll and watch `connection.getSnapshot().status` after `refreshStatus()`.

## Tests

```sh
bun test src/lib/printing
```
