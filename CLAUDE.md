# Metka

Self-hosted label maker for thermal printers. Single tenant, no accounts. The server's SQLite database is the only source of truth; writes need the server, reads fall back to the service worker cache.

Stack: TanStack Start (SPA mode), React 19 + React Compiler, tRPC 11 + TanStack Query, Drizzle + `bun:sqlite`, shadcn/ui on Base UI, Tailwind 4, Paraglide (en, pl), `bun lint`/`bun fmt` (configs: `.oxlintrc.json`, `.oxfmtrc.json`), Bun 1.5. Use Bun only (`bun add`, `bunx`), never npm/pnpm/yarn.

## Commands

| Command                                                           | Purpose                                                                          |
| ----------------------------------------------------------------- | -------------------------------------------------------------------------------- |
| `bun run dev`                                                     | Dev server on http://localhost:3000, database in `./data`                        |
| `bun run build`                                                   | Client + server bundles, service worker, standalone binary `dist/metka`          |
| `bun run start`                                                   | Run `dist/metka`                                                                 |
| `bun run lint` / `format` / `format:check` / `typecheck` / `test` | Quality gates. All must pass                                                     |
| `bun run db:generate --name <name>`                               | See "Migration" below                                                            |
| `bun run i18n`                                                    | Compile messages into `src/paraglide` (dev, build, typecheck and test do it too) |
| `bun run icons`                                                   | Re-render `public/` icons (needs `rsvg-convert`)                                 |

## Layout

- `src/routes/` file routes. `_app.tsx` is a pathless layout with header and navigation; put full-screen routes (the editor) next to it, not inside it. `api/trpc.$.ts` serves tRPC.
- `src/features/` one directory per screen or feature: `home`, `editor`, `print`, `templates`, `settings`, `export`, `command` (palette, app-wide actions), `label-size`, `onboarding`.
- `src/components/ui/` shadcn components (not linted or formatted). `src/components/layout/` shell. `src/components/` shared.
- `src/lib/` client code: `trpc.ts`, `theme.ts`, `pwa.ts`, `printing/` (framework-free printer drivers), `label/` (document model and rendering, see below). `label/index.ts`, `settings.ts` and `printing/limits.ts` are shared with the server.
- `src/server/` server code: `db/`, `trpc/`, `http/guard.ts` (host, origin and content type checks, security headers). Client code may only `import type` from here (exceptions: the API route and tests).
- Errors that keep the server from starting: throw `StartupError` with a message that says what to do.
- `server/main.ts` production entry: TLS, health check, shutdown. `server/app.ts` answers the requests: static assets, API, SPA fallback; test HTTP behaviour there.
- `scripts/build.ts` the whole production build. `messages/{en,pl}.json` translations. `drizzle/` SQL migrations.
- `docs/design/*.dc.html` design reference. Match it.
- Generated, never edit: `src/routeTree.gen.ts`, `src/server/db/migrations.gen.ts`, `src/paraglide/`.

## Conventions

TypeScript strict, no `any`, no `!`, no enums (use `as const` unions), named exports, `@/` = `src/`. Store timestamps as integer epoch milliseconds: tRPC has no transformer, so only JSON values cross the wire.

## Labels

