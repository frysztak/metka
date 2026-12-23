/** Value of a property if all elements agree on it, else `undefined` ("Mixed"). */
export function getShared<T extends object, K extends keyof T>(
  elements: readonly T[],
  key: K,
): T[K] | undefined {
  const [first] = elements
  if (!first) return undefined
  const value = first[key]
  return elements.every((element) => element[key] === value) ? value : undefined
}
