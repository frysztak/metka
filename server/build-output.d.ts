/** Written to `dist/` by scripts/build.ts. Declared here so type checking works without a build. */
declare module '#build/assets' {
  /** Request path to embedded file. */
  export const assets: ReadonlyMap<string, import('./app').Asset>
}
