// Tiny observable store + Preact hook (no external state library).
import { useEffect, useState } from 'preact/hooks'

export interface Store<T> {
  get(): T
  set(patch: Partial<T> | ((s: T) => Partial<T>)): void
  subscribe(fn: () => void): () => void
}

export function createStore<T extends object>(initial: T): Store<T> {
  let state = initial
  const subs = new Set<() => void>()
  return {
    get: () => state,
    set(patch) {
      const p = typeof patch === 'function' ? patch(state) : patch
      state = { ...state, ...p }
      for (const f of [...subs]) f()
    },
    subscribe(fn) {
      subs.add(fn)
      return () => subs.delete(fn)
    },
  }
}

/** Subscribe a component to a slice of a store. Re-renders only when the selected value changes (Object.is). */
export function useStore<T extends object, S>(store: Store<T>, selector: (s: T) => S): S {
  const [value, setValue] = useState<S>(() => selector(store.get()))
  useEffect(() => {
    const check = () => {
      const next = selector(store.get())
      setValue((prev) => (Object.is(prev, next) ? prev : next))
    }
    check()
    return store.subscribe(check)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [store])
  return value
}
