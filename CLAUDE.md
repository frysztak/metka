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
- `src/lib/` client code: `trpc.ts`, `theme.ts`, `pwa.ts`, `printing/` (framework-free printer drivers).
- `src/server/` server code: `db/`, `trpc/`. Client code may only `import type` from here.
- `server/main.ts` production entry: static assets, API, SPA fallback, TLS, health check.
- `scripts/build.ts` the whole production build. `messages/{en,pl}.json` translations. `drizzle/` SQL migrations.
- `docs/design/*.dc.html` design reference. Match it.
- Generated, never edit: `src/routeTree.gen.ts`, `src/server/db/migrations.gen.ts`, `src/paraglide/`.

## Conventions

TypeScript strict, no `any`, no `!`, no enums (use `as const` unions), named exports, `@/` = `src/`. Store timestamps as integer epoch milliseconds: tRPC has no transformer, so only JSON values cross the wire.

## How to

- **Route**: add a file in `src/routes/`; the dev server or build regenerates the route tree. Run one of them before `typecheck`.
- **tRPC procedure**: add a file in `src/server/trpc/routers/`, mount it in `router.ts`. In components: `useQuery(trpc.x.y.queryOptions(input))`, `useMutation(trpc.x.y.mutationOptions({ onSuccess: () => queryClient.invalidateQueries(trpc.x.pathFilter()) }))`. Test with `createCallerFactory` and `openDatabase(':memory:')`.
- **Message**: add the key to both `messages/en.json` and `messages/pl.json`, call `m.key()` from `@/paraglide/messages`.
- **shadcn component**: `bunx --bun shadcn@latest add <name>` (style `base-vega`). These are Base UI: use the `render` prop, not `asChild`.
- **Migration**: edit `src/server/db/schema.ts`, run `bun run db:generate`, commit `drizzle/` and `migrations.gen.ts`. They are applied at server start.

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
