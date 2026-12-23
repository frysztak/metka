# Metka

Self-hosted label maker for thermal printers. Single tenant, no accounts. The server's SQLite database is the only source of truth; writes need the server, reads fall back to the service worker cache.

Stack: TanStack Start (SPA mode), React 19 + React Compiler, tRPC 11 + TanStack Query, Drizzle + `bun:sqlite`, shadcn/ui on Base UI, Tailwind 4, Paraglide (en, pl), oxlint/oxfmt, Bun. Use Bun only (`bun add`, `bunx`), never npm/pnpm/yarn.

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
- `src/components/ui/` shadcn components (not linted or formatted). `src/components/layout/` shell. `src/components/` shared.
- `src/lib/` client code: `trpc.ts`, `theme.ts`, `pwa.ts`, `printing/` (framework-free printer drivers), `label/` (document model and rendering, see below). `label/index.ts` and `settings.ts` are shared with the server.
- `src/server/` server code: `db/`, `trpc/`, `http/guard.ts` (host, origin and content type checks, security headers). Client code may only `import type` from here.
- Errors that keep the server from starting: throw `StartupError` with a message that says what to do.
- `server/main.ts` production entry: TLS, health check, shutdown. `server/app.ts` answers the requests: static assets, API, SPA fallback; test HTTP behaviour there.
- `scripts/build.ts` the whole production build. `messages/{en,pl}.json` translations. `drizzle/` SQL migrations.
- `docs/design/*.dc.html` design reference. Match it.
- Generated, never edit: `src/routeTree.gen.ts`, `src/server/db/migrations.gen.ts`, `src/paraglide/`.

## Conventions

TypeScript strict, no `any`, no `!`, no enums (use `as const` unions), named exports, `@/` = `src/`. Store timestamps as integer epoch milliseconds: tRPC has no transformer, so only JSON values cross the wire.

## Labels

- **Model** (`@/lib/label`): `LabelDocument = { schemaVersion, label, elements }`, plain JSON, millimetres everywhere except `fontSize` (points). Array order is stacking order, last on top. Change documents only through the helpers in `document.ts` (immutable). Untrusted data goes through `migrateDocument` or `openMetkaFile`. Changing the format: see the top of `schema.ts`.
- `label.width/height` describe the media and do not change with `orientation`. Elements live on `getCanvasSize(label)`.
- **Rendering** (`@/lib/label/render`, browser only): `const ready = await prepareLabel(doc)` loads fonts and pictures and updates what follows the text (`hug` boxes, tape length); then `renderLabel(ready, ctx, { pixelsPerMm })` is synchronous. `reflowDocument` after each text edit. Printing: `renderForPrint(doc, { dpi, driverRotation, copyIndex })`, per copy if `hasSerial(doc)`. Files: `labelToPng/Pdf/Svg`, `createLabelFile`. Problems to show: `getLabelIssues`.
- Never scale the canvas context for `renderLabel`; pass a larger `pixelsPerMm`. Codes and lines snap to whole pixels.
- Static pictures: `<LabelCanvas document pixelsPerMm />`. Names and messages: `@/lib/label/names`. Templates: `@/lib/label/templates`. Icons: `@/lib/label/icons`.
- A label font needs an id in `schema.ts` (never remove one), an entry in `render/fonts.ts` and its faces in `src/styles/label-fonts.css`.
- **API**: routers `labels`, `folders`, `printers`, `sizes`, `settings`, `backup`. `labels.list` has no documents; load them with `labelThumbnailOptions(row)`. Open a label with `labelQueryOptions(id)`, save with `useLabelAutosave` (`@/lib/labels`); it handles `revision` conflicts. Preferences: `useSettings`. Backups only through `@/lib/backup`, which works in batches: neither side may hold all labels at once.
- New ids: `createId()`, not `crypto.randomUUID()` (missing over plain HTTP).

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
- The service worker exists only in production builds. A new version waits until the user accepts the toast, so test changes with a reload plus "Reload", or in a fresh profile.
- `bun:sqlite` needs the Bun runtime, hence `bun --bun vite`.
- Foreign keys are off while migrating and on afterwards. Drizzle's own `migrate()` is not used, because the SQL files do not exist next to the binary.
- Keep `outputStructure` in `paraglide.config.ts`; the default breaks a running dev server whenever a build runs.
- In a new worktree or clone, `src/paraglide` is missing until `bun run i18n`.
- Web Bluetooth and WebUSB need a secure context (localhost or HTTPS) and a Chromium browser. On Linux, `navigator.bluetooth` may be missing unless enabled in `chrome://flags`. Always feature-detect.
- Colours are tokens in `src/styles.css`. Besides shadcn's: `subtle-foreground`, `border-strong`, `success`, `selection`, `guide`, `guide-foreground`.