- **Model** (`@/lib/label`): `LabelDocument = { schemaVersion, label, border, elements }`, plain JSON, millimetres everywhere except `fontSize` (points). Array order is stacking order, last on top. Change documents only through the helpers in `document.ts` (immutable). Untrusted data goes through `migrateDocument` or `openMetkaFile`. Changing the format: see the top of `schema.ts`.
- **Groups** (`groups.ts`): elements with the same `groupId`, one level, not adjacent in the stacking order. `EditorStore.select` takes ids literally: use `pickElement` for clicks and `expandGroups` for ranges. Anything that arranges works on `getUnits`/`getMovableUnits`, not on single elements. Copy elements with `copyElements`, or the copies join the original's group.
- `label.width/height` describe the media and do not change with `orientation`. Elements live on `getCanvasSize(label)`.
- **Rendering** (`@/lib/label/render`, browser only): `const ready = await prepareLabel(doc)` loads fonts and pictures and updates what follows the text (`hug` boxes, tape length); then `renderLabel(ready, ctx, { pixelsPerMm })` is synchronous. `reflowDocument` after each text edit. Printing: `renderForPrint(doc, { dpi, driverRotation, copyIndex })`, per copy if `hasSerial(doc)`. Files: `labelToPng/Pdf/Svg`, `createLabelFile`. Problems to show: `getLabelIssues`.
- Never scale the canvas context for `renderLabel`; pass a larger `pixelsPerMm`. Codes and lines snap to whole pixels.
- Static pictures: `<LabelCanvas document pixelsPerMm />`. Names and messages: `@/lib/label/names`. Templates: `@/lib/label/templates`. Icons: `@/lib/label/icons`.
- A label font needs an id in `schema.ts` (never remove one), an entry in `render/fonts.ts`, its files in `render/outline-fonts.ts` and its faces in `src/styles/label-fonts.css`. It must have Polish letters. Fonts with a single weight get `hasWeights: false` and the face range `100 900`, so that browsers do not make up a bold.
- **API**: routers `labels`, `folders`, `printers`, `sizes`, `settings`, `backup`. `labels.list` has no documents; load them with `labelThumbnailOptions(row)`. Open a label with `labelQueryOptions(id)`, save with `useLabelAutosave` (`@/lib/labels`). Preferences: `useSettings`. Backups only through `@/lib/backup`, which works in batches: neither side may hold all labels at once.
- Opening (`src/lib/open-label.ts`) is bounded in time and prefers the server's answer. If none comes, it returns a copy from this device with `isConfirmed: false`; the editor's `use-copy.ts` then asks until the server answers. Do not open a label from the `labels.get` cache.
- `src/lib/autosave.ts` sends one request at a time. After an error it repeats only on the next change or `retry()`; after a `revision` conflict it saves nothing until `overwrite()` or `acceptCurrent()`.
- The editor decides what repeats by itself: `save-errors.ts` classifies failures, `save-retry.ts` repeats only `unreachable` and `server-error`. Banner texts promise exactly that; change both together.
- `getServerState` (`src/components/layout/server-state.ts`): `ok | unreachable | unwritable`. `unwritable` is a 503 of `health` after a failed write. `useIsOffline()` is true for both problems; disable actions that write with it.
- New ids: `createId()`, not `crypto.randomUUID()` (missing over plain HTTP).

## Printing

- `src/lib/printing` is free of React: transports, drivers, `PrinterConnection`, `PrintJob`, virtual printer. Read its README before changing it; it also says how to add a driver and what is confirmed. Only the M220 over USB has printed on real hardware: mark guesses `UNVERIFIED`, never send undocumented opcodes.
- `src/features/print` is the React side: `connections.ts`, `tasks.ts` (one task at a time), both created in `session.ts`; dialog and notices. Other features take hooks and helpers only from its `api.ts`. Whole components (`PrintDialog`, `PrinterStatus`, `PrintersPage`, `PrintRuntime`) are imported from their files.
- A label cut off by a lost link leaves an open page (`connection.openPage`). Every job completes it first, unless `finishInterrupted` is off for the printer. It is stored per device in `localStorage` (`metka-open-pages`, `open-pages.ts`), not on the server. Send nothing else to the printer before that, not even a status query.
- `MAX_COPIES` and tuning ranges are in `src/lib/printing/limits.ts`.
- Printers with `name_is_auto` have a name in the language of whoever added them. Show names through `getPrinterName`/`withPrinterName` (`printer-names.ts`); rows from `usePrinters` have it already. Renaming clears the flag.
- Print notices must not cover dialogs: wrap toasts in `Unobtrusive` (`unobtrusive.tsx`) with `toastClassName`, give the toast `duration: Infinity` and pass `lifetimeMs` instead.
- Events of a print task are announced only by `PrintAnnouncer` (`print-announcer.tsx`). Do not make cards, task lines or toasts live regions.

## UI rules

