export function shortReference(value: string) {
  return value.length > 20 ? `${value.slice(0, 8)}\u2026${value.slice(-4)}` : value;
}
