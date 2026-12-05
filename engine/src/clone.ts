// Fast deep copy of a plain-JSON value (GameState): objects, arrays, strings, numbers, booleans, null.
// ~5x faster than structuredClone for our state shape (no per-value serialisation machinery). Aliased sub-objects are copied
// independently (the JSON round-trip property test requires that aliasing never matters). Never use on Map/Set/Date/class instances.
export function cloneJson<T>(v: T): T {
  if (v === null || typeof v !== 'object') return v
  if (Array.isArray(v)) {
    const n = new Array(v.length)
    for (let i = 0; i < v.length; i++) {
      const x = v[i]
      n[i] = x !== null && typeof x === 'object' ? cloneJson(x) : x
    }
    return n as T
  }
  const o: Record<string, unknown> = {}
  const src = v as Record<string, unknown>
  const ks = Object.keys(src)
  for (let i = 0; i < ks.length; i++) {
    const k = ks[i]!
    const x = src[k]
    o[k] = x !== null && typeof x === 'object' ? cloneJson(x) : x
  }
  return o as T
}
