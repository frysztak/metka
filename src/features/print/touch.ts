/**
 * Classes for a container that make everything in it at least 44 px high for fingers, by growing
 * the controls. With a mouse nothing changes.
 */
export const touchTargets =
  'pointer-coarse:[&_:is([data-slot=button],[data-slot=dialog-close],[data-slot=select-trigger],[data-slot=input],[role=tab],[role=radio])]:min-h-11 pointer-coarse:[&_:is([data-slot=button],[data-slot=dialog-close])]:min-w-11 pointer-coarse:[&_[role=tablist]]:h-12.5! pointer-coarse:[&_[data-slot=slider]>div]:min-h-11 pointer-coarse:[&_[role=switch]]:after:-inset-y-3.5'

/** The same for a control that must not grow, such as a link in a sentence: only its hit area does. */
export const touchArea =
  'relative pointer-coarse:after:absolute pointer-coarse:after:top-1/2 pointer-coarse:after:left-1/2 pointer-coarse:after:h-full pointer-coarse:after:min-h-11 pointer-coarse:after:w-full pointer-coarse:after:min-w-11 pointer-coarse:after:-translate-1/2'