- Guard actions that create or change data synchronously against double activation: `const [runOnce] = useState(createRunOnce)` (`src/components/layout/run-once.ts`), or join a shared promise as in `src/features/editor/save-as-new.ts`. `isPending` alone is too late, it changes with the next render.
- Touch targets are 44 px for coarse pointers: grow the control (`pointer-coarse:h-11`, see `segmented-control.tsx`), or only its hit area (`pointer-coarse:after:absolute pointer-coarse:after:-inset-2`, see `ui/dialog.tsx`).
- Controls in the editor that change the label show the result on the canvas before it is chosen: on hover, on the highlighted option of a list, while typing. The controls in `src/features/editor/fields.tsx` do it by themselves (`hasPreview`; `IconButton` has to ask for it); use `getHoverPreview` (`context.ts`) for others. They run the normal action in `store.preview`, so it must do nothing but edit the document. No preview for deleting, duplicating and locking.
- In the editor, focus must never fall to `body`: `use-focus-fallback.ts` catches removed and disabled elements. Prefer `focusableWhenDisabled` for buttons that are disabled while they work.
- Placeholders for broken elements (`canvas/draw-placeholders.ts`) belong on the editing canvas only, never in previews, prints or exports.

## How to

- **Route**: add a file in `src/routes/`; the dev server or build regenerates the route tree. Run one of them before `typecheck`.
- **tRPC procedure**: add a file in `src/server/trpc/routers/`, mount it in `router.ts`. In components: `useQuery(trpc.x.y.queryOptions(input))`, `useMutation(trpc.x.y.mutationOptions({ onSuccess: () => queryClient.invalidateQueries(trpc.x.pathFilter()) }))`. Test with `createCallerFactory` and `openDatabase(':memory:')`.
- **Message**: add the key to both `messages/en.json` and `messages/pl.json`, call `m.key()` from `@/paraglide/messages`.
- **Changed answer of a query**: if clients cannot work with the old one, increase `API_CACHE_VERSION` in `scripts/api-cache.ts`; the offline cache may still hold it.
- **shadcn component**: `bunx --bun shadcn@latest add <name>` (style `base-vega`). These are Base UI: use the `render` prop, not `asChild`.
- **Migration**: edit `src/server/db/schema.ts`, run `bun run db:generate`, commit `drizzle/` and `migrations.gen.ts`. They are applied at server start. Never edit a released one: a database with a migration whose hash is unknown counts as newer and is refused.

## Gotchas

- Call `m.key()` during render, never at module level, or it freezes the language. Changing the language reloads the page (`setLocale`); React Compiler caches message calls, so an in-place switch would not update. Save open work first.
- The prerendered shell (`Document` and `Root` in `__root.tsx`) must stay independent of user, language and theme. Routes render only in the browser, so `window` is safe in them.
- Use `httpLink`, not `httpBatchLink`: offline data is cached per URL. Only GET (queries) is cached, and `health` never is.
- Queries and mutations use `networkMode: 'always'`. Do not rely on `navigator.onLine`; a local server is reachable without internet.
- The service worker exists only in production builds. A new version waits until the user accepts the toast, so an old build keeps being served. Between builds, clear the site data, accept the toast or use a fresh profile.
- Check canvas work with a screenshot, too: reading pixels back can hide compositing bugs.
- `bun:sqlite` needs the Bun runtime, hence `bun --bun vite`.
- The executable is made by `bun compile --trim`. An API of Bun that was trimmed fails only when it is called (`ERR_FEATURE_REMOVED`), and `bun test` cannot notice: after changes to the server or its dependencies, try `dist/metka` itself. `eval` and `new Function` throw in it.
- `server/main.ts` calls the tRPC handler directly, not the server bundle of TanStack Start, because React and the router in it keep `--trim` from removing much. Server functions and other server routes therefore do not exist in production.
- Run tests with `bun run test <file>`, not `bun test`: Bun sets `import.meta.env.DEV` in tests, the script turns it off.
- Foreign keys are off while migrating and on afterwards. Drizzle's own `migrate()` is not used, because the SQL files do not exist next to the binary.
- Keep `outputStructure` in `paraglide.config.ts`; the default breaks a running dev server whenever a build runs.
- In a new worktree or clone, `src/paraglide` is missing until `bun run i18n`.
- Web Bluetooth and WebUSB need a secure context (localhost or HTTPS) and a Chromium browser. On Linux, `navigator.bluetooth` may be missing unless enabled in `chrome://flags`. Always feature-detect, and test Bluetooth with injected fakes and the virtual printer.
- Colours are tokens in `src/styles.css`. Besides shadcn's: `subtle-foreground`, `border-strong`, `success`, `selection`, `guide`, `guide-foreground`.
