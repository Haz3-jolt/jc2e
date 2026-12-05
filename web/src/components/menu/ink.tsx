// A choice written in ink on parchment: the chosen word in red ink, underlined (settings, the family register).
export function InkChoice<T extends string | number | boolean>(p: { label: string; value: T; options: readonly { value: T; label: string }[]; onChange: (v: T) => void }) {
  return (
    <div class="mn-ink" role="group" aria-label={p.label}>
      {p.options.map((o) => (
        <button key={String(o.value)} type="button" aria-pressed={o.value === p.value} onClick={() => p.onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  )
}
